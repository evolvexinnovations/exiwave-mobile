/**
 * Pure (TC-97): what a failed "leave group" request means. NOT_FOUND = we are no longer a member (an
 * earlier leave got through) → treat as left. Everything else is a real failure: stay in the group.
 */
export function leaveOutcome(kind: string | null | undefined): 'alreadyLeft' | 'failed' {
  return kind === 'NOT_FOUND' ? 'alreadyLeft' : 'failed'
}
