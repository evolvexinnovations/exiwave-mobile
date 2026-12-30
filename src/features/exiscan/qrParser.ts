/**
 * ExiScan — what kind of QR is this? (pure; no React Native, unit-tested in test/exiscan.test.ts)
 *
 * The scanner hands the decoded text here and shows a result card for the kind returned. Nothing is opened,
 * dialled, saved or joined from here: every action needs a tap on the result screen, and links show their
 * real domain first. To support a new kind of QR, add a detector to DETECTORS (first match wins).
 *
 * The text is only held in memory (see scanSession.ts); never log it or put it in an error.
 */
import { parseUpi, isUpiText, type UpiError, type UpiPayment } from './upi'

export const QR_MAX_LENGTH = 4096
/** Longest text shown on the result screen. */
export const QR_SHOW_MAX = 2000

export type LinkInfo = {
  /** The text as scanned — what gets opened if the person confirms. */
  url: string
  /** Lower-case host the browser will actually go to (after any "user@" part). */
  host: string
  https: boolean
  /** Reasons to look twice before opening. */
  warnings: ('http' | 'userinfo' | 'ipAddress' | 'punycode' | 'nonAscii')[]
}

export type ContactCard = { name: string; phones: string[]; emails: string[]; org: string | null; note: string | null }

export type WifiInfo = { ssid: string; password: string | null; security: 'WPA' | 'WEP' | 'SAE' | 'open'; hidden: boolean }

export type QrResult =
  | { kind: 'upi'; payment: UpiPayment }
  | { kind: 'upiInvalid'; error: UpiError }
  | { kind: 'url'; link: LinkInfo }
  | { kind: 'whatsapp'; link: LinkInfo; phone: string | null; groupInvite: boolean }
  | { kind: 'contact'; contact: ContactCard }
  | { kind: 'wifi'; wifi: WifiInfo }
  | { kind: 'email'; to: string; subject: string | null; body: string | null; url: string }
  | { kind: 'tel'; number: string }
  | { kind: 'sms'; number: string; body: string | null }
  | { kind: 'exiwaveLink' }
  | { kind: 'text'; text: string; truncated: boolean }
  | { kind: 'blocked'; reason: 'script' | 'ussd' | 'appIntent' | 'localFile' }
  | { kind: 'unsupported'; scheme: string; text: string }
  | { kind: 'invalid' }

/** Schemes that can run code, open local files or start arbitrary apps — never offered. */
const BLOCKED_SCHEMES: Record<string, 'script' | 'appIntent' | 'localFile'> = {
  javascript: 'script', vbscript: 'script', data: 'script', blob: 'script',
  intent: 'appIntent', 'android-app': 'appIntent', market: 'appIntent',
  file: 'localFile', content: 'localFile', about: 'localFile', chrome: 'localFile', 'chrome-extension': 'localFile'
}

const WHATSAPP_HOSTS = new Set(['wa.me', 'api.whatsapp.com', 'chat.whatsapp.com', 'whatsapp.com', 'www.whatsapp.com'])

function safeDecode(v: string): string {
  try { return decodeURIComponent(v.replace(/\+/g, ' ')) } catch { return v }
}
/** For phone numbers: '+' is the country prefix, not a space. */
function decodeNumber(v: string): string {
  try { return decodeURIComponent(v) } catch { return v }
}

