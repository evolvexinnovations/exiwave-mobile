import { Linking } from 'react-native'
import { router } from 'expo-router'
import { youtubeVideoId } from './youtubeLink'
import { create } from 'zustand'
import type { LinkAssessment } from './linkGuardian'

/** The open "ExiWave security warning" (one at a time), shown by LinkGuardHost. No network code here. */
export type Pending = { a: LinkAssessment; blocked: boolean; offline: boolean; qr: boolean }
export const useGuard = create<{ pending: Pending | null; show: (p: Pending) => void; close: () => void }>((set) => ({
  pending: null,
  show: (p) => set({ pending: p }),
  close: () => set({ pending: null }),
}))

export async function openPlain(url: string): Promise<void> {
  const target = /^https?:\/\//i.test(url) ? url : 'https://' + url
  // 5 Dec (owner): YouTube videos play inside ExiWave (same player as Exi), after the same safety check.
  const videoId = youtubeVideoId(target)
  if (videoId) {
    try { router.push({ pathname: '/player', params: { kind: 'youtube', query: '', url: target, videoId, title: '' } } as never); return } catch { /* not mounted yet: fall through */ }
  }
  await Linking.openURL(target).catch(() => {})
}
