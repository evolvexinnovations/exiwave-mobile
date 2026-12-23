/**
 * System dialogs and pickers that ExiWave opens itself (microphone / camera permission prompts, the
 * photo picker, the camera, the document picker). On Android these are separate activities, so the
 * app is reported as "background" while they are up. The app lock must not treat that as leaving the
 * app — otherwise tapping the mic showed the permission prompt and then the fingerprint lock on top of
 * the chat. Pure (no React Native), unit-tested.
 */

/** A dialog that ended this recently still counts (Android reports "active" a moment after it closes). */
export const SYSTEM_DIALOG_GRACE_MS = 2000
/** Safety net: a picker the person left open for longer than this no longer suppresses the lock. */
export const SYSTEM_DIALOG_MAX_MS = 10 * 60_000

let open = 0
let lastBegin = 0
let lastEnd = 0

export function beginSystemDialog(now: number = Date.now()): void {
  open++
  lastBegin = now
}

export function endSystemDialog(now: number = Date.now()): void {
  if (open > 0) open--
  lastEnd = now
}

/** Is (or was, a moment ago) a system dialog / picker that we opened on screen? */
export function systemDialogActive(now: number): boolean {
  if (open > 0 && now - lastBegin < SYSTEM_DIALOG_MAX_MS) return true
  return lastEnd > 0 && now - lastEnd < SYSTEM_DIALOG_GRACE_MS
}

/** Run something that shows a system dialog or picker, marking it for the app lock. */
export async function withSystemDialog<T>(fn: () => Promise<T>): Promise<T> {
  beginSystemDialog()
  try {
    return await fn()
  } finally {
    endSystemDialog()
  }
}

/** Tests only. */
export function resetSystemDialogs(): void {
  open = 0; lastBegin = 0; lastEnd = 0
}
