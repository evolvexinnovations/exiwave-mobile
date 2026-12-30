import { stripWakePhrase } from './transcript'

/**
 * One "Hey Exi / mic" listening turn, as a pure state machine (no React Native — tested in test/qa1109-misc.test.ts).
 * The screen feeds it the recogniser's events and a 200 ms tick, and does what it answers.
 *
 * Why (tester bug 45, 9 Nov — "within ~2 s it says I didn't catch that"):
 *  - We ran the recogniser in single-shot mode with Android's end-of-speech silence set to 0.9 s (0.63 s "possibly
 *    complete") and our own 1.1 s stop timer after every partial. Any pause — e.g. after "Hey Exi" — ended the turn;
 *    the final then held only the wake phrase (or nothing) and Exi said "I didn't catch that".
 *  - 'no-speech' / 'speech-timeout' always meant "didn't catch", even when partial words had been heard, and even when
 *    Google's recogniser fired it spuriously right after starting (common while the "Hey Exi" service is still
 *    letting go of the microphone).
 *  - A late 'end'/'aborted' from the previous recogniser run could land on the new turn and end it.
 * Now the recogniser runs continuously and THIS decides when you've finished: longer pauses are allowed (and a much
 * longer one after just "Hey Exi"), heard words are never thrown away, an instant spurious failure gets one silent
 * restart, and stale events from before this turn's 'start' are ignored.
 *
 * TC-254 (1 Dec, seen on an iQOO / Android 15 phone): in continuous mode Android's recogniser still gives up by
 * itself after ~2–3 s of silence ('no-speech' / an empty 'end'). Only a failure in the first 1.8 s was restarted,
 * so tapping the mic and starting to talk after 2–3 s ended in "I didn't catch that". Now a quiet engine stop with
 * nothing heard is restarted silently until the turn's first-word window (8 s, counted from the FIRST run of the
 * turn — `turnStartedAt`) is used up. Tapping the mic to finish, and mic/engine-not-ready errors, keep the old rule.
 */
export type ListenAction =
  | { kind: 'none' }
  | { kind: 'stop' }
  | { kind: 'deliver'; text: string; confidence: number }
  | { kind: 'didntCatch' }
  | { kind: 'restart' }
  | { kind: 'fail'; error: string }

export const LISTEN_TIMING = {
  /** Nothing heard at all for this long → stop (then "didn't catch that"). */
  firstWordMs: 8000,
  /** Pause after a real request → you've finished. */
  silenceMs: 1700,
  /** Pause after only "Hey Exi" → still waiting for the request. */
  wakeOnlySilenceMs: 4000,
  /** A whole turn never runs longer than this. */
  maxMs: 25_000,
  /** After we ask the recogniser to stop, wait this long for its last words / 'end', then finish without it. */
  stopGraceMs: 1500,
  /** A failure this soon after starting is the engine/mic not being ready, not you: restart once, silently. */
  earlyMs: 1800,
  maxRestarts: 1,
  /** Quiet engine stops (nothing heard) restarted within the first-word window, per turn. */
  maxQuietRestarts: 5,
}

const SOFT_ERRORS = new Set(['no-speech', 'speech-timeout', 'aborted'])
const NOT_READY_ERRORS = new Set(['audio-capture', 'busy', 'client', 'unknown'])
const NONE: ListenAction = { kind: 'none' }

/** Join recogniser texts: iOS repeats the whole sentence so far, Android (continuous) sends each segment on its own. */
export function mergeHeard(acc: string, next: string): string {
  const a = acc.trim(), n = (next ?? '').trim()
  if (!n) return a
  if (!a) return n
  const al = a.toLowerCase(), nl = n.toLowerCase()
  if (nl.startsWith(al)) return n
  if (al.startsWith(nl) || al.endsWith(nl)) return a
  return `${a} ${n}`
}