/** http(s) link → host and warnings, or null if it isn't a usable web address. */
export function parseLink(text: string): LinkInfo | null {
  const m = /^(https?):\/\/([^/?#\s]*)([^\s]*)$/i.exec(text)
  if (!m) return null
  let authority = m[2]
  const warnings: LinkInfo['warnings'] = []
  const https = m[1].toLowerCase() === 'https'
  if (!https) warnings.push('http')
  const at = authority.lastIndexOf('@')
  if (at >= 0) { warnings.push('userinfo'); authority = authority.slice(at + 1) }
  let host = authority
  if (host.startsWith('[')) {
    const end = host.indexOf(']')
    if (end < 0) return null
    host = host.slice(0, end + 1)
    warnings.push('ipAddress')
  } else {
    host = host.replace(/:\d{1,5}$/, '')
    if (host.includes(':')) return null
  }
  host = host.toLowerCase().replace(/\.$/, '')
  if (!host || host.length > 253) return null
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) warnings.push('ipAddress')
  else if (!host.startsWith('[')) {
     
    if (/[^\x00-\x7F]/.test(host)) warnings.push('nonAscii')
    else if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(host)) return null
    if (host.split('.').some((l) => l.startsWith('xn--'))) warnings.push('punycode')
  }
  return { url: text, host, https, warnings }
}

