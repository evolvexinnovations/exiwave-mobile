// Pure sector catalog + badge display rules (no React Native) so they are unit-tested.
import type { BadgeView, Sector } from '../../modules/types'

export const SECTORS: Sector[] = ['GOVERNMENT', 'JOBS', 'EDUCATION', 'BUSINESS']

/** Exact brand colors from the spec. White checkmark on each passes 3:1 for a graphical object. */
export const SECTOR_COLOR: Record<Sector, string> = {
  GOVERNMENT: '#1877F2',
  JOBS: '#16A34A',
  EDUCATION: '#7C3AED',
  BUSINESS: '#EA580C'
}

/** Ionicons names — the app's existing icon library. */
export const SECTOR_ICON: Record<Sector, 'business' | 'briefcase' | 'school' | 'storefront'> = {
  GOVERNMENT: 'business',
  JOBS: 'briefcase',
  EDUCATION: 'school',
  BUSINESS: 'storefront'
}

export const BADGE_SIZE = { compact: 16, standard: 18, large: 24 } as const
export type BadgeSize = keyof typeof BADGE_SIZE

/**
 * What to draw. The checkmark appears ONLY when the server says the verification is active right now
 * (not pending, rejected, suspended, revoked, expired or under review) — never from a cached guess.
 */
export function badgeDisplay(badge: BadgeView | null | undefined): { check: boolean; sector: Sector | null; statusKey: string } {
  if (!badge) return { check: false, sector: null, statusKey: 'UNVERIFIED' }
  const check = badge.active === true && badge.status === 'VERIFIED' && !badge.reviewNeeded
  // The color of the check is the sector it was verified for (the server sends that sector while active).
  return { check, sector: badge.sector ?? null, statusKey: badge.reviewNeeded && badge.status === 'VERIFIED' ? 'review' : badge.status }
}

/** Screen-reader text: never just a color. */
export function badgeA11y(sectorName: string | null, label: string | null, statusText: string): string {
  if (!sectorName) return statusText
  return label ? `${sectorName} — ${label}` : `${sectorName} — ${statusText}`
}
