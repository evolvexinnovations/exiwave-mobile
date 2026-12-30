import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'

/** 23 Dec (tester row 20): when I last opened each channel, so Status → Channel updates can ring the new ones. */
type State = { seen: Record<string, string> }
export const useChannelSeen = create<State>()(persist(() => ({ seen: {} as Record<string, string> }), {
  name: 'exiwave.channelSeen', storage: createJSONStorage(() => AsyncStorage)
}))

export function markChannelSeen(id: string, at = new Date().toISOString()) {
  useChannelSeen.setState((s) => ({ seen: { ...s.seen, [id]: at } }))
}

/** Pure: followed channels with a post in the last 24 h, newest first; `unseen` = posted after I last opened it. */
export function channelUpdates<C extends { id: string; following: boolean; lastPostAt: string | null; closedAt?: string | null }>(
  list: readonly C[], seen: Record<string, string>, now = Date.now()): (C & { unseen: boolean })[] {
  return list
    .filter((c) => c.following && !c.closedAt && !!c.lastPostAt && now - new Date(c.lastPostAt).getTime() < 24 * 3600_000)
    .sort((a, b) => b.lastPostAt!.localeCompare(a.lastPostAt!))
    .map((c) => ({ ...c, unseen: !seen[c.id] || seen[c.id]! < c.lastPostAt! }))
}
