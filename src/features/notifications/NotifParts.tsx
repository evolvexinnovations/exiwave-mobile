import { useEffect, useState } from 'react'
import { View, Switch, Pressable, Linking, Platform, AppState } from 'react-native'
import * as Notifications from 'expo-notifications'
import { createAudioPlayer } from 'expo-audio'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row, Card, Divider, Button } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { CHANNELS, pushStatus, registerForPush } from '../../core/push/push'
import { useT, type StringKey } from '../../core/i18n'
import { useC30T } from '../../core/i18n/extra/chat1130'
import { useNotifUiT } from '../../core/i18n/extra/notifUi'
import { ExiCalls } from '../../../modules/exi-calls'
import { ExiWake } from '../../../modules/exi-wake'
import { canShowFullScreenAlert, openReminderSettings } from '../reminders/nativeAlarm'
import { callAudio } from '../../core/calls/callAudio'
import { callAlert, GLOBAL_TONES, type GlobalRing } from '../contacts/contactNotifyModel'
import { styledChannel } from './notifStyle'

/**
 * Building blocks of Settings → Notifications (moved here from settings/notifications.tsx, 2 Dec, when the screen
 * was split into Preferences / Categories / tone / category pages). Behaviour unchanged.
 */

export const SOUNDS = [
  { key: 'personal', label: 'notif.personal' as StringKey, hint: 'notif.personal.hint' as StringKey, channel: CHANNELS.personal, file: require('../../../assets/sounds/personal.wav') },
  { key: 'group', label: 'notif.group' as StringKey, hint: 'notif.group.hint' as StringKey, channel: CHANNELS.group, file: require('../../../assets/sounds/group.wav') },
  { key: 'community', label: 'notif.community' as StringKey, hint: 'notif.community.hint' as StringKey, channel: CHANNELS.community, file: require('../../../assets/sounds/community.wav') }
] as const
export type SoundSpec = typeof SOUNDS[number]

/**
 * 28 Dec (tester row 30): a fresh player played before its sound had loaded stayed silent on some phones. One
 * reusable player per file; if it isn't loaded yet it starts the moment it is (1.5 s at the latest).
 */
const filePlayers = new Map<number, ReturnType<typeof createAudioPlayer>>()
export function playFile(file: number) {
  try {
    let p = filePlayers.get(file)
    if (!p) { p = createAudioPlayer(file); filePlayers.set(file, p) }
    const player = p
    const start = () => { try { void player.seekTo(0); player.play() } catch { /* ignore */ } }
    if (player.isLoaded) { start(); return }
    let done = false
    const go = () => { if (done) return; done = true; sub.remove(); clearTimeout(t); start() }
    const sub = player.addListener('playbackStatusUpdate', (st) => { if (st.isLoaded) go() })
    const t = setTimeout(go, 1500)
  } catch { /* ignore */ }
}

/**
 * 29 Dec (tester row 40: "no sound when selecting a tone"): previews play through the phone's NOTIFICATION volume
 * (ringtone volume for ringtones) using the same bundled file the notification uses — expo-audio played them on the
 * media volume, which is often at zero. Falls back to playFile where the native helper is missing (older APK) or the
 * sound isn't bundled for notifications (the soft chime).
 */
export function previewTone(raw: 'personal' | 'group' | 'community' | 'ringtone' | null, file?: number, ring = false): void {
  if (Platform.OS === 'android' && raw && ExiCalls.previewSound?.(raw, ring) === true) return
  if (file) playFile(file)
}

/** Android owns a channel's sound/vibration after creation: open the phone's page for the channel actually in use. */
export async function openChannelSettings(base: string) {
  if (Platform.OS !== 'android') { void Linking.openSettings(); return }
  const channel = styledChannel(base, useAppPrefs.getState().notifStyle)
  try { await Linking.sendIntent('android.settings.CHANNEL_NOTIFICATION_SETTINGS', [{ key: 'android.provider.extra.APP_PACKAGE', value: 'com.evolvex.exiwave' }, { key: 'android.provider.extra.CHANNEL_ID', value: channel }]) }
  catch { void Linking.openSettings() }
}

