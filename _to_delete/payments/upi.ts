// Pure UPI helpers (no React Native) so the exact payment link can be unit-tested and inspected.

export const UPI_ID = /^[a-z0-9._-]{2,256}@[a-z][a-z0-9.-]{1,64}$/i

/** UPI ID from what the user typed: a VPA as-is, or a 10-digit Indian mobile as <number>@upi. */
export function toPayee(input: string): string | null {
  const v = input.trim()
  if (UPI_ID.test(v)) return v
  const digits = v.replace(/\D/g, '')
  if (digits.length === 10) return `${digits}@upi`
  if (digits.length === 12 && digits.startsWith('91')) return `${digits.slice(2)}@upi`
  return null
}

export function validAmount(am: string): boolean {
  return am === '' || /^\d+(\.\d{1,2})?$/.test(am)
}

/**
 * Person-to-person UPI intent per NPCI's linking spec, limited to the fields every app accepts
 * (pa, pn, cu, am, tn). Merchant-only fields (tr, mc, url) are deliberately absent. Values are
 * percent-encoded (spaces as %20, never '+' or a raw space).
 */
export function buildUpiUri(p: { pa: string; pn?: string; am?: string; tn?: string }, prefix = 'upi://pay?'): string {
  // '@' stays literal in every field (NPCI examples: pa=name@bank); some UPI apps don't decode %40.
  const enc = (v: string) => encodeURIComponent(v).replace(/%40/g, '@')
  const parts = [`pa=${enc(p.pa)}`, `pn=${enc((p.pn?.trim() || p.pa.split('@')[0]).slice(0, 50))}`, 'cu=INR']
  if (p.am) parts.push(`am=${p.am}`)
  if (p.tn?.trim()) parts.push(`tn=${enc(p.tn.trim().slice(0, 40))}`)
  return `${prefix}${parts.join('&')}`
}
