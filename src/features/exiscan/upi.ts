/**
 * ExiScan — UPI payment QR parsing and validation (pure; no React Native, unit-tested in test/exiscan.test.ts).
 *
 * ExiWave only READS a UPI QR and hands the ORIGINAL text to a UPI app the person picks. It never builds a
 * payment URI, never changes a parameter, never stores or sends what it read. Everything here works on the
 * scanned string in memory.
 *
 * Accepted: `upi://pay?pa=…&pn=…&am=…&cu=INR&…` (scheme and "pay" in any letter case, as printed on QRs).
 * Rejected (the person is told the QR can't be used):
 *  - another UPI action (mandate / autopay / collect) — not a plain payment,
 *  - no payee address, or one that isn't a UPI ID (name@handle),
 *  - an amount that isn't a positive number with at most 2 decimals,
 *  - a currency other than INR,
 *  - the same parameter twice (one app could read the first, another the second — a known spoofing trick),
 *  - broken %-encoding, invisible direction/control characters (they can disguise a payee name), a #fragment,
 *    odd parameter names, or a very long text.
 */

export const UPI_MAX_LENGTH = 2048
/** Above this the confirmation screen asks the person to check the amount carefully (not a rejection). */
export const UPI_LARGE_AMOUNT = 100000

export type UpiError =
  | 'notUpi' // not a upi:// text at all
  | 'unsupportedAction' // upi://mandate, upi://collect …
  | 'malformed' // broken structure / encoding / duplicate or odd parameters
  | 'unsafeChars' // control or invisible direction characters
  | 'missingPayee'
  | 'invalidPayee'
  | 'invalidAmount'
  | 'invalidCurrency'
  | 'tooLong'

export type UpiPayment = {
  /** The exact text that was scanned (outer whitespace only removed). This — and nothing else — is handed to the UPI app. */
  original: string
  /** Every parameter as it appeared, decoded, in order (for display only; never re-encoded into a new URI). */
  params: { key: string; value: string }[]
  payeeAddress: string
  payeeName: string | null
  /** As written in the QR ("250", "250.50"); null = the person enters it in the UPI app. */
  amount: string | null
  /** 'INR' — given in the QR, or the UPI default when absent (currencyGiven = false). */
  currency: 'INR'
  currencyGiven: boolean
  note: string | null
  merchantCode: string | null
  transactionRef: string | null
  mode: string | null
  orgId: string | null
  /** A merchant QR (merchant category code other than 0000, or a signed QR); otherwise a personal UPI ID. */
  isMerchant: boolean
  largeAmount: boolean
}

export type UpiParse = { ok: true; payment: UpiPayment } | { ok: false; error: UpiError }

/** C0/C1 controls (tab/newline included) and the Unicode direction / invisible formatting characters used for spoofing. */
 
const UNSAFE_CHARS = /[\u0000-\u001F\u007F-\u009F​-‏‪-‮⁠-⁩﻿]/
/** NPCI virtual payment address: 2–256 of letters, digits, . - _ ; '@'; a handle starting with a letter. */
const VPA = /^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9.-]{1,63}$/
const AMOUNT = /^\d{1,9}(\.\d{1,2})?$/
const PARAM_NAME = /^[A-Za-z][A-Za-z0-9_]{0,31}$/

export function isUpiText(raw: string): boolean {
  return /^upi:/i.test(raw.trim())
}

/** Decode one %-encoded value; '+' is shown as a space (how many UPI QRs encode spaces). null = broken encoding. */
function decodeValue(v: string): string | null {
  try {
    return decodeURIComponent(v.replace(/\+/g, ' '))
  } catch {
    return null
  }
}

