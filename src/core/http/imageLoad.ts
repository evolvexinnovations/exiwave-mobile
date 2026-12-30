import { useEffect, useState } from 'react'
import { onConnectivityRestored } from '../network/connectivity'

/**
 * 5 Dec (owner): "in a few accounts, images don't show, randomly". Profile and group photos were fetched all at once
 * (one request per row on screen), a failure was silent and never retried, and an empty answer (a "not modified"
 * reply, a cut-off download) was kept as a blank image. Now:
 *  - at most MAX_PARALLEL photo downloads at a time (the rest wait their turn),
 *  - an empty or tiny body is a failure, not an image,
 *  - a failed photo is tried again after a short wait, and when the connection comes back.
 */
export const MAX_PARALLEL = 4
const MIN_IMAGE_BYTES = 32

let running = 0
const waiting: (() => void)[] = []

/** Run `job` when a download slot is free. */
export async function inImageQueue<T>(job: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((r) => waiting.push(r))
  running++
  try { return await job() } finally {
    running--
    waiting.shift()?.()
  }
}

/** A real image body? (A 304 / empty / truncated answer is not.) */
export function usableImage(bytes: ArrayBuffer | Uint8Array | null | undefined): boolean {
  return !!bytes && bytes.byteLength >= MIN_IMAGE_BYTES
}

/** Waits before trying a failed photo again: 3 s, 10 s, 30 s, then only on reconnect / next open. */
const STEPS = [3_000, 10_000, 30_000]
export function photoRetryDelay(attempt: number): number | null {
  return attempt >= 0 && attempt < STEPS.length ? STEPS[attempt] : null
}

/**
 * Retry state for one photo: put `attempt` in the load effect's deps, call `fail()` when a load fails and `ok()`
 * when it works. After a failure, `attempt` goes up after the next wait, or as soon as the connection comes back.
 */
export function usePhotoRetry(): { attempt: number; fail: () => void; ok: () => void } {
  const [attempt, setAttempt] = useState(0)
  const [fails, setFails] = useState(0)
  useEffect(() => {
    if (fails === 0) return
    const bump = () => setAttempt((n) => n + 1)
    const off = onConnectivityRestored(bump)
    const wait = photoRetryDelay(fails - 1)
    const timer = wait === null ? null : setTimeout(bump, wait)
    return () => { off(); if (timer) clearTimeout(timer) }
  }, [fails])
  return { attempt, fail: () => setFails((n) => n + 1), ok: () => setFails(0) }
}
