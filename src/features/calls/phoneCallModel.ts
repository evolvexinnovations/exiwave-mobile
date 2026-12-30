/**
 * How ExiWave behaves around normal (SIM) phone calls. Pure rules, unit-tested.
 *   - Starting an ExiWave call while a phone call is going on: refused with a message.
 *   - An ExiWave call coming in during a phone call: not rung; the caller is told "On another call".
 *   - A phone call taking over during an ExiWave call: the ExiWave call goes ON HOLD (my mic off,
 *     both people see it), and comes back when the phone call ends.
 */
export type PhoneCallState = 'offhook' | 'ringing' | 'idle'

/** A normal phone call is connected or being dialled. */
export function onPhoneCall(s: string | null | undefined): boolean { return s === 'offhook' }

/** May an ExiWave call be started right now? */
export function blocksNewCall(s: string | null | undefined): boolean { return onPhoneCall(s) }

/** An ExiWave call comes in: ring it, or answer "busy" for the caller. */
export function incomingWhile(s: string | null | undefined): 'ring' | 'busy' { return onPhoneCall(s) ? 'busy' : 'ring' }

/** Next hold state for this phone from the latest phone-call state. */
export function holdStep(onHold: boolean, s: string | null | undefined): { onHold: boolean; changed: boolean } {
  const next = onPhoneCall(s)
  return { onHold: next, changed: next !== onHold }
}

/** The hold message on the call screen: mine wins (I can't hear them anyway). */
export function holdBanner(mine: boolean, peer: boolean): 'me' | 'peer' | null {
  return mine ? 'me' : peer ? 'peer' : null
}

/** The data-channel message both phones exchange: {t:'hold', on}. */
export function parseHold(p: Record<string, unknown>): boolean | null {
  return p.t === 'hold' && typeof p.on === 'boolean' ? p.on : null
}

// ---------------------------------------------------------------- central interruption model (TC-128/129, 30 Nov)

/** One state for "where is this call", derived from the call store (both phones derive it the same way). */
export type CallLifecycle = 'IDLE' | 'OUTGOING' | 'RINGING' | 'CONNECTING' | 'ACTIVE' | 'HOLD' | 'RESUMING' | 'RECONNECTING' | 'ENDED' | 'FAILED'
/** Why the call is interrupted, tracked separately from the state. */
export type CallInterruption = 'NORMAL_SIM_CALL' | 'AUDIO_FOCUS_LOSS' | 'MICROPHONE_UNAVAILABLE' | 'NETWORK_INTERRUPTION' | 'BLUETOOTH_DEVICE_CHANGE' | 'USER_ACTION'

export function lifecycleOf(s: { phase: string; onHold: boolean; resuming?: boolean; reconnecting?: boolean; remoteJoined?: boolean; error?: string | null }): CallLifecycle {
  switch (s.phase) {
    case 'idle': return 'IDLE'
    case 'outgoing': return 'OUTGOING'
    case 'incoming': return 'RINGING'
    case 'ended': return s.error ? 'FAILED' : 'ENDED'
    case 'active':
      if (s.onHold) return 'HOLD'
      if (s.resuming) return 'RESUMING'
      if (s.reconnecting) return 'RECONNECTING'
      return s.remoteJoined === false ? 'CONNECTING' : 'ACTIVE'
    default: return 'IDLE'
  }
}

/**
 * What a change in the phone-call state means for a running ExiWave call.
 *   offhook (SIM call answered / dialling) → HOLD: my mic AND their voice off, the other phone told.
 *   ringing → nothing yet: the phone rings over the call; answering it is what puts us on hold.
 *   idle after a hold (SIM call ended, or it was rejected) → RESUME: audio session re-acquired, route,
 *   mic and their voice restored, the other phone told.
 * The ExiWave call itself is never ended by this.
 */
export type HoldAction = 'none' | 'hold' | 'resume'
export function holdAction(onHold: boolean, s: string | null | undefined): HoldAction {
  const sim = onPhoneCall(s)
  if (sim && !onHold) return 'hold'
  if (!sim && onHold) return 'resume'
  return 'none'
}

/** May a NEW ExiWave call (1:1 or group, start or join) begin? 'phone' = refused, a SIM call is on. */
export function startGate(phoneState: string | null | undefined, exiPhase: string): 'ok' | 'phone' | 'busy' {
  if (onPhoneCall(phoneState)) return 'phone'
  if (exiPhase !== 'idle') return 'busy'
  return 'ok'
}
