// Pure rules for status resharing (TC-253). The server enforces each of them again.

export type ReshareCandidate = {
  id: string
  own: boolean
  /** The ORIGINAL author's "Allow sharing" (from the server; undefined on an older server = no). */
  allowShare?: boolean
  reshare?: { originalId: string; originalAuthorId: string } | null
}

/** Show the Reshare action: someone else's status whose author allows sharing (never my own content back to me). */
export function canReshare(s: ReshareCandidate | null | undefined, myId: string | null | undefined): boolean {
  if (!s || s.own || s.allowShare !== true) return false
  if (s.reshare && myId && s.reshare.originalAuthorId === myId) return false
  return true
}

/** Resharing a reshare reshares the original (attribution stays with its author). */
export function reshareTarget(s: Pick<ReshareCandidate, 'id' | 'reshare'>): string {
  return s.reshare?.originalId ?? s.id
}

/** The attribution line under the name: who it is reshared from (null for an ordinary status). */
export function attribution(s: Pick<ReshareCandidate, 'reshare'> | null | undefined, nameOf: (id: string) => string): string | null {
  return s?.reshare ? nameOf(s.reshare.originalAuthorId) : null
}

/** One reshare at a time: a second tap while the first is on its way does nothing. */
export function createReshareGate() {
  let busy = false
  return {
    get busy() { return busy },
    async run<T>(fn: () => Promise<T>): Promise<T | undefined> {
      if (busy) return undefined
      busy = true
      try { return await fn() } finally { busy = false }
    }
  }
}
