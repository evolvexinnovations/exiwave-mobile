import type { CallCard } from '../chat/r1116Model'

/**
 * 5 Dec (owner): group calls were missing afterwards, both in the group chat and in Calls. The server's
 * history (GET /group-calls/history, GET /groups/{id}/calls) is turned into the same shapes the app already
 * shows for 1:1 calls. No React here (tested in test/group-calls-1205.test.ts).
 */
export interface GroupCallItem {
  id: string; groupId: string; groupName: string; startedBy: string; media: 'AUDIO' | 'VIDEO'; state: 'ACTIVE' | 'ENDED' | string
  createdAt: string; endedAt: string | null; joined: boolean; myDurationMs: number; peakParticipants: number
}

export interface GroupCallRow {
  kind: 'group'; id: string; groupId: string; groupName: string; media: 'AUDIO' | 'VIDEO'; at: string
  outgoing: boolean; missed: boolean; active: boolean; durationMs: number
}

export function groupCallRow(c: GroupCallItem, myId: string | null | undefined): GroupCallRow {
  const outgoing = !!myId && c.startedBy === myId
  const active = c.state === 'ACTIVE'
  return {
    kind: 'group', id: c.id, groupId: c.groupId, groupName: c.groupName, media: c.media === 'VIDEO' ? 'VIDEO' : 'AUDIO', at: c.createdAt,
    outgoing, active, missed: !active && !outgoing && !c.joined, durationMs: Math.max(0, c.myDurationMs || 0),
  }
}

/** Rows for the Calls tab filters: All, Missed, Outgoing (= calls I started). */
export function groupRowsFor(items: readonly GroupCallItem[] | undefined, filter: 'all' | 'missed' | 'outgoing', myId: string | null | undefined): GroupCallRow[] {
  return (items ?? []).map((c) => groupCallRow(c, myId))
    .filter((r) => filter === 'all' || (filter === 'missed' ? r.missed : r.outgoing))
}

/** Two newest-first lists into one, newest first (stable for equal times). */
export function mergeNewestFirst<A extends { at: string }, B extends { at: string }>(a: readonly A[], b: readonly B[]): (A | B)[] {
  const t = (x: { at: string }) => { const n = Date.parse(x.at); return Number.isFinite(n) ? n : 0 }
  return [...a, ...b].sort((x, y) => t(y) - t(x))
}

/** Ended group calls as chat cards inside the group (oldest first, like the 1:1 cards). */
export function groupCallCards(items: readonly GroupCallItem[] | undefined, myId: string | null | undefined): CallCard[] {
  const out: CallCard[] = []
  for (const c of items ?? []) {
    if (c.state === 'ACTIVE' || !Number.isFinite(Date.parse(c.createdAt))) continue
    const r = groupCallRow(c, myId)
    out.push({ id: c.id, at: c.createdAt, media: r.media, direction: r.outgoing ? 'outgoing' : r.missed ? 'missed' : 'incoming', durationMs: r.durationMs, group: true })
  }
  return out.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}

/**
 * 5 Dec (owner): selecting calls in the Calls tab to delete them. A row's key is what's selected; a row can stand
 * for several calls (the Missed tab folds back-to-back missed calls into one row), so the server gets every id.
 */
export type CallLogRow = { kind: 'direct'; ids: string[]; call: { id: string } } | GroupCallRow
export function rowKey(r: CallLogRow): string { return r.kind === 'group' ? 'g:' + r.id : 'd:' + r.call.id }
export function callIdsFor(rows: readonly CallLogRow[], keys: readonly string[]): string[] {
  const want = new Set(keys)
  const out: string[] = []
  for (const r of rows) if (want.has(rowKey(r))) out.push(...(r.kind === 'group' ? [r.id] : r.ids))
  return [...new Set(out)]
}
export function toggleKey(keys: readonly string[], key: string): string[] {
  return keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]
}
