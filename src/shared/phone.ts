import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/min'

/**
 * Normalise an address-book phone number to E.164 so it matches how the owner registered (they
 * verified it by OTP, so it is a valid number). Uses libphonenumber (maintained metadata for every
 * country's lengths, trunk prefixes and international "00"/"011" prefixes). A number without a
 * country code is read as belonging to the signed-in user's own country — never hard-coded to one
 * country. Only when libphonenumber can't make a valid number do we fall back to the older length
 * heuristic (kept so previously matched contacts still hash the same). Returns null for garbage.
 */
export function toE164(raw: string | null | undefined, defaultCc: string = defaultCountryCode()): string | null {
  if (!raw) return null
  const cleaned = raw.replace(/[^\d+]/g, '')
  if (!cleaned) return null
  if (cleaned.startsWith('+') && !/^\+\d{7,15}$/.test(cleaned)) return null
  const viaLib = libE164(raw, defaultCc)
  if (viaLib) return viaLib
  return heuristicE164(cleaned, defaultCc)
}

function libE164(raw: string, defaultCc: string): string | null {
  try {
    const iso = isoForDial(defaultCc)
    // "00 44 …" / "011 44 …": an international prefix; libphonenumber handles it for the user's country.
    const p = parsePhoneNumberFromString(raw, iso)
    if (p && p.isValid()) return p.number
    const digits = raw.replace(/\D/g, '')
    if (!raw.trim().startsWith('+') && digits.startsWith('00')) {
      const q = parsePhoneNumberFromString('+' + digits.slice(2))
      if (q && q.isValid()) return q.number
    }
  } catch { /* fall through */ }
  return null
}

function heuristicE164(s: string, defaultCc: string): string | null {
  if (s.startsWith('+')) return /^\+\d{7,15}$/.test(s) ? s : null
  s = s.replace(/^0+/, '') // drop trunk/leading zeros
  if (s.length === 10) return `+${defaultCc}${s}`
  if (s.length >= 11 && s.length <= 15) return `+${s}` // already carries a country code
  if (s.length >= 7 && s.length <= 9) return `+${defaultCc}${s}` // short national numbers
  return null
}

function isoForDial(dial: string): CountryCode | undefined {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { COUNTRIES } = require('./countries') as typeof import('./countries')
  if (dial === '1') return 'US'
  return COUNTRIES.find((c) => c.dial === dial)?.iso as CountryCode | undefined
}

/** True when two numbers are the same subscriber (exact E.164 equality — never a suffix match). */
export function samePhone(a: string | null | undefined, b: string | null | undefined, defaultCc?: string): boolean {
  const x = toE164(a, defaultCc), y = toE164(b, defaultCc)
  return !!x && x === y
}

let ownCc: string | null = null
/** Call once the user's own E.164 number is known (sign-in) so address-book numbers default to their country. */
export function setOwnPhone(e164: string | null | undefined) {
  if (!e164) return
  const digits = e164.replace(/\D/g, '')
  // Longest dial-code prefix among known countries
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { countryOfE164 } = require('./countries') as typeof import('./countries')
  ownCc = countryOfE164('+' + digits)?.dial ?? ownCc
}
export function defaultCountryCode(): string {
  if (ownCc) return ownCc
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { detectCountry } = require('./countries') as typeof import('./countries')
  return detectCountry().dial
}

/** 30 Dec (owner: phone number on Profile, like WhatsApp): "+919392373284" → "+91 93923 73284"; others left as they are. */
export function displayPhone(e164: string | null | undefined): string {
  const s = (e164 ?? '').trim()
  const m = /^\+91(\d{5})(\d{5})$/.exec(s)
  return m ? `+91 ${m[1]} ${m[2]}` : s
}
