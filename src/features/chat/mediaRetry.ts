/**
 * 5 Dec (owner): photos that failed to load (offline, a slow network, a busy server) stayed blank. How long to
 * wait before the next automatic try: 4 s, 15 s, 60 s, then only when the connection comes back (or a tap).
 */
const STEPS = [4_000, 15_000, 60_000]
export function retryDelayMs(attempt: number): number | null {
  return attempt >= 0 && attempt < STEPS.length ? STEPS[attempt] : null
}