export class ListenSession {
  private finals = ''
  private partial = ''
  private conf = -1
  private lastSpeechAt: number
  private stopAt = 0
  private engineStarted = false
  private done = false
  private readonly turnStartedAt: number
  /**
   * @param startedAt     when this recogniser run started
   * @param restarts      how many times this turn has already been restarted
   * @param turnStartedAt when the turn (its first run) started; defaults to `startedAt`
   */
  constructor(private readonly startedAt: number, private readonly restarts = 0, private readonly t = LISTEN_TIMING, turnStartedAt?: number) {
    this.turnStartedAt = typeof turnStartedAt === 'number' && turnStartedAt <= startedAt ? turnStartedAt : startedAt
    // The 8 s wait for the first word counts from the start of the turn, not from a silent restart.
    this.lastSpeechAt = this.turnStartedAt
  }

  /** Nothing heard and the engine stopped by itself: keep listening while the first-word window lasts. */
  private quietRestart(now: number): boolean {
    if (this.stopAt) return false
    return now - this.turnStartedAt < this.t.firstWordMs && this.restarts < this.t.maxQuietRestarts
  }

  /** Everything heard so far (finals + the words in flight). */
  heard(): string { return mergeHeard(this.finals, this.partial) }
  isDone(): boolean { return this.done }

  /** The recogniser is up ('start'). Events before this may belong to the previous run. */
  started(): void { this.engineStarted = true }

  speechStart(now: number): void { this.engineStarted = true; this.lastSpeechAt = now }

  result(transcript: string, isFinal: boolean, confidence: number | undefined, now: number): ListenAction {
    if (this.done) return NONE
    this.engineStarted = true
    const tr = (transcript ?? '').trim()
    if (!tr) return NONE
    this.lastSpeechAt = now
    // Partial results carry no real confidence (Android sends 0); only a final one counts.
    if (isFinal) { this.finals = mergeHeard(this.finals, tr); this.partial = ''; if (typeof confidence === 'number') this.conf = confidence }
    else this.partial = tr
    // We already asked it to stop and the last words are in: finish now.
    if (this.stopAt && isFinal) return this.finish(now)
    return NONE
  }

  /** You tapped the mic again: stop listening and use what was heard. */
  requestStop(now: number): void { if (!this.stopAt) this.stopAt = now }

  tick(now: number): ListenAction {
    if (this.done) return NONE
    if (this.stopAt) return now - this.stopAt >= this.t.stopGraceMs ? this.finish(now) : NONE
    const text = this.heard()
    const elapsed = now - this.startedAt
    let stop = elapsed >= this.t.maxMs
    if (!text) stop = stop || now - this.lastSpeechAt >= this.t.firstWordMs
    else stop = stop || now - this.lastSpeechAt >= (stripWakePhrase(text) ? this.t.silenceMs : this.t.wakeOnlySilenceMs)
    if (!stop) return NONE
    this.stopAt = now
    return { kind: 'stop' }
  }

  end(now: number): ListenAction {
    if (this.done) return NONE
    // A late 'end' from the previous run, arriving before this one has even started.
    if (!this.engineStarted && !this.heard() && now - this.startedAt < 600) return NONE
    return this.finish(now)
  }

  error(code: string, now: number): ListenAction {
    if (this.done) return NONE
    if (code === 'aborted' && !this.engineStarted) return NONE // the previous run being cancelled
    const text = this.heard()
    if (text) { this.done = true; return { kind: 'deliver', text, confidence: this.conf } }
    const early = now - this.startedAt < this.t.earlyMs && this.restarts < this.t.maxRestarts
    if (SOFT_ERRORS.has(code)) {
      this.done = true
      return early || this.quietRestart(now) ? { kind: 'restart' } : { kind: 'didntCatch' }
    }
    if (NOT_READY_ERRORS.has(code)) {
      this.done = true
      return early ? { kind: 'restart' } : { kind: 'fail', error: code }
    }
    this.done = true
    return { kind: 'fail', error: code }
  }

  private finish(now: number): ListenAction {
    this.done = true
    const text = this.heard()
    if (text) return { kind: 'deliver', text, confidence: this.conf }
    // You tapped the mic to finish: never start listening again by ourselves.
    if (!this.stopAt && now - this.startedAt < this.t.earlyMs && this.restarts < this.t.maxRestarts) return { kind: 'restart' }
    if (this.quietRestart(now)) return { kind: 'restart' }
    return { kind: 'didntCatch' }
  }
}
