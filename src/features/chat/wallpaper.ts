import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { File, Directory, Paths } from 'expo-file-system'

/**
 * Chat wallpapers (WhatsApp-style "chat theme"). One default wallpaper applies to every conversation;
 * any direct or group chat can override it. Everything is on-device only: the choice lives in
 * AsyncStorage and a chosen photo is COPIED into the app's private document directory, so it keeps
 * working after the original is deleted from the gallery. Keyed by conversation key
 * ("direct:<userId>" / "group:<groupId>") like chatPrefs.
 */
export type Wallpaper =
  | { kind: 'none' }
  | { kind: 'color'; color: string }
  | { kind: 'gradient'; id: string }
  | { kind: 'pattern'; id: PatternId; tint: string }
  // dim 0..0.7 — black overlay opacity for readability. iw/ih: the photo's pixel size; zoom/cx/cy: the
  // framing chosen in the editor (zoom 1–4, the photo point at the chat's centre). All optional so
  // wallpapers saved by older versions keep rendering as plain "cover".
  | { kind: 'photo'; uri: string; dim: number; iw?: number; ih?: number; zoom?: number; cx?: number; cy?: number }

export type PatternId = 'dots' | 'lines' | 'chevrons' | 'circles' | 'grid' | 'waves'

export { sharedWallpaperFrom } from './wallpaperShared'

export const NO_WALLPAPER: Wallpaper = { kind: 'none' }

/** Soft flat colours. Light tones first, deep tones last; all keep the bubbles readable. */
export const WALLPAPER_COLORS: { id: string; color: string }[] = [
  { id: 'sky', color: '#DCE8F5' },
  { id: 'mint', color: '#DDEFE3' },
  { id: 'sand', color: '#F6E7D8' },
  { id: 'lilac', color: '#EBE1F5' },
  { id: 'rose', color: '#FBE4E6' },
  { id: 'mist', color: '#E8EDF2' },
  { id: 'slate', color: '#1F2937' },
  { id: 'navy', color: '#0F2A3D' },
  { id: 'forest', color: '#1B2E26' },
  { id: 'plum', color: '#2A1F3D' }
]

export const WALLPAPER_GRADIENTS: { id: string; colors: readonly [string, string] }[] = [
  { id: 'dawn', colors: ['#FDE68A', '#FCA5A5'] },
  { id: 'ocean', colors: ['#A5F3FC', '#93C5FD'] },
  { id: 'aurora', colors: ['#A7F3D0', '#C4B5FD'] },
  { id: 'sunset', colors: ['#FDBA74', '#F9A8D4'] },
  { id: 'lavender', colors: ['#E9D5FF', '#C7D2FE'] },
  { id: 'deepsea', colors: ['#0F172A', '#1E3A8A'] },
  { id: 'ember', colors: ['#1F1B2E', '#4C1D95'] },
  { id: 'moss', colors: ['#052E16', '#134E4A'] }
]

export const PATTERN_IDS: PatternId[] = ['dots', 'lines', 'chevrons', 'circles', 'grid', 'waves']

/** Background tints a pattern can sit on (the pattern itself is drawn in a faint contrasting ink). */
export const PATTERN_TINTS: string[] = ['#E5E7EB', '#DBEAFE', '#DCFCE7', '#FEF3C7', '#FCE7F3', '#1E293B', '#172554', '#1F2937']

export const PHOTO_DIM_PRESETS: number[] = [0, 0.2, 0.4, 0.6]

interface WallpaperState {
  defaultWallpaper: Wallpaper | null        // null = built-in default (plain theme background)
  perChat: Record<string, Wallpaper>
  setDefault: (w: Wallpaper | null) => void
  setForChat: (key: string, w: Wallpaper) => void
  clearForChat: (key: string) => void
  /** Remove every chat's own wallpaper (they all follow the default again). */
  clearAllChats: () => void
}

export const useWallpaperStore = create<WallpaperState>()(
  persist(
    (set) => ({
      defaultWallpaper: null,
      perChat: {},
      setDefault: (w) => { set({ defaultWallpaper: w }); scheduleGc() },
      setForChat: (key, w) => { set((s) => ({ perChat: { ...s.perChat, [key]: w } })); scheduleGc() },
      clearForChat: (key) => { set((s) => { const p = { ...s.perChat }; delete p[key]; return { perChat: p } }); scheduleGc() },
      clearAllChats: () => { set({ perChat: {} }); scheduleGc() }
    }),
    { name: 'exiwave-wallpaper', storage: createJSONStorage(() => AsyncStorage), partialize: (s) => ({ defaultWallpaper: s.defaultWallpaper, perChat: s.perChat }) }
  )
)

