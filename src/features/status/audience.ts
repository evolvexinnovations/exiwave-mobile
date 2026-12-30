export type StatusAudience = 'CONTACTS' | 'CONTACTS_EXCEPT' | 'SELECTED'

/** The audience sent with a new status. "Except" with nobody picked = all contacts; "only" with nobody picked is refused before posting. */
export function audienceFor(s: { mode: StatusAudience; except: string[]; only: string[] }): { audience: StatusAudience; audienceUserIds?: string[] } {
  if (s.mode === 'CONTACTS_EXCEPT') return s.except.length ? { audience: 'CONTACTS_EXCEPT', audienceUserIds: s.except } : { audience: 'CONTACTS' }
  if (s.mode === 'SELECTED') return { audience: 'SELECTED', audienceUserIds: s.only }
  return { audience: 'CONTACTS' }
}

/** Throws NO_AUDIENCE when the status would be visible to nobody. */
export function assertAudience(who: { audience: StatusAudience; audienceUserIds?: string[] }): void {
  if (who.audience === 'SELECTED' && !(who.audienceUserIds?.length)) throw new Error('NO_AUDIENCE')
}
