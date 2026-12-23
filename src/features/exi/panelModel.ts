/**
 * Pure helpers for the floating "Hey Exi" panel (tester rows 88/89). No React Native — tested in
 * test/r1116-exi.test.ts.
 */

/**
 * Bar heights (0.08…1) for the waveform. `level` is the recogniser's input volume (-2 … 10, below 0 is
 * silence); `phase` advances every frame so the bars ripple instead of moving in lock step.
 */
export function levelToBars(level: number, phase: number, count = 5): number[] {
  const v = Math.max(0, Math.min(1, (Number.isFinite(level) ? level : -2) / 10))
  const out: number[] = []
  for (let i = 0; i < count; i++) {
    const centre = 1 - Math.abs(i - (count - 1) / 2) / ((count - 1) / 2 + 1) // middle bars taller
    const ripple = 0.5 + 0.5 * Math.sin(phase * 0.9 + i * 1.3)
    const idle = 0.08 + 0.06 * ripple
    out.push(Math.max(0.08, Math.min(1, idle + v * centre * (0.55 + 0.45 * ripple))))
  }
  return out
}

/**
 * Panel state: what Exi is doing right now (TC-337, 1 Dec).
 *   idle        nothing yet / cancelled — "Tap the mic to talk"
 *   listening   the recogniser is on — "Hey Exi is listening…", waveform follows the mic level
 *   paused      listening paused by you; what was heard so far is kept, Resume continues
 *   recognized  the words are final ("You said …"), about to be understood
 *   thinking    understanding / finding the contact / asking the server ("Processing")
 *   speaking    Exi is reading its answer aloud ("Responding")
 *   answer      Exi answered and waits for you (choose a contact, Yes, …)
 *   done        the action ran (call started, chat opened) — "Completed"
 *   error       recognition / network / action failed — Retry
 *   permission  microphone permission is missing — Allow
 */
export type PanelPhase = 'idle' | 'listening' | 'paused' | 'recognized' | 'thinking' | 'speaking' | 'answer' | 'done' | 'error' | 'permission'

/** The eight states the panel shows (paused is shown as its own "Paused" label). */
export type PanelState = 'idle' | 'listening' | 'paused' | 'processing' | 'recognized' | 'responding' | 'completed' | 'error' | 'permission'
export function panelState(p: PanelPhase): PanelState {
  switch (p) {
    case 'thinking': return 'processing'
    case 'speaking': return 'responding'
    case 'answer': case 'done': return 'completed'
    default: return p
  }
}

/**
 * Which controls do what in each phase.
 *  left:  pause (listening) · resume (paused) · cancel (working) · retry (finished / failed) · none (idle)
 *  mic:   start a new turn · finish (stop listening and use what was heard) · allow (permission)
 *  youSaid: show "You said" with Cancel / Retry under it.
 */
export interface PanelControls { left: 'pause' | 'resume' | 'cancel' | 'retry' | null; mic: 'start' | 'finish' | 'allow'; youSaid: boolean }
export function panelControls(p: PanelPhase, heard: string): PanelControls {
  const said = heard.trim().length > 0
  switch (p) {
    case 'listening': return { left: 'pause', mic: 'finish', youSaid: false }
    case 'paused': return { left: 'resume', mic: 'start', youSaid: said }
    case 'recognized': case 'thinking': case 'speaking': return { left: 'cancel', mic: 'start', youSaid: said }
    case 'answer': case 'done': case 'error': return { left: 'retry', mic: 'start', youSaid: said }
    case 'permission': return { left: null, mic: 'allow', youSaid: false }
    default: return { left: null, mic: 'start', youSaid: said }
  }
}

/** Seconds a clearly-matched call waits (with Cancel / Call now) before it is placed. */
export const CALL_COUNTDOWN_S = 3
/**
 * One contact matched. Exactly the saved name (or "Ravi" → "Ravi Kumar", score ≥ 85): count down and
 * call, with Cancel. A sound-alike / spelling guess ("Neeta" → "Neetha"): ask — never call on a guess.
 */
export function callConfirmation(score: number): 'countdown' | 'ask' {
  return score >= 85 ? 'countdown' : 'ask'
}

/** What opened the panel. */
export interface PanelRequest {
  /** The wake word ("Hey Exi") opened it — the service may already be hearing the request. */
  wake: boolean
  /** The wake service captured speech itself (exiwave://exi?…&native=1). */
  native: boolean
  /** Already-heard text to act on straight away (e.g. a call command said on the Exi tab). */
  text?: string
  /** The app was in the background (or closed): closing the panel sends it back there. */
  fromBackground?: boolean
  /** Changes on every request so the same request twice still runs. */
  t: number
}

/**
 * The "Hey Exi" deep link the wake service opens: exiwave://exi?listen=1&wake=1&native=1&t=… (also
 * accepted as a path, "/exi?listen=1…"). Returns null for any other link.
 */
export function parseWakeLink(url: string): { wake: boolean; native: boolean; t: number } | null {
  const m = /^(?:[a-z][\w+.-]*:\/\/\/?)?\/?(?:--\/)?exi\/?\?(.*)$/i.exec((url ?? '').trim())
  if (!m) return null
  const q: Record<string, string> = {}
  for (const part of m[1].split('#')[0].split('&')) {
    const i = part.indexOf('=')
    if (i > 0) { try { q[decodeURIComponent(part.slice(0, i))] = decodeURIComponent(part.slice(i + 1)) } catch { /* bad escape */ } }
  }
  if (q.listen !== '1') return null
  const t = Number(q.t)
  return { wake: q.wake === '1', native: q.native === '1', t: Number.isFinite(t) && t > 0 ? t : 0 }
}
