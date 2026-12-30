// Pure contact search (no React Native) so it is unit-tested.

/** Case- and accent-insensitive name match, or digit match on the number ignoring spaces, dashes and leading 0 / +cc. */
export function matchesQuery(query: string, name: string | null | undefined, phone: string | null | undefined): boolean {
  const q = query.trim()
  if (!q) return true
  const norm = (v: string) => v.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  if (name && norm(name).includes(norm(q))) return true
  const qd = q.replace(/\D/g, '').replace(/^0+/, '')
  if (qd.length >= 3 && phone) {
    const pd = phone.replace(/\D/g, '')
    if (pd.includes(qd)) return true
  }
  return false
}
