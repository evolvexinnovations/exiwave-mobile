/**
 * ExiScan — the one scanned result, held in memory only (pure; unit-tested).
 *
 * Privacy: the decoded QR (UPI payment details included) lives in this module variable and nowhere else:
 * not in route params (navigation state), not in AsyncStorage / SecureStore / SQLite, not in logs or crash
 * reports, never sent to the ExiWave server. It is cleared when the person leaves the result screen, starts
 * a new scan, or right after the UPI app has been opened.
 */
import type { QrResult } from './qrParser'

let current: QrResult | null = null

export function setScanResult(r: QrResult): void {
  current = r
}
export function peekScanResult(): QrResult | null {
  return current
}
export function clearScanResult(): void {
  current = null
}

/** The same code seen again within this window is ignored (the camera reports it many times a second). */
export const SAME_CODE_COOLDOWN_MS = 2500

/**
 * Lets exactly one detection through at a time. While a code is being handled everything else is ignored;
 * after unlock(), the SAME text is still ignored for SAME_CODE_COOLDOWN_MS so a QR still in front of the
 * camera doesn't reopen the result the person just closed.
 */
export class ScanGate {
  private locked = false
  private last: string | null = null
  private lastAt = 0

  accept(data: string, now: number): boolean {
    if (this.locked) return false
    if (data === this.last && now - this.lastAt < SAME_CODE_COOLDOWN_MS) return false
    this.locked = true
    this.last = data
    this.lastAt = now
    return true
  }

  /** Done handling (result screen closed / invalid code shown). `now` restarts the same-code cooldown. */
  unlock(now: number): void {
    this.locked = false
    this.lastAt = now
  }

  /** Forget the last code (leaving the scanner) — nothing scanned is kept. */
  reset(): void {
    this.locked = false
    this.last = null
    this.lastAt = 0
  }

  get busy(): boolean {
    return this.locked
  }
}

/** Camera permission → what the scanner shows. */
export type CameraPermState = 'checking' | 'ask' | 'denied' | 'blocked' | 'granted'
export function cameraPermState(p: { granted: boolean; canAskAgain: boolean; status: string } | null): CameraPermState {
  if (!p) return 'checking'
  if (p.granted) return 'granted'
  if (p.status === 'undetermined') return 'ask'
  return p.canAskAgain ? 'denied' : 'blocked'
}

/**
 * UPI hand-off lifecycle. 'away' = the UPI app (or Android's chooser) was opened; when ExiWave comes back to
 * the front after having left, the person sees "Returned from payment application" — never a success or
 * failure, because ExiWave doesn't know (and doesn't ask) what happened in the payment app.
 */
export type PayPhase = 'confirm' | 'launching' | 'away' | 'returned'
export function payPhaseAfterAppState(phase: PayPhase, leftApp: boolean, next: string): { phase: PayPhase; leftApp: boolean } {
  if (phase !== 'away') return { phase, leftApp }
  if (next !== 'active') return { phase, leftApp: true }
  return leftApp ? { phase: 'returned', leftApp: false } : { phase, leftApp }
}
/** If the app never visibly left (some launchers open over ExiWave without backgrounding it), stop waiting after this. */
export const AWAY_FALLBACK_MS = 4000

/**
 * Which UPI option is pre-selected: the only app when there's one; Android's chooser when there are several
 * (the person can still pick one); nothing when none are installed (or on iOS with several — the person picks).
 * undefined = nothing selected; null = the system chooser.
 */
export function defaultUpiChoice(apps: { id: string }[], hasSystemChooser: boolean): string | null | undefined {
  if (apps.length === 1) return apps[0].id
  if (apps.length > 1 && hasSystemChooser) return null
  return undefined
}

/** Launch outcome → message key (null = launched; nothing is said about payment). */
export function launchErrorKey(r: 'launched' | 'noApp' | 'unavailable' | 'failed'): 'upi.launchUnavailable' | 'upi.launchNoApp' | 'upi.launchFailed' | null {
  return r === 'launched' ? null : r === 'unavailable' ? 'upi.launchUnavailable' : r === 'noApp' ? 'upi.launchNoApp' : 'upi.launchFailed'
}
