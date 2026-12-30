/**
 * Rows for ExiWave's own contact picker (Attachment → Contact, row 71, 23 Nov). Pure — tested in
 * test/r1123-contacts.test.ts. Every phone contact with a number is listed; people on ExiWave first
 * (marked), everyone else below. Numbers are normalised to E.164 and de-duplicated per contact.
 */
export type PickerSource = { id: string; name: string; numbers: string[]; emails?: string[]; org?: string }
export type PickerRow = { id: string; name: string; phones: string[]; emails: string[]; onExi: boolean; userId: string | null; org?: string }

export function buildPickerRows(
  list: PickerSource[],
  normalise: (raw: string) => string | null,
  exiUserOf: (e164: string) => string | null
): { on: PickerRow[]; others: PickerRow[] } {
  const on: PickerRow[] = []
  const others: PickerRow[] = []
  // The same person saved twice (SIM + Google account) showed twice (phone, 1 Dec): same name and the same numbers
  // are one row. Different names for one number stay separate, like WhatsApp.
  const seen = new Set<string>()
  for (const c of list) {
    const phones: string[] = []
    for (const raw of c.numbers) {
      const e = normalise(raw) ?? raw.replace(/[^\d+]/g, '')
      if (e && !phones.includes(e)) phones.push(e)
    }
    if (!phones.length) continue
    const name = (c.name || '').trim() || phones[0]
    const key = `${name.toLowerCase()}|${[...phones].sort().join(',')}`
    if (seen.has(key)) continue
    seen.add(key)
    let userId: string | null = null
    for (const p of phones) { userId = exiUserOf(p); if (userId) break }
    const row: PickerRow = { id: c.id, name, phones, emails: (c.emails ?? []).map((e) => e.trim()).filter(Boolean), onExi: !!userId, userId, ...(c.org?.trim() ? { org: c.org.trim() } : {}) }
    ;(userId ? on : others).push(row)
  }
  const byName = (a: PickerRow, b: PickerRow) => a.name.localeCompare(b.name)
  return { on: on.sort(byName), others: others.sort(byName) }
}

/** The card sent in the chat: the ExiWave number first when the person has several. */
export function toContactCard(r: PickerRow, exiPhone?: string | null): { name: string; phones: string[]; emails?: string[]; org?: string } {
  const phones = exiPhone && r.phones.includes(exiPhone) ? [exiPhone, ...r.phones.filter((p) => p !== exiPhone)] : r.phones
  return { name: r.name, phones, ...(r.emails.length ? { emails: r.emails } : {}), ...(r.org ? { org: r.org } : {}) }
}
