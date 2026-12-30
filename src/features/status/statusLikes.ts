import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { statusApi } from '../../modules/status'
import { nextLike, likeUnsupported } from './r1116Model'

/**
 * Statuses I liked (WhatsApp "like status"): kept on this phone so the heart stays red, and sent to the
 * server, which tells the author ("X liked your status"). Entries older than 2 days are dropped (statuses
 * last 24 h). On a server without likes the heart goes back and nothing else happens.
 */
const KEEP_MS = 48 * 3600 * 1000
const nowMs = () => Date.now()

type LikesState = {
  /** My latest choice per status (on = liked). Absent = use what the server says (feed `liked`). */
  liked: Record<string, { on: boolean; at: number }>
  set: (id: string, on: boolean) => void
}

export const useStatusLikes = create<LikesState>()(persist((set) => ({
  liked: {},
  set: (id, on) => set((s) => {
    const now = nowMs()
    const next: Record<string, { on: boolean; at: number }> = {}
    for (const [k, v] of Object.entries(s.liked)) if (v && now - v.at < KEEP_MS && k !== id) next[k] = v
    next[id] = { on, at: now }
    return { liked: next }
  })
}), { name: 'exiwave.status.likes', version: 1, storage: createJSONStorage(() => AsyncStorage) }))

/** Is this status liked by me: my own latest tap wins, else the server's flag. */
export function useStatusLiked(id: string | null | undefined, serverLiked?: boolean): boolean {
  const mine = useStatusLikes((s) => (id ? s.liked[id] : undefined))
  return mine ? mine.on : serverLiked === true
}

/** Toggle my like on someone's status. Resolves to the final state ('unsupported' = old server, reverted). */
export async function toggleStatusLike(id: string, own: boolean, serverLiked?: boolean): Promise<'ok' | 'failed' | 'unsupported'> {
  const entry = useStatusLikes.getState().liked[id]
  const was = entry ? entry.on : serverLiked === true
  const step = nextLike(was, own)
  if (!step.call) return 'ok'
  useStatusLikes.getState().set(id, step.liked)
  try {
    if (step.call === 'like') await statusApi.like(id)
    else await statusApi.unlike(id)
    return 'ok'
  } catch (e) {
    useStatusLikes.getState().set(id, was)
    const status = (e as { status?: number | null })?.status
    return likeUnsupported(status) ? 'unsupported' : 'failed'
  }
}
