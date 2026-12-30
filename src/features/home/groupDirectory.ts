import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { queryClient } from '../../core/query'
import { useAuthStore } from '../../core/auth/authStore'
import { groupsApi } from '../../modules/groups'
import type { GroupView } from '../../modules/types'
import { mergeOneGroup, mergeServerGroups, parseDirectory, unknownGroupIds, type GroupDirectory } from './groupDirectoryModel'

/**
 * The phone's own copy of the user's groups (name, created time, still a member?), saved to disk.
 * The chat list used to take group names ONLY from the network query `['groups']`: on a cold start
 * without internet (or when the request failed) every group showed as "Group", and groups that had no
 * messages yet vanished from the list. Now every successful group fetch anywhere in the app
 * (`['groups']` list or a single `['group', id]`) is copied here, and the list reads from here.
 */
const PAGE = 100 // the size every ['groups'] query asks for: fewer back = that's the whole list
const keyFor = (userId: string) => `exiwave-group-directory:${userId}`

type State = {
  userId: string | null
  groups: GroupDirectory
  hydrated: boolean
}

export const useGroupDirectory = create<State>(() => ({ userId: null, groups: {}, hydrated: false }))

let saveTimer: ReturnType<typeof setTimeout> | null = null
function scheduleSave() {
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    const { userId, groups, hydrated } = useGroupDirectory.getState()
    if (!userId || !hydrated) return
    void AsyncStorage.setItem(keyFor(userId), JSON.stringify(groups)).catch(() => {})
  }, 400)
}

function update(fn: (g: GroupDirectory) => GroupDirectory) {
  const s = useGroupDirectory.getState()
  const next = fn(s.groups)
  if (next === s.groups) return
  useGroupDirectory.setState({ groups: next })
  scheduleSave()
}

/** Load the saved copy for the signed-in user (idempotent per user). Server data that arrived first wins. */
export async function hydrateGroupDirectory(): Promise<void> {
  const userId = useAuthStore.getState().userId
  if (!userId) return
  const s = useGroupDirectory.getState()
  if (s.userId === userId && s.hydrated) return
  if (s.userId !== userId) useGroupDirectory.setState({ userId, groups: {}, hydrated: false })
  let saved: GroupDirectory = {}
  try { saved = parseDirectory(await AsyncStorage.getItem(keyFor(userId))) } catch { /* unreadable: start empty */ }
  if (useGroupDirectory.getState().userId !== userId) return // signed out / switched meanwhile
  useGroupDirectory.setState((cur) => ({ groups: { ...saved, ...cur.groups }, hydrated: true }))
  // Anything the query cache already holds (fetched before we loaded) goes in too.
  const list = queryClient.getQueryData<GroupView[]>(['groups'])
  if (list) update((g) => mergeServerGroups(g, list, list.length < PAGE, Date.now()))
  scheduleSave()
}

let installed = false
/** Copy every successful group fetch into the directory (installed once). */
export function installGroupDirectory(): void {
  if (installed) return
  installed = true
  queryClient.getQueryCache().subscribe((ev) => {
    if (ev.type !== 'updated' || ev.action.type !== 'success') return
    const k = ev.query.queryKey
    const data = ev.query.state.data
    if (k.length === 1 && k[0] === 'groups' && Array.isArray(data)) {
      const list = data as GroupView[]
      update((g) => mergeServerGroups(g, list, list.length < PAGE, Date.now()))
    } else if (k.length === 2 && k[0] === 'group' && typeof k[1] === 'string' && data && typeof data === 'object' && (data as GroupView).id === k[1]) {
      update((g) => mergeOneGroup(g, data as GroupView, Date.now()))
    }
  })
  // A different account on this phone must never see the previous one's group names.
  useAuthStore.subscribe((s, prev) => {
    if (s.userId !== prev.userId) {
      useGroupDirectory.setState({ userId: null, groups: {}, hydrated: false })
      if (s.userId) void hydrateGroupDirectory()
    }
  })
}

const lookedUp = new Set<string>()
/**
 * Group chats whose name we still don't know (more than 100 groups, or the list fetch failed): look
 * each one up once per app run. Failures are silent and retried next run / after a reconnect.
 */
export function lookUpUnknownGroups(groupIds: string[], live: GroupView[] | undefined): void {
  const { groups, hydrated } = useGroupDirectory.getState()
  if (!hydrated) return
  for (const id of unknownGroupIds(groupIds, live, groups).slice(0, 20)) {
    if (lookedUp.has(id)) continue
    lookedUp.add(id)
    void queryClient.fetchQuery({ queryKey: ['group', id], queryFn: () => groupsApi.get(id), staleTime: 60_000 })
      .catch(() => { lookedUp.delete(id) })
  }
}
