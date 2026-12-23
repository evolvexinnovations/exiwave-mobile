import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { DEFAULT_SPACE_PREFS, sanitizeSpacePrefs, spaceOfChat, type Space, type SpacePrefs } from './spaceModel'

/**
 * 23 Dec (owner mockups): the Groups / Circles / Channels settings kept on this phone. Server-side ones (notification
 * switches, channel privacy, blocked channels, who can add me) are not here.
 */
type State = SpacePrefs & {
  set: <S extends Space>(space: S, patch: Partial<SpacePrefs[S]>) => void
  /** Group ids that are a circle's chats (filled from the circles query; not saved). */
  circleChatIds: string[]
  setCircleChatIds: (ids: string[]) => void
  /** "Settings updated successfully." on the settings main page after a Save (not saved). */
  savedAt: number
}

export const useSpacePrefs = create<State>()(persist((set) => ({
  ...DEFAULT_SPACE_PREFS,
  set: (space, patch) => set((s) => ({ [space]: sanitizeSpacePrefs({ ...pick(s), [space]: { ...s[space], ...patch } })[space], savedAt: Date.now() }) as Partial<State>),
  circleChatIds: [],
  setCircleChatIds: (ids) => set((s) => (same(s.circleChatIds, ids) ? s : { circleChatIds: ids })),
  savedAt: 0
}), {
  name: 'exiwave.spacePrefs',
  storage: createJSONStorage(() => AsyncStorage),
  partialize: (s) => pick(s),
  merge: (persisted, current) => ({ ...current, ...sanitizeSpacePrefs(persisted) })
}))

function pick(s: SpacePrefs): SpacePrefs { return { groups: s.groups, circles: s.circles, channels: s.channels } }
function same(a: readonly string[], b: readonly string[]) { return a.length === b.length && a.every((x, i) => x === b[i]) }

/** Space of a chat key right now (non-React callers: notifier, downloads). */
export function spaceOfChatNow(chatKey: string | undefined): Space | null {
  return spaceOfChat(chatKey, useSpacePrefs.getState().circleChatIds)
}
