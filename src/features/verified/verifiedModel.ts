/** Pure parts of the verified badge (unit-tested in test/verified-1211.test.ts). */

/** The server's answer → a lookup set. Anything malformed means "nobody verified", never "everybody". */
export function toVerifiedSet(res: unknown): ReadonlySet<string> {
  const ids = (res as { ids?: unknown } | null)?.ids
  return new Set(Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string' && x.length > 0) : [])
}

export function isVerifiedIn(ids: ReadonlySet<string> | null | undefined, userId: string | null | undefined): boolean {
  return !!ids && !!userId && ids.has(userId)
}
