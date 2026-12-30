/** 30 Dec (owner: "implement search option in calls"): match a call by the person's (or group's) name, or by number digits. */
export function matchesCallSearch(term: string, name: string | null | undefined, phone?: string | null): boolean {
  const t = term.trim().toLowerCase()
  if (!t) return true
  if ((name ?? '').toLowerCase().includes(t)) return true
  const digits = t.replace(/\D/g, '')
  return digits.length >= 3 && !!phone && phone.replace(/\D/g, '').includes(digits)
}
