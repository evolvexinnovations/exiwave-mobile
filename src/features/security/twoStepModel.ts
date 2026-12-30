/**
 * Two-step verification PIN (WhatsApp): setting it up (create → confirm) and the weekly "enter your
 * PIN" check that keeps people from forgetting it. Pure (no React Native), unit-tested in
 * test/r1116-settings.test.ts.
 *
 * Weekly check: the time of the last successful PIN entry is kept per account on the phone. When the
 * app is opened (cold start) or comes back to the foreground and 7 days or more have passed, the PIN
 * is asked for and the app stays covered until the right PIN is entered. Wrong PINs are counted;
 * after a few the next try has to wait (the count survives restarting the app).
 */

export const PIN_LENGTH = 6
export const RECHECK_INTERVAL_MS = 7 * 24 * 60 * 60_000
/** Wrong PINs allowed before a wait is imposed. */
export const FREE_ATTEMPTS = 4
/** Waits after the 5th, 6th, 7th … wrong PIN in a row (the last one repeats). */
export const COOLDOWNS_MS = [30_000, 60_000, 5 * 60_000, 15 * 60_000, 30 * 60_000]
/** A last-check time this far in the future means the phone's clock was moved back: start again from now. */
const CLOCK_SKEW_MS = 24 * 60 * 60_000

export function isValidPin(pin: string): boolean {
  return new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin)
}

// ---- setup: create, then confirm -----------------------------------------------------------------

export type SetupStep = 'create' | 'confirm'
export interface SetupState { step: SetupStep; first: string; error: 'mismatch' | null; mismatches: number }
export interface SetupResult { state: SetupState; /** Both entries match: save this PIN. */ save?: string }

export function setupStart(): SetupState {
  return { step: 'create', first: '', error: null, mismatches: 0 }
}

/**
 * A complete PIN was typed. First entry → ask again to confirm. Second entry: same → save it;
 * different → "PINs don't match", stay on the confirm step and let them retry; after three misses
 * start over from the first entry (they may have mistyped the first one).
 */
export function setupEnter(s: SetupState, pin: string): SetupResult {
  if (!isValidPin(pin)) return { state: s }
  if (s.step === 'create') return { state: { step: 'confirm', first: pin, error: null, mismatches: 0 } }
  if (pin === s.first) return { state: { ...s, error: null }, save: pin }
  const mismatches = s.mismatches + 1
  if (mismatches >= 3) return { state: { step: 'create', first: '', error: 'mismatch', mismatches: 0 } }
  return { state: { ...s, error: 'mismatch', mismatches } }
}

// ---- weekly check --------------------------------------------------------------------------------

export interface RecheckRecord {
  /** Last time the PIN was entered correctly (set, sign-in with PIN, or a check). */
  lastOkAt: number | null
  /** Wrong PINs in a row since then. */
  failures: number
  /** No new try before this time (0 = none). */
  lockedUntil: number
  /** Last known "two-step is on" (used while the profile can't be loaded, e.g. offline). */
  enabled: boolean
}

export function emptyRecord(): RecheckRecord {
  return { lastOkAt: null, failures: 0, lockedUntil: 0, enabled: false }
}

/**
 * Make a stored record usable: no last-check time yet (PIN set before this version, or on another
 * install) starts the 7 days from now; a time in the future (clock moved back) is reset to now.
 * Returns the same object when nothing needs changing.
 */
export function normaliseRecord(r: RecheckRecord, now: number): RecheckRecord {
  if (r.lastOkAt == null || !Number.isFinite(r.lastOkAt)) return { ...r, lastOkAt: now }
  if (r.lastOkAt > now + CLOCK_SKEW_MS) return { ...r, lastOkAt: now }
  return r
}

/** Should the PIN be asked for now? Never when two-step is off; otherwise once 7 days have passed. */
export function recheckDue(r: RecheckRecord, enabled: boolean, now: number): boolean {
  if (!enabled || r.lastOkAt == null) return false
  return now - r.lastOkAt >= RECHECK_INTERVAL_MS
}