function unescapeMe(v: string): string {
  return v.replace(/\\([\\;,:"])/g, '$1')
}

/** Split "K:v;K2:v2;;" (Wi-Fi / MECARD) honouring backslash escapes. */
function splitFields(body: string): { key: string; value: string }[] {
  const out: { key: string; value: string }[] = []
  let cur = ''
  for (let i = 0; i < body.length; i++) {
    const c = body[i]
    if (c === '\\' && i + 1 < body.length) { cur += c + body[i + 1]; i++; continue }
    if (c === ';') { if (cur) out.push(field(cur)); cur = ''; continue }
    cur += c
  }
  if (cur) out.push(field(cur))
  return out.filter((f) => f.key)
  function field(s: string) {
    const i = s.indexOf(':')
    return i < 0 ? { key: '', value: '' } : { key: s.slice(0, i).trim().toUpperCase(), value: unescapeMe(s.slice(i + 1)) }
  }
}

export function parseWifi(text: string): WifiInfo | null {
  if (!/^WIFI:/i.test(text)) return null
  const f = splitFields(text.slice(5))
  const get = (k: string) => f.find((x) => x.key === k)?.value ?? null
  const ssid = get('S')
  if (!ssid) return null
  const t = (get('T') ?? '').toUpperCase()
  const security: WifiInfo['security'] = t === 'WEP' ? 'WEP' : t === 'SAE' || t === 'WPA3' ? 'SAE' : t === '' || t === 'NOPASS' ? (get('P') ? 'WPA' : 'open') : 'WPA'
  const password = security === 'open' ? null : get('P')
  return { ssid, password, security, hidden: (get('H') ?? '').toLowerCase() === 'true' }
}

const cleanPhone = (v: string) => v.replace(/[^\d+]/g, '')

/** vCard 2.1 / 3.0 / 4.0 and MECARD → the fields ExiWave can save. */
export function parseContact(text: string): ContactCard | null {
  if (/^MECARD:/i.test(text)) {
    const f = splitFields(text.slice(7))
    const all = (k: string) => f.filter((x) => x.key === k).map((x) => x.value.trim()).filter(Boolean)
    const n = all('N')[0] ?? ''
    // MECARD N is "Last,First".
    const name = n.includes(',') ? n.split(',').map((s) => s.trim()).reverse().join(' ').trim() : n
    const phones = all('TEL').map(cleanPhone).filter((p) => p.replace(/\D/g, '').length >= 3)
    const emails = all('EMAIL')
    if (!name && !phones.length && !emails.length) return null
    return { name, phones: phones.slice(0, 10), emails: emails.slice(0, 10), org: all('ORG')[0] ?? null, note: all('NOTE')[0] ?? null }
  }
  if (!/^BEGIN:VCARD/i.test(text)) return null
  // Unfold continuation lines (a line starting with a space or tab continues the previous one).
  const lines = text.replace(/\r\n|\r/g, '\n').replace(/\n[ \t]/g, '').split('\n')
  let fn = ''
  let n = ''
  const phones: string[] = []
  const emails: string[] = []
  let org: string | null = null
  let note: string | null = null
  for (const line of lines) {
    const i = line.indexOf(':')
    if (i < 0) continue
    const head = line.slice(0, i).toUpperCase()
    const prop = head.split(';')[0].replace(/^ITEM\d+\./, '')
    const value = unescapeMe(line.slice(i + 1)).trim()
    if (!value) continue
    if (prop === 'FN') fn = value
    else if (prop === 'N') n = value.split(';').slice(0, 2).reverse().map((s) => s.trim()).filter(Boolean).join(' ')
    else if (prop === 'TEL') { const p = cleanPhone(value.replace(/^tel:/i, '')); if (p.replace(/\D/g, '').length >= 3) phones.push(p) }
    else if (prop === 'EMAIL') emails.push(value)
    else if (prop === 'ORG') org = value.split(';').filter(Boolean).join(', ')
    else if (prop === 'NOTE') note = value
  }
  const name = fn || n
  if (!name && !phones.length && !emails.length) return null
  return { name, phones: [...new Set(phones)].slice(0, 10), emails: [...new Set(emails)].slice(0, 10), org, note }
}

const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/

function parseMailto(text: string): QrResult | null {
  if (/^mailto:/i.test(text)) {
    const rest = text.slice(7)
    const q = rest.indexOf('?')
    const to = safeDecode(q < 0 ? rest : rest.slice(0, q)).split(',')[0].trim()
    if (!EMAIL.test(to)) return { kind: 'invalid' }
    const params = q < 0 ? [] : rest.slice(q + 1).split('&').map((p) => { const i = p.indexOf('='); return [p.slice(0, i < 0 ? p.length : i).toLowerCase(), i < 0 ? '' : safeDecode(p.slice(i + 1))] })
    const get = (k: string) => params.find((p) => p[0] === k)?.[1] || null
    return { kind: 'email', to, subject: get('subject'), body: get('body'), url: text }
  }
  if (/^MATMSG:/i.test(text)) {
    const f = splitFields(text.slice(7))
    const get = (k: string) => f.find((x) => x.key === k)?.value.trim() || null
    const to = get('TO')
    if (!to || !EMAIL.test(to)) return { kind: 'invalid' }
    const subject = get('SUB')
    const body = get('BODY')
    const qs = [subject ? 'subject=' + encodeURIComponent(subject) : '', body ? 'body=' + encodeURIComponent(body) : ''].filter(Boolean).join('&')
    return { kind: 'email', to, subject, body, url: 'mailto:' + to + (qs ? '?' + qs : '') }
  }
  return null
}

function parseTel(text: string): QrResult | null {
  if (!/^tel:/i.test(text)) return null
  const raw = decodeNumber(text.slice(4)).trim()
  // USSD / MMI codes (*…#) can change phone settings or reveal data when dialled — never offered.
  if (/[*#]/.test(raw)) return { kind: 'blocked', reason: 'ussd' }
  const n = cleanPhone(raw)
  if (n.replace(/\D/g, '').length < 3 || n.length > 20) return { kind: 'invalid' }
  return { kind: 'tel', number: n }
}

function parseSms(text: string): QrResult | null {
  let num = ''
  let body: string | null = null
  if (/^smsto:/i.test(text)) {
    const rest = text.slice(6)
    const i = rest.indexOf(':')
    num = i < 0 ? rest : rest.slice(0, i)
    body = i < 0 ? null : rest.slice(i + 1) || null
  } else if (/^sms:/i.test(text)) {
    const rest = text.slice(4)
    const q = rest.indexOf('?')
    num = decodeNumber(q < 0 ? rest : rest.slice(0, q))
    if (q >= 0) {
      const m = /(?:^|&)body=([^&]*)/i.exec(rest.slice(q + 1))
      body = m ? safeDecode(m[1]) || null : null
    }
  } else return null
  if (/[*#]/.test(num)) return { kind: 'blocked', reason: 'ussd' }
  const n = cleanPhone(num)
  if (n.replace(/\D/g, '').length < 3 || n.length > 20) return { kind: 'invalid' }
  return { kind: 'sms', number: n, body }
}

function parseWhatsapp(text: string): QrResult | null {
  if (/^whatsapp:/i.test(text)) {
    const m = /[?&]phone=([^&]*)/i.exec(text)
    return { kind: 'whatsapp', link: { url: text, host: 'whatsapp', https: true, warnings: [] }, phone: m ? cleanPhone(decodeNumber(m[1])) || null : null, groupInvite: false }
  }
  const link = parseLink(text)
  if (!link || !WHATSAPP_HOSTS.has(link.host) || !link.https) return null
  let phone: string | null = null
  if (link.host === 'wa.me') {
    const m = /^https:\/\/wa\.me\/\+?(\d{6,15})/i.exec(text)
    phone = m ? '+' + m[1] : null
  } else {
    const m = /[?&]phone=\+?(\d{6,15})/i.exec(text)
    phone = m ? '+' + m[1] : null
  }
  return { kind: 'whatsapp', link, phone, groupInvite: link.host === 'chat.whatsapp.com' }
}

type Detector = (text: string) => QrResult | null

/** First match wins. Add new QR kinds here. */
const DETECTORS: Detector[] = [
  (t) => (isUpiText(t) ? (() => { const r = parseUpi(t); return r.ok ? { kind: 'upi', payment: r.payment } as const : { kind: 'upiInvalid', error: r.error } as const })() : null),
  (t) => (t.startsWith('exiwave-link:') ? { kind: 'exiwaveLink' } : null),
  parseWhatsapp,
  (t) => { const l = /^https?:/i.test(t) ? parseLink(t) : null; return l ? { kind: 'url', link: l } : /^https?:/i.test(t) ? { kind: 'invalid' } : null },
  (t) => { const c = /^(BEGIN:VCARD|MECARD:)/i.test(t) ? parseContact(t) : null; return c ? { kind: 'contact', contact: c } : /^(BEGIN:VCARD|MECARD:)/i.test(t) ? { kind: 'invalid' } : null },
  (t) => { if (!/^WIFI:/i.test(t)) return null; const w = parseWifi(t); return w ? { kind: 'wifi', wifi: w } : { kind: 'invalid' } },
  parseMailto,
  parseTel,
  parseSms,
  (t) => {
    const m = /^([a-z][a-z0-9+.-]{1,30}):/i.exec(t)
    if (!m) return null
    const scheme = m[1].toLowerCase()
    const blocked = BLOCKED_SCHEMES[scheme]
    if (blocked) return { kind: 'blocked', reason: blocked }
    // Some other app's link (scheme://…) — ExiWave doesn't open it; "Note: hi" stays plain text.
    if (t.slice(m[0].length).startsWith('//')) return { kind: 'unsupported', scheme, text: t.slice(0, QR_SHOW_MAX) }
    return null
  }
]

export function classifyQr(raw: string): QrResult {
  if (typeof raw !== 'string') return { kind: 'invalid' }
  const text = raw.trim()
  if (!text || text.length > QR_MAX_LENGTH) return { kind: 'invalid' }
  // Binary payloads decode to lots of control characters — not something to show or act on.
   
  const controls = (text.match(/[\u0000-\u0008\u000E-\u001F\u007F]/g) ?? []).length
  if (controls > 0) return { kind: 'invalid' }
  for (const d of DETECTORS) {
    const r = d(text)
    if (r) return r
  }
  return { kind: 'text', text: text.slice(0, QR_SHOW_MAX), truncated: text.length > QR_SHOW_MAX }
}

/** Does this result carry payment details (cleared from memory as soon as the flow ends)? */
export function isPaymentResult(r: QrResult | null): boolean {
  return !!r && (r.kind === 'upi' || r.kind === 'upiInvalid')
}
