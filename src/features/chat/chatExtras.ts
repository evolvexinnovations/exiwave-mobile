import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'

/**
 * WhatsApp-style per-chat extras kept on this phone:
 * - archived: hidden from the main list, shown under "Archived". Like WhatsApp's default, a new
 *   message does NOT unarchive the chat.
 * - markedUnread: "Mark as unread" puts a green dot on the chat until it is opened again.
 * - drafts: what you typed but didn't send, restored when you come back to the chat and shown as
 *   "Draft: …" in the chat list.
 * - starred: messages you starred, by conversation key → message ids (newest first).
 * - pinnedMsgs: messages pinned inside a chat (max 3, like WhatsApp), newest first.
 */
export const MAX_PINNED_MESSAGES = 3
/** WhatsApp "Lists": your own chat filters (Family, Work…) shown as chips next to All / Unread. */
export type ChatList = { id: string; name: string; keys: string[] }
export const MAX_LISTS = 20

interface ChatExtrasState {
  archived: string[]
  markedUnread: string[]
  drafts: Record<string, string>
  starred: Record<string, string[]>
  pinnedMsgs: Record<string, string[]>
  /** View-once media this phone already opened (it can't be opened again). */
  viewedOnce: string[]
  markViewedOnce: (messageId: string) => void
  /** People whose status updates are muted (moved to "Muted updates", not counted as new). */
  mutedStatus: string[]
  toggleMuteStatus: (userId: string) => void
  toggleArchive: (key: string) => void
  setArchived: (key: string, on: boolean) => void
  markUnread: (key: string) => void
  clearUnreadMark: (key: string) => void
  setDraft: (key: string, text: string) => void
  toggleStar: (key: string, messageId: string) => void
  unstarAll: (key: string, messageIds: string[]) => void
  togglePinMessage: (key: string, messageId: string) => boolean
  forget: (key: string) => void
  lists: ChatList[]
  createList: (name: string, keys?: string[]) => string
  renameList: (id: string, name: string) => void
  deleteList: (id: string) => void
  toggleInList: (id: string, key: string) => void
  /** Stickers you saved from chats ("My stickers"): the sticker body as received (url/file + size). */
  savedStickers: SavedSticker[]
  /** 'saved', or 'exists' when that sticker is already in Favourites (nothing changes). */
  saveSticker: (s: SavedSticker) => 'saved' | 'exists'
  removeSticker: (id: string) => void
}
/** A favourite sticker: an image file (uri) or an emoji sticker (emoji). `id` is a content hash, so the same sticker is saved once. */
export type SavedSticker = { id: string; uri: string; emoji?: string; width?: number; height?: number; savedAt: string; /** 24 Dec: made with Create sticker (synced as "Created by me") */ made?: boolean }

const without = (list: string[], v: string) => list.filter((x) => x !== v)

export const useChatExtras = create<ChatExtrasState>()(
  persist(
    (set, get) => ({
      archived: [],
      markedUnread: [],
      drafts: {},
      starred: {},
      pinnedMsgs: {},
      viewedOnce: [],
      lists: [],
      savedStickers: [],
      createList: (name, keys = []) => {
        const id = `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
        set((s) => ({ lists: s.lists.length >= MAX_LISTS ? s.lists : [...s.lists, { id, name: name.trim().slice(0, 40), keys: [...new Set(keys)] }] }))
        return id
      },
      renameList: (id, name) => set((s) => ({ lists: s.lists.map((l) => (l.id === id ? { ...l, name: name.trim().slice(0, 40) || l.name } : l)) })),
      deleteList: (id) => set((s) => ({ lists: s.lists.filter((l) => l.id !== id) })),
      toggleInList: (id, key) => set((s) => ({ lists: s.lists.map((l) => (l.id !== id ? l : { ...l, keys: l.keys.includes(key) ? without(l.keys, key) : [...l.keys, key] })) })),
      saveSticker: (st) => {
        if (get().savedStickers.some((x) => x.id === st.id)) return 'exists'
        set((s) => ({ savedStickers: [st, ...s.savedStickers].slice(0, 200) }))
        return 'saved'
      },
      removeSticker: (id) => set((s) => ({ savedStickers: s.savedStickers.filter((x) => x.id !== id) })),
      mutedStatus: [],
      toggleMuteStatus: (uid) => set((s) => ({ mutedStatus: s.mutedStatus.includes(uid) ? s.mutedStatus.filter((x) => x !== uid) : [...s.mutedStatus, uid] })),
      markViewedOnce: (id) => set((s) => (s.viewedOnce.includes(id) ? s : { viewedOnce: [...s.viewedOnce, id].slice(-5000) })),
      toggleArchive: (key) => get().setArchived(key, !get().archived.includes(key)),
      setArchived: (key, on) => set((s) => ({ archived: on ? (s.archived.includes(key) ? s.archived : [key, ...s.archived]) : without(s.archived, key) })),
      markUnread: (key) => set((s) => ({ markedUnread: s.markedUnread.includes(key) ? s.markedUnread : [...s.markedUnread, key] })),
      clearUnreadMark: (key) => { if (get().markedUnread.includes(key)) set((s) => ({ markedUnread: without(s.markedUnread, key) })) },
      setDraft: (key, text) => {
        const cur = get().drafts[key] ?? ''
        if (cur === text || (!text.trim() && !cur)) return
        set((s) => { const d = { ...s.drafts }; if (text.trim()) d[key] = text; else delete d[key]; return { drafts: d } })
      },
      toggleStar: (key, id) => set((s) => {
        const cur = s.starred[key] ?? []
        const next = cur.includes(id) ? without(cur, id) : [id, ...cur]
        const st = { ...s.starred }; if (next.length) st[key] = next; else delete st[key]
        return { starred: st }
      }),
      unstarAll: (key, ids) => set((s) => {
        const next = (s.starred[key] ?? []).filter((x) => !ids.includes(x))
        const st = { ...s.starred }; if (next.length) st[key] = next; else delete st[key]
        return { starred: st }
      }),
      togglePinMessage: (key, id) => {
        const cur = get().pinnedMsgs[key] ?? []
        const next = cur.includes(id) ? without(cur, id) : [id, ...cur].slice(0, MAX_PINNED_MESSAGES)
        set((s) => { const p = { ...s.pinnedMsgs }; if (next.length) p[key] = next; else delete p[key]; return { pinnedMsgs: p } })
        return next.includes(id)
      },
      forget: (key) => set((s) => {
        const d = { ...s.drafts }; delete d[key]
        const st = { ...s.starred }; delete st[key]
        const p = { ...s.pinnedMsgs }; delete p[key]
        return { archived: without(s.archived, key), markedUnread: without(s.markedUnread, key), drafts: d, starred: st, pinnedMsgs: p, lists: s.lists.map((l) => ({ ...l, keys: without(l.keys, key) })) }
      })
    }),
    { name: 'exiwave-chat-extras', storage: createJSONStorage(() => AsyncStorage) }
  )
)

/** Is this chat archived? (pure; for list filtering and tests) */
export function splitArchived<T extends { key: string }>(list: T[], archived: string[]): { main: T[]; archived: T[] } {
  const set = new Set(archived)
  const main: T[] = [], arch: T[] = []
  for (const c of list) (set.has(c.key) ? arch : main).push(c)
  return { main, archived: arch }
}
