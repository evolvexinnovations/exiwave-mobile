import type { StatusAudience } from '../status/audience'

/**
 * 22 Dec (owner, decision 1 = B): full settings pages for the Status, Groups and Circle tabs (Home ⋮ menu).
 * Pure helpers for the lines under each row.
 */
export type AudienceSummary = { key: 'contacts' | 'except' | 'only'; count: number }

export function statusAudienceSummary(mode: StatusAudience, except: readonly string[], only: readonly string[]): AudienceSummary {
  if (mode === 'CONTACTS_EXCEPT') return { key: 'except', count: except.length }
  if (mode === 'SELECTED') return { key: 'only', count: only.length }
  return { key: 'contacts', count: 0 }
}

/** The settings page each tab's ⋮ → "… settings" opens. */
export const TAB_SETTINGS_ROUTE = { status: '/settings/status', groups: '/settings/groups', circles: '/settings/circles' } as const
