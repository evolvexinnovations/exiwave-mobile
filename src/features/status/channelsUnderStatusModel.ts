import type { Channel } from '../../modules/round5'

/**
 * 6 Dec (owner list: "channels below status", "channel admin status"): under Status, the channels I follow or run.
 * Mine (owner / admin) first, then by newest post; closed ones only for their admins. Pure (tested).
 */
export function channelsForStatus(list: readonly Channel[]): Channel[] {
  const t = (c: Channel) => { const n = Date.parse(c.lastPostAt ?? c.createdAt); return Number.isFinite(n) ? n : 0 }
  return list
    .filter((c) => (c.following || !!c.myRole) && (!c.closedAt || !!c.myRole))
    .sort((a, b) => Number(!!b.myRole) - Number(!!a.myRole) || t(b) - t(a))
}
