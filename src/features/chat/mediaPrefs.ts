import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'

/**
 * Settings → Storage and data (WhatsApp): which media download by themselves on Wi-Fi and on mobile
 * data, and the default photo upload quality. Voice messages always download (they're small and you
 * expect to tap play). Defaults match WhatsApp: everything on Wi-Fi, only photos on mobile data.
 */
export type MediaKind = 'photos' | 'videos' | 'docs'
export type AutoRule = Record<MediaKind, boolean>
export type PhotoQuality = 'standard' | 'hd'
export type ChatFontSize = 'small' | 'medium' | 'large'
/** 22 Dec (owner: "Small" still looked large): the size now applies to ALL app text (chats, status, circles, settings…), with a clearer step. */
export const FONT_SCALE: Record<ChatFontSize, number> = { small: 0.85, medium: 1, large: 1.15 }
/** The phone's own text size still counts, but at most this much on top (very large phone settings made the app huge). */
export const MAX_PHONE_FONT_SCALE = 1.25

interface MediaPrefsState {
  wifi: AutoRule
  cellular: AutoRule
  photoQuality: PhotoQuality
  /** Settings → Font size — all app text (22 Dec; was message text only), on top of the phone's own setting. */
  fontSize: ChatFontSize
  setFontSize: (f: ChatFontSize) => void
  setRule: (net: 'wifi' | 'cellular', kind: MediaKind, on: boolean) => void
  setPhotoQuality: (q: PhotoQuality) => void
}

export const useMediaPrefs = create<MediaPrefsState>()(
  persist(
    (set) => ({
      wifi: { photos: true, videos: true, docs: true },
      cellular: { photos: true, videos: false, docs: false },
      photoQuality: 'standard',
      fontSize: 'medium',
      setFontSize: (fontSize) => set({ fontSize }),
      setRule: (net, kind, on) => set((s) => ({ [net]: { ...s[net], [kind]: on } }) as Partial<MediaPrefsState>),
      setPhotoQuality: (photoQuality) => set({ photoQuality })
    }),
    { name: 'exiwave-media-prefs', storage: createJSONStorage(() => AsyncStorage) }
  )
)

export function mediaKindOf(mime: string | undefined): MediaKind | 'audio' {
  const m = mime ?? ''
  if (m.startsWith('image/')) return 'photos'
  if (m.startsWith('video/')) return 'videos'
  if (m.startsWith('audio/')) return 'audio'
  return 'docs'
}

/** Pure rule check (unit-tested): may this kind download by itself on this network? */
export function autoDownloadAllowed(kind: MediaKind | 'audio', network: 'wifi' | 'cellular' | 'unknown', rules: { wifi: AutoRule; cellular: AutoRule }): boolean {
  if (kind === 'audio') return true
  if (network === 'wifi') return rules.wifi[kind]
  // Unknown network (e.g. ethernet / VPN reporting oddly) is treated like Wi-Fi only for photos.
  if (network === 'unknown') return kind === 'photos' || rules.cellular[kind]
  return rules.cellular[kind]
}

/** Longest side and JPEG quality for a photo before it's encrypted and sent. */
export function photoTarget(q: PhotoQuality): { maxSide: number; compress: number } {
  return q === 'hd' ? { maxSide: 4096, compress: 0.92 } : { maxSide: 1600, compress: 0.72 }
}
