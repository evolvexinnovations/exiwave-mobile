/**
 * EXI-SIP on the phone (4 Dec). Everything here runs on the device, because ExiWave is end-to-end encrypted:
 *  - forwarded-message fingerprints: a keyed hash of the text, never the text;
 *  - links: hashed and compared with 8-character prefixes; only a matching hash is ever sent;
 *  - sensitive information (card numbers, Aadhaar, OTPs, passwords) is spotted before sending, to warn;
 *  - common scam wording in messages from people who aren't contacts, to warn.
 * Pure functions only: tested in test/sip-1204.test.ts.
 */
import { b64urlDecode, b64urlEncode, hmacSha256, sha256, toHex, utf8 } from './sha256'

/** What every phone hashes for a forwarded message: same words → same fingerprint, whatever the spacing or case. */
export function normaliseForFingerprint(text: string): string {
  return text.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim()
}

/** base64url(HMAC-SHA256(monthKey, normalisedText)). Null for text too short to be worth counting. */
export function fingerprintOf(keyB64url: string, text: string | undefined | null): string | null {
  if (!keyB64url || !text) return null
  const n = normaliseForFingerprint(text)
  if (n.length < 8) return null
  return b64urlEncode(hmacSha256(b64urlDecode(keyB64url), utf8(n)))
}

// ── links ─────────────────────────────────────────────────────────────────────────────────────────────────
const LINK = /\b((?:https?:\/\/|www\.)[^\s<>"'()]+)/gi

export function extractLinks(text: string | undefined | null, max = 10): string[] {
  if (!text) return []
  const out: string[] = []
  for (const m of text.matchAll(LINK)) {
    const l = m[1].replace(/[.,;:!?]+$/, '')
    if (!out.includes(l)) out.push(l)
    if (out.length >= max) break
  }
  return out
}

type Parsed = { host: string; path: string }

function parse(raw: string): Parsed | null {
  let t = raw.trim()
  if (!/^https?:\/\//i.test(t)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(t) && !/^[^:/]+:\d+/.test(t)) return null   // javascript:, ftp:, …
    t = 'https://' + t
  }
  const m = /^https?:\/\/([^/?#]*)([^?#]*)/i.exec(t)
  if (!m) return null
  let authority = m[1]
  const at = authority.lastIndexOf('@')
  if (at >= 0) authority = authority.slice(at + 1)
  let host = authority.replace(/:\d+$/, '').toLowerCase().replace(/\.$/, '')
  if (host.startsWith('www.')) host = host.slice(4)
  if (!host || !host.includes('.') || /[^a-z0-9.-]/.test(host)) return null   // IDN hosts: not checked (the server stores punycode)
  let path = m[2] ?? ''
  while (path.endsWith('/')) path = path.slice(0, -1)
  return { host, path }
}

/** Same rule as the server: lower-case host without "www.", no port, no query or fragment, no trailing "/". */
export function normaliseHost(raw: string): string | null { return parse(raw)?.host ?? null }
export function normaliseUrl(raw: string): string | null { const p = parse(raw); return p ? p.host + p.path : null }

export type LinkHashes = { link: string; host: string; hostHash: string; urlHash: string }

export function linkHashes(link: string): LinkHashes | null {
  const host = normaliseHost(link), url = normaliseUrl(link)
  if (!host || !url) return null
  return { link, host, hostHash: toHex(sha256(utf8(host))), urlHash: toHex(sha256(utf8(url))) }
}

/** Hashes whose 8-character prefix is on the server's list (only these are sent to the server). */
export function matchingHashes(links: LinkHashes[], prefixes: ReadonlySet<string>): string[] {
  const out: string[] = []
  for (const l of links) for (const h of [l.hostHash, l.urlHash]) if (prefixes.has(h.slice(0, 8)) && !out.includes(h)) out.push(h)
  return out.slice(0, 20)
}

// ── sensitive information before sending ────────────────────────────────────────────────────────────────
export type Sensitive = 'CARD' | 'AADHAAR' | 'OTP' | 'PASSWORD'

function luhn(d: string): boolean {
  let sum = 0
  for (let i = 0; i < d.length; i++) {
    let n = d.charCodeAt(d.length - 1 - i) - 48
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9 }
    sum += n
  }
  return sum % 10 === 0
}

const VD = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]]
const VP = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]]

