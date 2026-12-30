/**
 * Pure rules for the 16 Nov call fixes (no React Native, unit-tested in test/r1116-call.test.ts):
 *  - what to do with an incoming call while this phone is already in a call (→ "On another call");
 *  - whether a ringing incoming screen must stop because the server says the call is over;
 *  - call-history duration and direction (Calls tab entries + call details);
 *  - picture-in-picture detection; where floating reactions start and how far they travel.
 */
import type { CallView } from '../../modules/types'

export type Phase = 'idle' | 'outgoing' | 'incoming' | 'active' | 'ended'

/**
 * An incoming 1:1 call arrives (socket frame or push).
 *  ring   → show the incoming screen + ringtone
 *  ignore → it's the call already ringing here (push and socket frame both arrived)
 *  busy   → I'm in another call (1:1, group or call link): decline as BUSY so the caller sees
 *           "On another call" instead of "Calling…" forever
 *  replace → the last call's end screen is still showing: close it and ring
 */
export function incomingDecision(input: { phase: Phase; currentCallId: string | null; incomingCallId: string }): 'ring' | 'ignore' | 'busy' | 'replace' {
  const { phase, currentCallId, incomingCallId } = input
  if (currentCallId === incomingCallId) return 'ignore'
  if (phase === 'idle') return 'ring'
  if (phase === 'ended') return 'replace'
  // outgoing / active / another call ringing here / a group or link call (no 1:1 call id): busy
  return 'busy'
}

/** The incoming screen is up: does the server's view of the call mean ringing must stop now? */
export function ringingOver(serverState: string | null | undefined): boolean {
  return !!serverState && serverState !== 'RINGING'
}

/** How often the incoming screen re-checks the call while it rings (socket frames get lost in the background). */
export const INCOMING_CHECK_MS = 3000

/** Talk time in whole seconds (connected → ended), or null when the call never connected. */
export function callDurationSec(c: Pick<CallView, 'connectedAt' | 'acceptedAt' | 'endedAt' | 'state'>): number | null {
  const from = c.connectedAt ?? c.acceptedAt
  if (!from || !c.endedAt) return null
  const ms = Date.parse(c.endedAt) - Date.parse(from)
  if (!isFinite(ms) || ms < 0) return null
  return Math.round(ms / 1000)
}

/** Split seconds into hours / minutes / seconds. */
export function splitDuration(sec: number): { h: number; m: number; s: number } {
  const t = Math.max(0, Math.round(sec))
  return { h: Math.floor(t / 3600), m: Math.floor((t % 3600) / 60), s: t % 60 }
}

/**
 * "1 h 2 min 5 s", "3 min 0 s", "42 s" — unit words come from the language file (with {n}).
 * Hours only when there are any; seconds always.
 */
export function formatDuration(sec: number, units: { h: string; m: string; s: string }): string {
  const { h, m, s } = splitDuration(sec)
  const part = (tpl: string, n: number) => tpl.split('{n}').join(String(n))
  const out: string[] = []
  if (h) out.push(part(units.h, h))
  if (h || m) out.push(part(units.m, m))
  out.push(part(units.s, s))
  return out.join(' ')
}

export type CallDirection = 'incoming' | 'outgoing' | 'missed'
/** Outgoing for calls I made; missed for incoming ones I never answered; else incoming. */
export function callDirection(c: Pick<CallView, 'outgoing'>, missed: boolean): CallDirection {
  return c.outgoing ? 'outgoing' : missed ? 'missed' : 'incoming'
}

/** Outcome line of the details screen (null = a normal completed call). */
export function callOutcome(c: Pick<CallView, 'endReason' | 'outgoing' | 'state'>): 'declined' | 'busy' | 'notAnswered' | 'cancelled' | 'failed' | 'ongoing' | null {
  switch (c.endReason) {
    case 'DECLINED': return 'declined'
    case 'BUSY': return 'busy'
    case 'TIMEOUT': return 'notAnswered'
    case 'CANCELLED': return c.outgoing ? 'cancelled' : 'notAnswered'
    case 'FAILED': return 'failed'
  }
  return c.state !== 'ENDED' && !c.endReason ? 'ongoing' : null
}

/**
 * Are we drawn inside Android's picture-in-picture window? Android's own flag first; if it isn't
 * reported yet (it can lag the resize by a frame), a window far smaller than the screen while the
 * app is not in front counts too. (The old check also required width < 420 and height < 600 dp —
 * a PiP window enlarged by the user failed it and showed the full call screen squeezed in.)
 */
export function inPipWindow(input: { nativePip: boolean; appActive: boolean; win: { width: number; height: number }; screen: { width: number; height: number } }): boolean {
  if (input.nativePip) return true
  if (input.appActive) return false
  const { win, screen } = input
  if (!screen.width || !screen.height || !win.width || !win.height) return false
  return win.width < screen.width * 0.6 && win.height < screen.height * 0.6
}

/**
 * Floating reaction inside a tile/area of height h: starts at the centre of it (the sender's
 * avatar/tile centre) and rises, staying fully inside (emoji box = size px) — never past the top,
 * and the area itself never reaches into the controls.
 */
export function reactionPath(h: number, size = 44, maxTravel = 150): { top: number; travel: number } {
  const top = Math.max(0, h / 2 - size / 2)
  const travel = Math.max(0, Math.min(maxTravel, top - 4))
  return { top, travel }
}

/** Main 1:1 view: a shared screen is boxed between the header and the controls; a camera fills the screen. */
export function mainVideoMode(source: string | null | undefined): 'none' | 'fill' | 'boxed' {
  if (!source) return 'none'
  return source === 'screen_share' ? 'boxed' : 'fill'
}
