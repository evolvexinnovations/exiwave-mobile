import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { Wallpaper } from './wallpaper'

/**
 * 6 Dec (owner mockup: 12 chat themes): a theme = a wallpaper + the colour of my bubbles. Chosen per chat (or for all
 * chats) on the Wallpaper screen; the wallpaper part goes through the existing wallpaper store, the bubble colour is
 * kept here. On-device only, like wallpapers.
 */
export type ChatTheme = { id: string; name: string; bubble: readonly [string, string]; wallpaper: Wallpaper }

export const CHAT_THEMES: readonly ChatTheme[] = [
  { id: 'violet', name: 'Violet', bubble: ['#7C3AED', '#5B21B6'], wallpaper: { kind: 'gradient', id: 'lavender' } },
  { id: 'ocean', name: 'Ocean', bubble: ['#0EA5E9', '#2563EB'], wallpaper: { kind: 'gradient', id: 'ocean' } },
  { id: 'sunset', name: 'Sunset', bubble: ['#F97316', '#DB2777'], wallpaper: { kind: 'gradient', id: 'sunset' } },
  { id: 'dawn', name: 'Dawn', bubble: ['#F59E0B', '#EF4444'], wallpaper: { kind: 'gradient', id: 'dawn' } },
  { id: 'aurora', name: 'Aurora', bubble: ['#10B981', '#8B5CF6'], wallpaper: { kind: 'gradient', id: 'aurora' } },
  { id: 'forest', name: 'Forest', bubble: ['#16A34A', '#0F766E'], wallpaper: { kind: 'gradient', id: 'moss' } },
  { id: 'midnight', name: 'Midnight', bubble: ['#4F46E5', '#1E3A8A'], wallpaper: { kind: 'gradient', id: 'deepsea' } },
  { id: 'ember', name: 'Ember', bubble: ['#A855F7', '#E11D48'], wallpaper: { kind: 'gradient', id: 'ember' } },
  { id: 'rose', name: 'Rose', bubble: ['#EC4899', '#BE185D'], wallpaper: { kind: 'pattern', id: 'circles', tint: '#FCE7F3' } },
  { id: 'mint', name: 'Mint', bubble: ['#14B8A6', '#0D9488'], wallpaper: { kind: 'pattern', id: 'dots', tint: '#CCFBF1' } },
  { id: 'sand', name: 'Sand', bubble: ['#B45309', '#92400E'], wallpaper: { kind: 'pattern', id: 'waves', tint: '#FEF3C7' } },
  { id: 'graphite', name: 'Graphite', bubble: ['#475569', '#1F2937'], wallpaper: { kind: 'pattern', id: 'grid', tint: '#E2E8F0' } },
]

export function themeById(id: string | null | undefined): ChatTheme | null {
  return CHAT_THEMES.find((x) => x.id === id) ?? null
}

type State = { perChat: Record<string, string>; defaultTheme: string | null; setFor: (key: string | null, id: string | null) => void }
export const useChatThemes = create<State>()(
  persist(
    (set) => ({
      perChat: {},
      defaultTheme: null,
      setFor: (key, id) => set((s) => {
        if (!key) return { defaultTheme: id }
        const p = { ...s.perChat }
        if (id) p[key] = id; else delete p[key]
        return { perChat: p }
      }),
    }),
    { name: 'exiwave-chat-themes', storage: createJSONStorage(() => AsyncStorage), partialize: (s) => ({ perChat: s.perChat, defaultTheme: s.defaultTheme }) }
  )
)

/** My bubble colours in a chat: its own theme, else the default theme, else the app's. */
export function bubbleColors(perChat: Record<string, string>, defaultTheme: string | null, key: string, fallback: readonly [string, string]): readonly [string, string] {
  return themeById(perChat[key])?.bubble ?? themeById(defaultTheme)?.bubble ?? fallback
}
export function useBubbleColors(key: string, fallback: readonly [string, string]): readonly [string, string] {
  const perChat = useChatThemes((s) => s.perChat)
  const def = useChatThemes((s) => s.defaultTheme)
  return bubbleColors(perChat, def, key, fallback)
}
