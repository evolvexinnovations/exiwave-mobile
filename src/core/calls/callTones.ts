// Pure call-tone policy (no React Native) so the ringtone/ringback rules are unit-tested.
//
// Outgoing:  dialing (server reached, callee not yet ringing) → silent "Calling…"
//            alerting (a callee device confirmed it is ringing)  → RINGBACK (the caller-side tone)
//            connected / rejected / cancelled / timeout / failed  → nothing
// Incoming:  ringing → RINGTONE (the phone's own ringtone), anything after → nothing.
// The caller's phone never plays the incoming ringtone, and the two tones never overlap.

export type CallTone = 'none' | 'ringtone' | 'ringback'

export type ToneState =
  | { dir: 'none' }
  | { dir: 'outgoing'; stage: 'dialing' | 'alerting' | 'connected' | 'ended' }
  | { dir: 'incoming'; stage: 'ringing' | 'answered' | 'ended' }

export function toneFor(s: ToneState): CallTone {
  if (s.dir === 'outgoing') return s.stage === 'alerting' ? 'ringback' : 'none'
  if (s.dir === 'incoming') return s.stage === 'ringing' ? 'ringtone' : 'none'
  return 'none'
}

export type ToneEvent =
  | 'dial' | 'remote-alerting' | 'remote-answered' | 'media-connected' | 'incoming' | 'answer' | 'end'

/**
 * Transition on an event. Unknown/out-of-order events leave the state unchanged (e.g. a late
 * "remote-alerting" after the call connected must not restart ringback; a duplicate "incoming" while
 * already in a call must not ring).
 */
export function nextTone(s: ToneState, e: ToneEvent): ToneState {
  switch (e) {
    case 'dial': return s.dir === 'none' ? { dir: 'outgoing', stage: 'dialing' } : s
    case 'remote-alerting': return s.dir === 'outgoing' && s.stage === 'dialing' ? { dir: 'outgoing', stage: 'alerting' } : s
    case 'remote-answered':
    case 'media-connected':
      if (s.dir === 'outgoing' && (s.stage === 'dialing' || s.stage === 'alerting')) return { dir: 'outgoing', stage: 'connected' }
      return s
    case 'incoming': return s.dir === 'none' ? { dir: 'incoming', stage: 'ringing' } : s
    case 'answer': return s.dir === 'incoming' && s.stage === 'ringing' ? { dir: 'incoming', stage: 'answered' } : s
    case 'end': return { dir: 'none' }
  }
}

/** What the audio layer must do to move from one tone to another (idempotent: same tone → nothing). */
export function toneDiff(from: CallTone, to: CallTone): { stop: CallTone[]; start: CallTone | null } {
  if (from === to) return { stop: [], start: null }
  return { stop: from === 'none' ? [] : [from], start: to === 'none' ? null : to }
}
