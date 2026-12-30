/**
 * Pure (TC-140): what the call screen says about a connection problem during a call / screen share.
 *  - 'interrupted': LiveKit is reconnecting by itself (the share continues when it's back).
 *  - 'waiting': the room dropped; waiting for internet and rejoining (share has to be started again).
 *  - 'failed': couldn't rejoin in time → Retry / End call.
 *  - 'shareAgain': back online, my screen capture ended with the drop → Share again / Not now.
 *  - 'peer': the other person's connection dropped → their picture/screen resumes when they're back.
 */
export type RecoveryState = 'none' | 'waiting' | 'failed' | 'shareAgain'
export type ConnectionNotice = 'none' | 'interrupted' | 'waiting' | 'failed' | 'shareAgain' | 'peer'

export function connectionNotice(s: { phase: string; reconnecting: boolean; recovery: RecoveryState; peerInterrupted: boolean }): ConnectionNotice {
  if (s.phase !== 'active') return 'none'
  if (s.recovery === 'failed') return 'failed'
  if (s.recovery === 'waiting') return 'waiting'
  if (s.recovery === 'shareAgain') return 'shareAgain'
  if (s.reconnecting) return 'interrupted'
  if (s.peerInterrupted) return 'peer'
  return 'none'
}

/**
 * Pure: a rejoin answer that means "this call is over for you" (ended, not found, no longer a member),
 * so recovery stops at once instead of retrying for two minutes. No answer / 5xx / 429 = keep trying.
 */
export function rejoinRefused(status: number | null | undefined): boolean {
  return status === 400 || status === 403 || status === 404 || status === 409 || status === 410
}

/** Pure: how screen sharing continues after a rejoin. */
export function shareAfterRejoin(carried: boolean, republished: boolean, interrupted: boolean): { screenSharing: boolean; recovery: RecoveryState } {
  if (carried && republished) return { screenSharing: true, recovery: 'none' }
  return { screenSharing: false, recovery: interrupted ? 'shareAgain' : 'none' }
}