/** The built-in default: the plain theme background, so chats look exactly as before until a wallpaper is picked. */
export function builtinWallpaper(_scheme: 'light' | 'dark'): Wallpaper {
  return NO_WALLPAPER
}

/** Per-chat → default → built-in (for the given scheme). Non-hook, for one-off reads. */
export function resolveWallpaper(key: string | null, scheme: 'light' | 'dark'): Wallpaper {
  const s = useWallpaperStore.getState()
  return (key ? s.perChat[key] : undefined) ?? s.defaultWallpaper ?? builtinWallpaper(scheme)
}

/**
 * Hook: the effective wallpaper for a conversation. Returns the stored object itself (stable reference
 * until it changes), so a memoised layer only re-renders when the wallpaper really changes.
 */
export function useWallpaper(key: string | null, scheme: 'light' | 'dark'): Wallpaper {
  return useWallpaperStore((s) => (key ? s.perChat[key] : undefined) ?? s.defaultWallpaper ?? builtinWallpaper(scheme))
}

export function useHasCustomWallpaper(key: string): boolean {
  return useWallpaperStore((s) => !!s.perChat[key])
}

// ---- photo files -------------------------------------------------------------------------------

const DIR_NAME = 'exiwave-wallpapers'

function wallpaperDir(): Directory {
  const d = new Directory(Paths.document, DIR_NAME)
  try { if (!d.exists) d.create({ intermediates: true }) } catch { /* exists / race */ }
  return d
}

/** Download a library wallpaper (a public https image URL) into the wallpaper store; returns its file:// URI. */
export async function downloadWallpaperPhoto(url: string): Promise<string> {
  const dest = new File(wallpaperDir(), `wp_${Date.now()}.jpg`)
  const f = await File.downloadFileAsync(url, dest)
  return f.uri
}

/** 21 Dec (tester row 18): keep a wallpaper photo the other person shared; returns its file:// URI. */
export function saveWallpaperBytes(bytes: Uint8Array): string {
  const f = new File(wallpaperDir(), `wp_shared_${Date.now()}.jpg`)
  try { f.create() } catch { /* exists */ }
  f.write(bytes)
  return f.uri
}

/** Copy a picked image into the wallpaper store and return its permanent file:// URI. */
export async function importWallpaperPhoto(sourceUri: string): Promise<string> {
  const src = new File(sourceUri)
  const ext = (src.extension || '.jpg').replace(/^\.?/, '.').toLowerCase()
  const dest = new File(wallpaperDir(), `wp_${Date.now()}${ext}`)
  await src.copy(dest, { overwrite: true })
  return dest.uri
}

function referencedPhotoUris(): Set<string> {
  const s = useWallpaperStore.getState()
  const out = new Set<string>()
  if (s.defaultWallpaper?.kind === 'photo') out.add(s.defaultWallpaper.uri)
  for (const w of Object.values(s.perChat)) if (w.kind === 'photo') out.add(w.uri)
  return out
}

/** Delete imported photos that no wallpaper references any more (a replaced or discarded pick). */
export function gcWallpaperPhotos(keep: string[] = []): void {
  try {
    const live = referencedPhotoUris()
    for (const k of keep) live.add(k)
    for (const item of wallpaperDir().list()) {
      if (item instanceof File && !live.has(item.uri)) { try { item.delete() } catch { /* ignore */ } }
    }
  } catch { /* ignore */ }
}

let gcTimer: ReturnType<typeof setTimeout> | null = null
function scheduleGc() {
  if (gcTimer) clearTimeout(gcTimer)
  gcTimer = setTimeout(() => { gcTimer = null; gcWallpaperPhotos() }, 500)
}

// ---- helpers for rendering --------------------------------------------------------------------

/** Relative luminance of a #rrggbb colour (0 = black, 1 = white). */
export function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return 0.5
  const n = parseInt(m[1], 16)
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Whether the wallpaper reads as dark (used to pick the pill/ink colour drawn over it). */
export function wallpaperIsDark(w: Wallpaper, scheme: 'light' | 'dark'): boolean {
  switch (w.kind) {
    case 'none': return scheme === 'dark'
    case 'color': return luminance(w.color) < 0.5
    case 'gradient': { const g = WALLPAPER_GRADIENTS.find((x) => x.id === w.id); return g ? (luminance(g.colors[0]) + luminance(g.colors[1])) / 2 < 0.5 : scheme === 'dark' }
    case 'pattern': return luminance(w.tint) < 0.5
    case 'photo': return true // photos get a dim overlay; treat as dark so pills are translucent-dark
  }
}

export function sameWallpaper(a: Wallpaper | null, b: Wallpaper | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}