/** One chat sound: ▶ preview · 🔔 test notification · ⚙ phone settings for that channel. */
export function SoundRow({ s }: { s: SoundSpec }) {
  const t = useTheme()
  const tr = useT()
  // 3 Dec: screen readers said "(test)" for the bell button.
  const nu = useNotifUiT()
  const [testing, setTesting] = useState(false)
  async function testLocal() {
    setTesting(true)
    try {
      await Notifications.scheduleNotificationAsync({
        content: { title: `${tr(s.label)} ${tr('notif.test')}`, body: tr('notif.testBody'), sound: `${s.key}.wav`, data: { type: 'test' }, ...(Platform.OS === 'android' ? { channelId: styledChannel(s.channel, useAppPrefs.getState().notifStyle) } : {}) },
        // 28 Dec: Android reads the channel from the trigger, so the test now plays the channel's real sound.
        trigger: Platform.OS === 'android' ? { channelId: styledChannel(s.channel, useAppPrefs.getState().notifStyle) } : null
      })
    } catch { /* notifications off */ } finally { setTimeout(() => setTesting(false), 800) }
  }
  return (
    <Row style={{ padding: t.spacing.md }} gap={10}>
      <Ionicons name={s.key === 'personal' ? 'person-outline' : s.key === 'group' ? 'people-outline' : 'planet-outline'} size={20} color={t.colors.textMuted} />
      <View style={{ flex: 1 }}><Txt weight="600">{tr(s.label)}</Txt><Txt size="sm" muted>{tr(s.hint)}</Txt></View>
      <Pressable onPress={() => previewTone(s.key, s.file)} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr(s.label)}><Ionicons name="play-circle" size={28} color={FEATURE.chats} /></Pressable>
      <Pressable onPress={() => void testLocal()} disabled={testing} hitSlop={8} accessibilityRole="button" accessibilityLabel={nu('nu.testA11y')}><Ionicons name="notifications-outline" size={24} color={t.colors.textMuted} /></Pressable>
      {Platform.OS === 'android' && <Pressable onPress={() => void openChannelSettings(s.channel)} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr('notif.systemSettings')}><Ionicons name="settings-outline" size={22} color={t.colors.textMuted} /></Pressable>}
    </Row>
  )
}

/** Push token status with "register again" (was the PUSH STATUS card). */
export function PushStatusCard() {
  const t = useTheme()
  const tr = useT()
  const [status, setStatus] = useState<{ permission: string; token: string | null; error: string | null } | null>(null)
  useEffect(() => { void pushStatus().then(setStatus) }, [])
  return (
    <Card style={{ gap: 8 }}>
      {!status ? <Txt muted size="sm">{tr('common.checking')}</Txt> : (<>
        <Row gap={8}>
          <Ionicons name={status.token ? 'checkmark-circle' : 'alert-circle'} size={20} color={status.token ? FEATURE.calls : t.colors.danger} />
          <Txt weight="600" style={{ flex: 1 }}>{status.token ? tr('notif.pushOk') : tr('notif.pushBad')}</Txt>
        </Row>
        <Txt size="sm" muted>{tr('notif.permission')}: {status.permission}</Txt>
        {/* 29 Dec (tester row 39): the push token is never shown - only whether notifications are set up. */}
        {status.error && <Txt size="sm" color={t.colors.danger}>{status.error}</Txt>}
        <Row gap={8}>
          <Button title={tr('notif.reregister')} style={{ flex: 1 }} onPress={async () => { await registerForPush().catch(() => {}); setStatus(await pushStatus()) }} />
          <Button title={tr('notif.systemSettings')} style={{ flex: 1 }} onPress={() => Linking.openSettings()} />
        </Row>
      </>)}
    </Card>
  )
}

/**
 * TC-275 / TC-290: what decides whether calls and message alerts reach this phone while ExiWave is closed —
 * full-screen call permission (Android 14+), battery restrictions, and when the last call / message push
 * actually arrived (recorded by the native push handler). Re-checked when the screen comes back.
 */
/**
 * TC-322: the incoming-call ringtone for everyone without their own — ExiWave's tone (default), the phone's
 * ringtone, or silent — with a preview, and vibration on/off. The closed app rings with the same choice.
 */
