/**
 * Per-contact notification settings (row 50, 23 Nov): message tone, call ringtone, vibration (mute
 * lives in chat prefs). Pure — no react-native imports; tested in test/r1123-contacts.test.ts.
 *
 * Android fixes a notification channel's sound and vibration when the channel is first created, so a
 * custom tone cannot be set per notification. Instead every (tone × vibration) combination gets its own
 * channel id — at most 6 × 4 = 24 channels, shared by all contacts that picked the same combination —
 * and `channelSpec` tells the notifier which one to post on. "Default" everywhere = the normal channel.
 */

export type MsgTone = 'default' | 'personal' | 'group' | 'community' | 'soft' | 'none'
export type CallTone = 'default' | 'exiwave' | 'silent'
export type Vibrate = 'default' | 'off' | 'short' | 'long'
export type ContactNotify = { tone: MsgTone; ringtone: CallTone; vibrate: Vibrate }

export const DEFAULT_NOTIFY: ContactNotify = { tone: 'default', ringtone: 'default', vibrate: 'default' }
export const MSG_TONES: MsgTone[] = ['default', 'personal', 'group', 'community', 'soft', 'none']
export const CALL_TONES: CallTone[] = ['default', 'exiwave', 'silent']
export const VIBRATES: Vibrate[] = ['default', 'off', 'short', 'long']

/** Bundled sound file per tone (assets/sounds; registered with expo-notifications in app.config.ts). */
export const TONE_FILE: Record<Exclude<MsgTone, 'default' | 'none'>, string> = {
  personal: 'personal.wav',
  group: 'group.wav',
  community: 'community.wav',
  soft: 'received.wav'
}

export const VIBRATION: Record<Exclude<Vibrate, 'default' | 'off'>, number[]> = {
  short: [0, 120],
  long: [0, 600, 200, 600]
}

/** Default sound / vibration of the standard channels (kept in step with core/push/push.ts). */
const BASE = {
  direct: { sound: 'personal.wav', vibration: [0, 250, 150, 250] },
  group: { sound: 'group.wav', vibration: [0, 200, 100, 200, 100, 200] }
} as const

export function isCustomNotify(s: ContactNotify | null | undefined): boolean {
  return !!s && (s.tone !== 'default' || s.ringtone !== 'default' || s.vibrate !== 'default')
}

/** Settings read back from storage are checked: an unknown value falls back to default. */
export function sanitizeNotify(v: unknown): ContactNotify {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<ContactNotify>
  return {
    tone: MSG_TONES.includes(o.tone as MsgTone) ? (o.tone as MsgTone) : 'default',
    ringtone: CALL_TONES.includes(o.ringtone as CallTone) ? (o.ringtone as CallTone) : 'default',
    vibrate: VIBRATES.includes(o.vibrate as Vibrate) ? (o.vibrate as Vibrate) : 'default'
  }
}

export type ChannelSpec = {
  /** Android channel id to post on. */
  id: string
  /** Sound file for the notification (iOS uses it per notification; Android via the channel). null = silent. */
  sound: string | null
  enableVibrate: boolean
  vibrationPattern: number[] | null
  /** false = it is the normal channel (already created at start-up); true = create it before posting. */
  custom: boolean
}

/**
 * The channel a message notification for this chat should use. `kind` picks the normal channel for
 * "default" settings; `baseIds` are the app's standard channel ids (CHANNELS.personal / CHANNELS.group).
 */
export function channelSpec(s: ContactNotify | null | undefined, kind: 'direct' | 'group', baseIds: { direct: string; group: string }): ChannelSpec {
  const base = BASE[kind]
  if (!s || (s.tone === 'default' && s.vibrate === 'default')) {
    return { id: baseIds[kind], sound: base.sound, enableVibrate: true, vibrationPattern: [...base.vibration], custom: false }
  }
  const tone = s.tone === 'default' ? (kind === 'group' ? 'group' : 'personal') : s.tone
  const sound = tone === 'none' ? null : TONE_FILE[tone]
  const vib = s.vibrate === 'default' ? [...base.vibration] : s.vibrate === 'off' ? null : [...VIBRATION[s.vibrate]]
  // "default" vibration differs for direct and group chats, so those channels need different ids (26 Nov):
  // Android keeps the first settings a channel id was created with.
  const vibId = s.vibrate === 'default' ? `default${kind === 'group' ? 'g' : 'd'}` : s.vibrate
  return { id: `exi-c-${tone}-${vibId}-v1`, sound, enableVibrate: vib !== null, vibrationPattern: vib, custom: true }
}

/**
 * The app-wide incoming-call sound (TC-322, Settings → Notifications → Ringtone): ExiWave's own tone (default),
 * the phone's ringtone, or silent; and whether calls vibrate.
 */
export type GlobalRing = { tone: 'exiwave' | 'phone' | 'silent'; vibrate: boolean }
export const DEFAULT_RING: GlobalRing = { tone: 'exiwave', vibrate: true }
export const GLOBAL_TONES: GlobalRing['tone'][] = ['exiwave', 'phone', 'silent']

/**
 * How an incoming call from this person rings: 'bundled' = ExiWave's tone, 'default' = the phone's ringtone,
 * 'none' = no sound. A contact's own choice wins; "Default" follows the app-wide setting.
 */
export function callAlert(s: ContactNotify | null | undefined, global: GlobalRing = DEFAULT_RING): { ring: 'default' | 'bundled' | 'none'; vibrate: boolean } {
  const g = global.tone === 'phone' ? 'default' : global.tone === 'silent' ? 'none' : 'bundled'
  const ring = !s || s.ringtone === 'default' ? g : s.ringtone === 'exiwave' ? 'bundled' : 'none'
  const vibrate = s?.vibrate === 'off' ? false : !s || s.vibrate === 'default' ? global.vibrate : true
  return { ring, vibrate }
}

/** What the closed app needs to ring the same way (saved natively; read by CallPush when a call push arrives). */
export function nativeRingJson(global: GlobalRing, byKey: Record<string, ContactNotify>): string {
  const callers: Record<string, { ring: string; vibrate: boolean }> = {}
  for (const [k, v] of Object.entries(byKey)) {
    if (!k.startsWith('direct:')) continue
    if (v.ringtone === 'default' && v.vibrate === 'default') continue
    callers[k.slice(7)] = callAlert(v, global)
  }
  return JSON.stringify({ default: callAlert(null, global), callers })
}
