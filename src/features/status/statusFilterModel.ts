/** 29 Dec (tester rows 50–51): Status filters and "My channels" (pure, no React Native). */
export type StatusFilter = 'all' | 'contacts' | 'channels'

/** Channels I own or run (owner or admin), still open, newest activity first. */
export function ownedChannels<T extends { myRole: 'OWNER' | 'ADMIN' | null; closedAt?: string | null; lastPostAt?: string | null; createdAt?: string }>(list: T[]): T[] {
  return list.filter((c) => (c.myRole === 'OWNER' || c.myRole === 'ADMIN') && !c.closedAt)
    .sort((a, b) => (b.lastPostAt ?? b.createdAt ?? '').localeCompare(a.lastPostAt ?? a.createdAt ?? ''))
}