export function RingtoneCard() {
  const t = useTheme()
  const c30 = useC30T()
  const tone = useAppPrefs((s) => s.callRingtone)
  const vibrate = useAppPrefs((s) => s.callVibrate)
  const setTone = useAppPrefs((s) => s.setCallRingtone)
  const setVibrate = useAppPrefs((s) => s.setCallVibrate)
  const [playing, setPlaying] = useState<GlobalRing['tone'] | null>(null)
  useEffect(() => () => { callAudio.previewRingtone(false) }, [])
  const play = (k: GlobalRing['tone']) => {
    if (playing === k) { callAudio.previewRingtone(false); setPlaying(null); return }
    callAudio.previewRingtone(true, callAlert(null, { tone: k, vibrate }))
    setPlaying(k)
    setTimeout(() => setPlaying((cur) => (cur === k ? null : cur)), 6000)
  }
  const label: Record<GlobalRing['tone'], { title: string; hint: string; icon: keyof typeof Ionicons.glyphMap }> = {
    exiwave: { title: c30('c30.rt.exiwave'), hint: c30('c30.rt.exiwaveHint'), icon: 'musical-notes' },
    phone: { title: c30('c30.rt.phone'), hint: c30('c30.rt.phoneHint'), icon: 'phone-portrait-outline' },
    silent: { title: c30('c30.rt.silent'), hint: c30('c30.rt.silentHint'), icon: 'volume-mute-outline' }
  }
  return (
    <>
      <Txt weight="700" muted size="sm" style={{ marginTop: 8 }}>{c30('c30.rt.title')}</Txt>
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        {GLOBAL_TONES.map((k, i) => (
          <View key={k}>
            {i > 0 && <Divider />}
            <Pressable onPress={() => { setTone(k); if (k === 'silent') { callAudio.previewRingtone(false); setPlaying(null) } else if (playing !== k) play(k) }} accessibilityRole="radio" accessibilityState={{ selected: tone === k }} accessibilityLabel={label[k].title}
              style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }, pressed && { opacity: 0.7 }]}>
              <Ionicons name={tone === k ? 'radio-button-on' : 'radio-button-off'} size={22} color={tone === k ? FEATURE.calls : t.colors.textFaint} />
              <Ionicons name={label[k].icon} size={18} color={t.colors.textMuted} />
              <View style={{ flex: 1 }}>
                <Txt weight="600">{label[k].title}</Txt>
                <Txt size="xs" muted>{label[k].hint}</Txt>
              </View>
              {k !== 'silent' && (
                <Pressable onPress={() => play(k)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${playing === k ? c30('c30.rt.stop') : c30('c30.rt.preview')} ${label[k].title}`}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: t.colors.surfaceAlt }}>
                  <Ionicons name={playing === k ? 'stop' : 'play'} size={14} color={FEATURE.calls} />
                  <Txt size="xs" weight="700" color={FEATURE.calls}>{playing === k ? c30('c30.rt.stop') : c30('c30.rt.preview')}</Txt>
                </Pressable>
              )}
            </Pressable>
          </View>
        ))}
        <Divider />
        <Row style={{ padding: 14 }}>
          <Txt weight="600" style={{ flex: 1 }}>{c30('c30.rt.vibrate')}</Txt>
          <Switch value={vibrate} onValueChange={setVibrate} trackColor={{ true: FEATURE.calls }} accessibilityLabel={c30('c30.rt.vibrate')} />
        </Row>
      </Card>
      <Txt size="xs" faint>{c30('c30.rt.note')}</Txt>
    </>
  )
}

export function CallsCheck() {
  const c30 = useC30T()
  const [tick, setTick] = useState(0)
  const [facts, setFacts] = useState<{ fullScreen: boolean; battery: boolean; overApps: boolean; lastCall: number; lastMsg: number } | null>(null)
  useEffect(() => {
    const read = () => setFacts({
      fullScreen: (() => { try { return canShowFullScreenAlert() } catch { return true } })(),
      battery: (() => { try { return ExiWake.isIgnoringBatteryOptimizations() } catch { return true } })(),
      overApps: (() => { try { return ExiCalls.canOpenOverApps() } catch { return true } })(),
      lastCall: (() => { try { return ExiCalls.lastPushAt('call') } catch { return 0 } })(),
      lastMsg: (() => { try { return ExiCalls.lastPushAt('message') } catch { return 0 } })()
    })
    read()
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') read() })
    return () => sub.remove()
  }, [tick])
  if (!facts) return null
  const when = (ms: number) => (ms > 0 ? new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : c30('c30.dx.never'))
  return (
    <>
      <Txt weight="700" muted size="sm" style={{ marginTop: 8 }}>{c30('c30.dx.title')}</Txt>
      <Card style={{ gap: 2 }}>
        <CheckLine ok={facts.fullScreen} label={c30('c30.dx.fullScreen')} value={c30(facts.fullScreen ? 'c30.dx.ok' : 'c30.dx.off')} fixLabel={c30('c30.dx.fix')} onFixed={() => setTimeout(() => setTick((n) => n + 1), 1500)} fix={() => { if (!openReminderSettings('fullScreen')) void Linking.openSettings() }} />
        {/* 18 Dec: calls open ExiWave's call screen by themselves while the phone is in use (like WhatsApp). */}
        <CheckLine ok={facts.overApps} label={c30('c30.dx.overApps')} value={c30(facts.overApps ? 'c30.dx.ok' : 'c30.dx.off')} fixLabel={c30('c30.dx.fix')} onFixed={() => setTimeout(() => setTick((n) => n + 1), 1500)} fix={() => { if (!ExiCalls.openOverAppsSettings()) void Linking.openSettings() }} />
        <CheckLine ok={facts.battery} label={c30('c30.dx.battery')} value={c30(facts.battery ? 'c30.dx.ok' : 'c30.dx.off')} fixLabel={c30('c30.dx.fix')} onFixed={() => setTimeout(() => setTick((n) => n + 1), 1500)} fix={() => { try { ExiWake.requestIgnoreBatteryOptimizations() } catch { void Linking.openSettings() } }} />
        <CheckLine ok label={c30('c30.dx.lastCall')} value={when(facts.lastCall)} />
        <CheckLine ok label={c30('c30.dx.lastMsg')} value={when(facts.lastMsg)} />
        <Txt size="xs" faint style={{ marginTop: 6 }}>{c30('c30.dx.oem')}</Txt>
      </Card>
    </>
  )
}

function CheckLine({ ok, label, value, fix, fixLabel, onFixed }: { ok: boolean; label: string; value: string; fix?: () => void; fixLabel?: string; onFixed?: () => void }) {
  const t = useTheme()
  return (
    <Row gap={10} style={{ paddingVertical: 6 }}>
      <Ionicons name={ok ? 'checkmark-circle' : 'alert-circle'} size={20} color={ok ? FEATURE.calls : t.colors.danger} />
      <View style={{ flex: 1 }}><Txt weight="600">{label}</Txt><Txt size="xs" muted>{value}</Txt></View>
      {!ok && fix && <Button title={fixLabel ?? ''} style={{ height: 34, paddingHorizontal: 14 }} onPress={() => { fix(); onFixed?.() }} />}
    </Row>
  )
}

/** The lavender rounded icon square used on the Notifications pages. */
export function IconTile({ name }: { name: keyof typeof Ionicons.glyphMap }) {
  const t = useTheme()
  return (
    <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: t.colors.primary + '1F', alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={name} size={22} color={t.colors.primary} />
    </View>
  )
}

/** Row with an icon tile, title, optional subtitle and a chevron. */
export function NavRow({ icon, title, sub, onPress }: { icon: keyof typeof Ionicons.glyphMap; title: string; sub?: string; onPress: () => void }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={sub ? `${title}, ${sub}` : title}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: 12 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <IconTile name={icon} />
      <View style={{ flex: 1 }}>
        <Txt weight="700" size="lg">{title}</Txt>
        {!!sub && <Txt size="sm" muted>{sub}</Txt>}
      </View>
      <Ionicons name="chevron-forward" size={20} color={t.colors.textMuted} />
    </Pressable>
  )
}

/** Row with an icon tile, title, optional subtitle and a switch. */
export function SwitchRow({ icon, title, sub, value, onChange, disabled }: { icon: keyof typeof Ionicons.glyphMap; title: string; sub?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const t = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: 12 }}>
      <IconTile name={icon} />
      <View style={{ flex: 1 }}>
        <Txt weight="700" size="lg">{title}</Txt>
        {!!sub && <Txt size="sm" muted>{sub}</Txt>}
      </View>
      <Switch accessibilityLabel={title} value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: t.colors.primary }} />
    </View>
  )
}

/** Divider indented past the icon tile, like the mockup. */
export function InsetDivider() {
  const t = useTheme()
  return <View style={{ height: 1, marginLeft: 72, marginRight: 14, backgroundColor: t.colors.border }} />
}

/** Section heading ("Notification Preferences"). */
export function SectionTitle({ text }: { text: string }) {
  const t = useTheme()
  return <Txt weight="700" size="lg" color={t.colors.textMuted} style={{ marginTop: 8, marginLeft: 4 }} accessibilityRole="header">{text}</Txt>
}

export const CATEGORY_ICON: Record<import('./notifStyle').NotifCategory, keyof typeof Ionicons.glyphMap> = {
  messages: 'chatbubble-outline', groups: 'people-outline', calls: 'call-outline', status: 'radio-button-off-outline',
  circles: 'planet-outline', reminders: 'calendar-outline', security: 'shield-checkmark-outline'
}
