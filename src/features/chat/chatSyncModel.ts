/**
 * Pure model for syncing chat settings with the server (and so with ExiWave Web and other linked devices):
 * pin / archive / mute / favourite / mark-as-unread / starred messages / clear chat. No React Native imports,
 * so it can be unit-tested. The wiring lives in chatSync.ts.
 */
export interface LocalChatState {
  pinned: string[]                       // pin order, first = top
  mutedUntil: Record<string, number>     // epoch ms, -1 = always
  favorites: string[]
  archived: string[]
  markedUnread: string[]
  starred: Record<string, string[]>      // newest first
}

/** What the server keeps per chat (GET /chat-settings, PATCH response, chat-settings.updated frame). */
export interface ServerChatSetting {
  conversationKey: string; pinned: boolean; pinnedAt?: string | null; archived: boolean; favourite: boolean; markedUnread: boolean
  mutedUntil?: number | null; clearedAt?: string | null; deletedAt?: string | null; version?: number; starred?: string[]
}

/** A partial change. mutedUntil: epoch ms, -1 = always, 0 = unmute. */
export interface SettingPatch {
  pinned?: boolean; archived?: boolean; favourite?: boolean; markedUnread?: boolean; mutedUntil?: number
  clear?: boolean; clearedAt?: string; delete?: boolean; star?: string[]; unstar?: string[]
}

const has = (l: string[], k: string) => l.includes(k)

/** What changed locally, per chat, as server patches. */
export function diffLocal(prev: LocalChatState, next: LocalChatState): Record<string, SettingPatch> {
  const out: Record<string, SettingPatch> = {}
  const put = (k: string, p: SettingPatch) => { out[k] = mergePatch(out[k], p) }
  const flag = (a: string[], b: string[], field: 'pinned' | 'archived' | 'favourite' | 'markedUnread') => {
    for (const k of new Set([...a, ...b])) if (has(a, k) !== has(b, k)) put(k, { [field]: has(b, k) } as SettingPatch)
  }
  flag(prev.pinned, next.pinned, 'pinned')
  flag(prev.archived, next.archived, 'archived')
  flag(prev.favorites, next.favorites, 'favourite')
  flag(prev.markedUnread, next.markedUnread, 'markedUnread')
  for (const k of new Set([...Object.keys(prev.mutedUntil), ...Object.keys(next.mutedUntil)])) {
    const a = prev.mutedUntil[k], b = next.mutedUntil[k]
    if (a !== b) put(k, { mutedUntil: b === undefined ? 0 : b })
  }
  for (const k of new Set([...Object.keys(prev.starred), ...Object.keys(next.starred)])) {
    const a = prev.starred[k] ?? [], b = next.starred[k] ?? []
    const star = b.filter((id) => !a.includes(id)), unstar = a.filter((id) => !b.includes(id))
    if (star.length || unstar.length) put(k, { ...(star.length ? { star } : {}), ...(unstar.length ? { unstar } : {}) })
  }
  return out
}

/** Merge a newer partial change into an older one still waiting to be sent. */
export function mergePatch(a: SettingPatch | undefined, b: SettingPatch): SettingPatch {
  const out: SettingPatch = { ...(a ?? {}), ...b }
  const star = new Set(a?.star ?? []), unstar = new Set(a?.unstar ?? [])
  for (const id of b.star ?? []) { star.add(id); unstar.delete(id) }
  for (const id of b.unstar ?? []) { unstar.add(id); star.delete(id) }
  if (star.size) out.star = [...star]; else delete out.star
  if (unstar.size) out.unstar = [...unstar]; else delete out.unstar
  if (a?.clearedAt && b.clearedAt) out.clearedAt = a.clearedAt > b.clearedAt ? a.clearedAt : b.clearedAt
  if (a?.delete || b.delete) out.delete = true
  return out
}

function setIn(list: string[], k: string, on: boolean): string[] {
  return on ? (list.includes(k) ? list : [k, ...list]) : list.filter((x) => x !== k)
}

/** Apply one chat's server state. */
export function applyServer(local: LocalChatState, s: ServerChatSetting): LocalChatState {
  const k = s.conversationKey
  const mutedUntil = { ...local.mutedUntil }
  if (s.mutedUntil === -1 || (s.mutedUntil && s.mutedUntil > 0)) mutedUntil[k] = s.mutedUntil; else delete mutedUntil[k]
  const starred = { ...local.starred }
  if (s.starred?.length) starred[k] = [...s.starred]; else delete starred[k]
  return {
    pinned: setIn(local.pinned, k, s.pinned), archived: setIn(local.archived, k, s.archived), favorites: setIn(local.favorites, k, s.favourite),
    markedUnread: setIn(local.markedUnread, k, s.markedUnread), mutedUntil, starred,
  }
}

/** The whole server state replaces the synced fields (pins ordered newest first, max 3). */
export function applyAllServer(all: ServerChatSetting[]): LocalChatState {
  let st: LocalChatState = { pinned: [], mutedUntil: {}, favorites: [], archived: [], markedUnread: [], starred: {} }
  for (const s of all) st = applyServer(st, s)
  const at = new Map(all.filter((s) => s.pinned).map((s) => [s.conversationKey, s.pinnedAt ?? '']))
  st.pinned = [...st.pinned].sort((a, b) => (at.get(b) ?? '').localeCompare(at.get(a) ?? '')).slice(0, 3)
  return st
}

/** Messages to drop for a clear made on another device: those sent at or before the clear point. */
export function idsClearedBy<T extends { id: string; sentAt: string }>(messages: T[], clearedAt: string): string[] {
  return messages.filter((m) => m.sentAt <= clearedAt).map((m) => m.id)
}