/** Aadhaar numbers carry a Verhoeff check digit and never start with 0 or 1. */
export function verhoeff(d: string): boolean {
  let c = 0
  const r = d.split('').reverse().map(Number)
  for (let i = 0; i < r.length; i++) c = VD[c][VP[i % 8][r[i]]]
  return c === 0
}

export function findSensitive(text: string | undefined | null): Sensitive[] {
  if (!text) return []
  const out = new Set<Sensitive>()
  for (const m of text.matchAll(/(?<![\d])(?:\d[ -]?){12,19}(?![\d])/g)) {
    const d = m[0].replace(/[ -]/g, '')
    if (d.length >= 13 && d.length <= 19 && /^[3-6]/.test(d) && luhn(d)) out.add('CARD')
    if (d.length === 12 && /^[2-9]/.test(d) && verhoeff(d)) out.add('AADHAAR')
  }
  if (/\b(otp|one[\s-]?time\s+(password|code)|verification\s+code|upi\s+pin|cvv|atm\s+pin|m-?pin)\b[^\d\n]{0,30}\b\d{3,8}\b/i.test(text)) out.add('OTP')
  if (/\b(password|passcode|pwd)\b\s*(is|:|=)\s*\S{4,}/i.test(text)) out.add('PASSWORD')
  return [...out]
}

/** Which warning to show before sending (null = send straight away). */
export function sensitiveWarning(text: string | undefined | null, enabled: boolean): Sensitive[] | null {
  if (!enabled || !text) return null
  const found = findSensitive(text)
  return found.length ? found : null
}

/** App/program files, refused when the "Attachment scanning → block app files" policy is on. */
export function isExecutableFile(name: string | undefined | null): boolean {
  return !!name && /\.(apk|xapk|apks|aab|exe|msi|bat|cmd|scr|com|ps1|vbs|jar|dmg|pkg|sh)$/i.test(name.trim())
}

/** What to do when a listed link is tapped. */
export function linkTapAction(verdicts: { verdict: string }[], blockMalicious: boolean): 'open' | 'confirm' | 'block' {
  if (verdicts.some((v) => v.verdict === 'MALICIOUS')) return blockMalicious ? 'block' : 'confirm'
  if (verdicts.some((v) => v.verdict === 'SUSPICIOUS')) return 'confirm'
  return 'open'
}

// ── common scam wording (only for messages from people who aren't contacts) ─────────────────────────────
const SCAM: { code: string; re: RegExp }[] = [
  { code: 'ASKS_OTP', re: /\b(share|send|tell|forward)\b.{0,25}\b(otp|code|upi pin|pin|cvv)\b/i },
  { code: 'KYC_THREAT', re: /\b(kyc|pan|aadhaar)\b.{0,40}\b(update|expire|expired|block|blocked|suspend|deactivat)/i },
  { code: 'ACCOUNT_BLOCK', re: /\b(account|card|sim|connection)\b.{0,30}\b(will be|has been|is)\s+(blocked|suspended|disconnected|deactivated)\b/i },
  { code: 'PRIZE', re: /\b(you have won|you've won|lottery|lucky draw|claim (your )?(prize|reward)|kbc)\b/i },
  { code: 'BILL_THREAT', re: /\b(electricity|power)\b.{0,40}\b(disconnect|cut)/i },
  { code: 'JOB_SCAM', re: /\b(part[\s-]?time|work from home)\b.{0,60}\b(earn|daily|per day|salary)\b/i },
  { code: 'INVESTMENT', re: /\b(double your money|guaranteed returns?|100% profit|crypto (profit|signal))\b/i },
  { code: 'PARCEL', re: /\b(customs|courier|parcel)\b.{0,40}\b(fee|held|seized|drugs)\b/i },
]

export function scamSignals(text: string | undefined | null): string[] {
  if (!text) return []
  return SCAM.filter((s) => s.re.test(text)).map((s) => s.code)
}

export type Risk = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'
export const riskAtLeast = (r: string | undefined | null, min: Risk) => {
  const order = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']
  return order.indexOf(String(r ?? 'LOW')) >= order.indexOf(min)
}

/** Copy a Trust ID's check character the same way the server does (typos are caught before a lookup). */
const CROCK = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export function trustIdLooksValid(id: string): boolean {
  const m = /^EXI-([A-Z]{3})-([0-9A-Z]{4})-([0-9A-Z]{4})([0-9A-Z])$/.exec(id.trim().toUpperCase())
  if (!m) return false
  return [...m[2], ...m[3], m[4]].every((c) => CROCK.includes(c))
}
