// Pure (no React Native): the Add Status screen (TC-299).
//
// Status creation tools on top (Text, Music, Layout, Voice, AI Images), then "Recents": a three-column grid of the
// phone's newest photos and videos with a Camera tile first. Each tool says honestly whether it can be used: Music
// and Layout need the on-device editor (present in current builds); AI Images needs an image-generation service in
// Exi AI, which the server does not have yet — so it is shown as "not available yet", never as a fake generator.

export type StatusToolKey = 'text' | 'music' | 'layout' | 'voice' | 'ai'
export const STATUS_TOOLS: readonly StatusToolKey[] = ['text', 'music', 'layout', 'voice', 'ai']

/**
 * Songs on statuses are switched off for now (owner, 23 Dec 2026): no licensed catalogue yet, see the
 * "Licensed music for ExiWave — cost exploration" doc. Turning this back to true restores the Music tool,
 * the editor's Music button and the voice-status song picker; nothing else was removed.
 */
export const SONGS_ENABLED = false

/** The tools shown on Add Status: Music only while songs are on. */
export function visibleStatusTools(songs: boolean = SONGS_ENABLED, aiImages: boolean = AI_IMAGES_AVAILABLE): StatusToolKey[] {
  // 30 Dec (owner's WhatsApp picture: Text · Music · Layout · Voice, "but we don't have songs"): AI Images, which can't be
  // used yet, isn't shown either - Text · Layout · Voice.
  return STATUS_TOOLS.filter((k) => (songs || k !== 'music') && (aiImages || k !== 'ai'))
}

export type ToolState = 'ready' | 'needsUpdate' | 'notAvailable'
export function toolState(key: StatusToolKey, env: { editor: boolean; aiImages: boolean }): ToolState {
  if (key === 'music' || key === 'layout') return env.editor ? 'ready' : 'needsUpdate'
  if (key === 'ai') return env.aiImages ? 'ready' : 'notAvailable'
  return 'ready'
}

/** Exi AI image generation on the server: not offered yet (no endpoint, no credits model for images). */
export const AI_IMAGES_AVAILABLE = false

/** Video length on a thumbnail: "00:15", "01:05", "1:02:03". */
export function galleryDuration(seconds: number | null | undefined): string {
  const s = Math.max(0, Math.round(Number.isFinite(seconds as number) ? (seconds as number) : 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${String(m).padStart(2, '0')}:${ss}`
}

/** Thumbnail edge for a three-column grid filling `width` (never below 60 px). */
export function recentsTile(width: number, columns = 3, gap = 4, pad = 4): number {
  return Math.max(60, Math.floor((width - pad * 2 - gap * (columns - 1)) / columns))
}
