import { VerifiedBadge } from '../verified/VerifiedBadge'

/** 29 Dec (owner): every verified business shows the one blue tick - no category colours, no green. */
export function tickColor(_category: string | null | undefined, fallback: string): string {
  return fallback
}

/** The verified tick of a business: always the blue verified seal. */
export function CategoryTick({ size = 15 }: { category?: string | null; size?: number; fallback?: string; label?: string }) {
  return <VerifiedBadge size={size} />
}