/** When the next check falls due (for display / scheduling); null when two-step is off. */
export function nextCheckAt(r: RecheckRecord, enabled: boolean): number | null {
  return enabled && r.lastOkAt != null ? r.lastOkAt + RECHECK_INTERVAL_MS : null
}

export function cooldownFor(failures: number): number {
  if (failures <= FREE_ATTEMPTS) return 0
  return COOLDOWNS_MS[Math.min(failures - FREE_ATTEMPTS - 1, COOLDOWNS_MS.length - 1)]
}

/** Milliseconds until another try is allowed (0 = now). */
export function cooldownLeft(r: RecheckRecord, now: number): number {
  return Math.max(0, r.lockedUntil - now)
}

export function afterWrongPin(r: RecheckRecord, now: number): RecheckRecord {
  const failures = r.failures + 1
  const wait = cooldownFor(failures)
  return { ...r, failures, lockedUntil: wait ? now + wait : 0 }
}

export function afterCorrectPin(r: RecheckRecord, now: number): RecheckRecord {
  return { ...r, lastOkAt: now, failures: 0, lockedUntil: 0, enabled: true }
}

/** Wrong PINs left before a wait (for "2 attempts left"). */
export function attemptsLeft(r: RecheckRecord): number {
  return Math.max(0, FREE_ATTEMPTS - r.failures)
}

export function parseRecord(raw: unknown): RecheckRecord {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<RecheckRecord>
  return {
    lastOkAt: typeof r.lastOkAt === 'number' && Number.isFinite(r.lastOkAt) ? r.lastOkAt : null,
    failures: typeof r.failures === 'number' && r.failures > 0 ? Math.floor(r.failures) : 0,
    lockedUntil: typeof r.lockedUntil === 'number' && r.lockedUntil > 0 ? r.lockedUntil : 0,
    enabled: r.enabled === true
  }
}

// ---- local PIN hash (lets the weekly check work offline) -----------------------------------------

export type Sha256Hex = (input: string) => Promise<string>
export interface StoredPin { v: 1; salt: string; hash: string }

export function pinHashInput(salt: string, userId: string, pin: string): string {
  return `exiwave-2sv-v1:${salt}:${userId}:${pin}`
}

export async function makeStoredPin(userId: string, pin: string, salt: string, sha256: Sha256Hex): Promise<StoredPin> {
  return { v: 1, salt, hash: (await sha256(pinHashInput(salt, userId, pin))).toLowerCase() }
}

function sameHex(a: string, b: string): boolean {
  const x = a.toLowerCase(), y = b.toLowerCase()
  let diff = x.length ^ y.length
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0)
  return diff === 0
}

export async function checkStoredPin(userId: string, pin: string, stored: StoredPin | null, sha256: Sha256Hex): Promise<boolean> {
  if (!stored || !isValidPin(pin)) return false
  return sameHex(await sha256(pinHashInput(stored.salt, userId, pin)), stored.hash)
}

export function parseStoredPin(raw: string | null): StoredPin | null {
  if (!raw) return null
  try {
    const p = JSON.parse(raw) as Partial<StoredPin>
    return p && p.v === 1 && typeof p.salt === 'string' && typeof p.hash === 'string' ? { v: 1, salt: p.salt, hash: p.hash } : null
  } catch { return null }
}

/**
 * How a PIN check came out. The server is asked first (it holds the real PIN); only when it can't be
 * reached is the hash kept on this phone used. Nothing to check against offline → 'offline'
 * (the cover stays; they can try again when connected).
 */
export type CheckOutcome = 'ok' | 'wrong' | 'cooldown' | 'offline' | 'rateLimited'
export function decideCheck(server: 'ok' | 'wrong' | 'network' | 'rateLimited', local: boolean | null): CheckOutcome {
  if (server === 'ok') return 'ok'
  if (server === 'wrong') return 'wrong'
  if (server === 'rateLimited') return 'rateLimited'
  if (local === null) return 'offline'
  return local ? 'ok' : 'wrong'
}