export function parseUpi(raw: string): UpiParse {
  const original = raw.trim()
  if (!isUpiText(original)) return { ok: false, error: 'notUpi' }
  if (original.length > UPI_MAX_LENGTH) return { ok: false, error: 'tooLong' }
  if (UNSAFE_CHARS.test(original)) return { ok: false, error: 'unsafeChars' }
  if (original.includes('#')) return { ok: false, error: 'malformed' }

  const m = /^upi:\/\/([A-Za-z]+)\/?(\?(.*))?$/i.exec(original)
  if (!m) return { ok: false, error: 'malformed' }
  if (m[1].toLowerCase() !== 'pay') return { ok: false, error: 'unsupportedAction' }
  const query = m[3] ?? ''

  const params: { key: string; value: string }[] = []
  const seen = new Set<string>()
  for (const part of query.split('&')) {
    if (part === '') continue
    const eq = part.indexOf('=')
    const rawKey = eq < 0 ? part : part.slice(0, eq)
    if (!PARAM_NAME.test(rawKey)) return { ok: false, error: 'malformed' }
    const lower = rawKey.toLowerCase()
    if (seen.has(lower)) return { ok: false, error: 'malformed' }
    seen.add(lower)
    const value = decodeValue(eq < 0 ? '' : part.slice(eq + 1))
    if (value === null) return { ok: false, error: 'malformed' }
    // A value that only becomes dangerous after decoding (%E2%80%AE = right-to-left override, %0A = new line).
    if (UNSAFE_CHARS.test(value)) return { ok: false, error: 'unsafeChars' }
    params.push({ key: rawKey, value })
  }

  const get = (k: string): string | null => {
    const p = params.find((x) => x.key.toLowerCase() === k)
    if (!p) return null
    const v = p.value.trim()
    return v === '' ? null : v
  }

  const pa = get('pa')
  if (!pa) return { ok: false, error: 'missingPayee' }
  if (!VPA.test(pa)) return { ok: false, error: 'invalidPayee' }

  const am = get('am')
  if (am !== null) {
    if (!AMOUNT.test(am) || !(Number(am) > 0)) return { ok: false, error: 'invalidAmount' }
  }

  const cu = get('cu')
  if (cu !== null && cu !== 'INR') return { ok: false, error: 'invalidCurrency' }

  const mc = get('mc')
  const isMerchant = (mc !== null && mc !== '0000') || get('sign') !== null

  return {
    ok: true,
    payment: {
      original,
      params,
      payeeAddress: pa,
      payeeName: get('pn'),
      amount: am,
      currency: 'INR',
      currencyGiven: cu !== null,
      note: get('tn'),
      merchantCode: mc,
      transactionRef: get('tr'),
      mode: get('mode'),
      orgId: get('orgid'),
      isMerchant,
      largeAmount: am !== null && Number(am) > UPI_LARGE_AMOUNT
    }
  }
}

/** "250" → "₹250.00", "1234567.5" → "₹12,34,567.50" (Indian grouping). Display only. */
export function formatInr(amount: string): string {
  const [whole, frac = ''] = amount.split('.')
  const w = whole.replace(/^0+(?=\d)/, '')
  const last3 = w.slice(-3)
  const rest = w.slice(0, -3)
  const grouped = rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 : last3
  return `₹${grouped}.${(frac + '00').slice(0, 2)}`
}

/**
 * iOS has no system UPI chooser: each app has its own URL scheme. The ORIGINAL query string is passed on
 * untouched; only the "upi://pay" prefix is swapped for the app's documented prefix (this is how iOS UPI
 * hand-off works — there is no other way to address one app). null = not a upi://pay text.
 */
export function iosHandoffUrl(original: string, prefix: string): string | null {
  const m = /^upi:\/\/pay\/?(\?.*)?$/i.exec(original)
  if (!m) return null
  return prefix + (m[1] ?? '')
}

/**
 * iOS: UPI apps that publish a URL scheme for a scanned-QR hand-off (as documented by Indian payment gateways).
 * Only the ones the phone reports as installed (canOpenURL, listed in LSApplicationQueriesSchemes) are offered.
 * Not every iOS UPI app supports this; ExiWave does not claim universal support on iOS.
 */
export const IOS_UPI_APPS: { id: string; label: string; probe: string; prefix: string }[] = [
  { id: 'gpay', label: 'Google Pay', probe: 'tez://', prefix: 'tez://upi/pay' },
  { id: 'phonepe', label: 'PhonePe', probe: 'phonepe://', prefix: 'phonepe://pay' },
  { id: 'paytm', label: 'Paytm', probe: 'paytmmp://', prefix: 'paytmmp://pay' },
  { id: 'cred', label: 'CRED', probe: 'credpay://', prefix: 'credpay://upi/pay' }
]
