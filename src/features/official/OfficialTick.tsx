import { VerifiedBadge } from '../verified/VerifiedBadge'

/** Superseded 11 Dec by the server-driven VerifiedMark/VerifiedBadge (features/verified); kept as an alias. */
export function OfficialTick({ size = 15 }: { size?: number }) {
  return <VerifiedBadge size={size} />
}
