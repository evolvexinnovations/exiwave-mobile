/**
 * ExiWave Link Guardian (EXI-SIP, 4 Dec): judge a link ON THIS PHONE, then add what ExiWave's list says.
 *
 * The phone sees the link in the clear (the message is end-to-end encrypted, so the server never does). The
 * server only ever gets hashes whose prefix is on its list (sipClient.checkLinks). Everything here is pure, so
 * the same rules run in the chat, in ExiScan (QR codes) and in tests.
 *
 * What is NOT done: following short links to their destination. That needs a request to the short-link
 * service, which would tell it who is reading the message — so a short link is flagged as "can't see where
 * it goes" instead.
 */
import type { Risk } from './sipModel'

export type LinkSignal =
  | 'LISTED_MALICIOUS' | 'LISTED_SUSPICIOUS' | 'LOOKALIKE' | 'BRAND_MISUSE' | 'USERINFO' | 'APP_DOWNLOAD'
  | 'IP_ADDRESS' | 'PUNYCODE' | 'NON_ASCII' | 'SHORTENER' | 'RISKY_ENDING' | 'MANY_SUBDOMAINS' | 'MANY_HYPHENS'
  | 'BAIT_WORDS' | 'NOT_HTTPS'

export type Reputation = 'MALICIOUS' | 'SUSPICIOUS' | 'OFFICIAL' | 'UNKNOWN'
export type Recommendation = 'OPEN' | 'CAUTION' | 'DO_NOT_OPEN'

export type LinkAssessment = {
  url: string
  host: string
  /** The part a person registers (example.co.in) — what the warning names. */
  domain: string
  risk: Risk
  reputation: Reputation
  /** Strongest first. */
  signals: LinkSignal[]
  recommendation: Recommendation
  /** For LOOKALIKE / BRAND_MISUSE: the real brand's domain, so the warning can say "this is not sbi.co.in". */
  imitates?: string
}

// ── reference lists (kept short and specific; a long list only adds false alarms) ─────────────────────────

/** Two-part endings, so "abc.co.in" registers "abc.co.in" and not "co.in". */
const TWO_PART = new Set([
  'co.in', 'gov.in', 'nic.in', 'ac.in', 'edu.in', 'org.in', 'net.in', 'firm.in', 'gen.in', 'ind.in', 'res.in', 'mil.in',
  'co.uk', 'org.uk', 'gov.uk', 'ac.uk', 'com.au', 'net.au', 'org.au', 'gov.au', 'co.nz', 'com.sg', 'com.my', 'co.za',
  'com.br', 'co.jp', 'com.cn', 'com.hk', 'com.pk', 'com.bd', 'com.np', 'com.lk', 'ae.org', 'co.id', 'com.ng',
])

/** Brand word → its real domains. Words under 5 letters are only matched exactly (no typo matching). */
const BRANDS: Record<string, string[]> = {
  sbi: ['sbi.co.in', 'onlinesbi.sbi', 'sbi.bank.in', 'onlinesbi.com', 'sbicard.com'],
  onlinesbi: ['onlinesbi.sbi', 'onlinesbi.com'],
  hdfcbank: ['hdfcbank.com', 'hdfc.bank.in'],
  hdfc: ['hdfcbank.com', 'hdfc.com', 'hdfclife.com', 'hdfcergo.com', 'hdfcfund.com', 'hdfcsec.com'],
  icicibank: ['icicibank.com', 'icici.bank.in'],
  icici: ['icicibank.com', 'icicidirect.com', 'iciciprulife.com', 'icicilombard.com'],
  axisbank: ['axisbank.com', 'axis.bank.in'],
  kotak: ['kotak.com', 'kotaksecurities.com', 'kotakmf.com'],
  paytm: ['paytm.com', 'paytmbank.com', 'paytmmoney.com', 'paytm.in'],
  phonepe: ['phonepe.com'],
  bhim: ['bhimupi.org.in', 'npci.org.in'],
  npci: ['npci.org.in'],
  uidai: ['uidai.gov.in'],
  aadhaar: ['uidai.gov.in', 'myaadhaar.uidai.gov.in'],
  incometax: ['incometax.gov.in', 'incometaxindia.gov.in'],
  irctc: ['irctc.co.in', 'irctc.com'],
  epfo: ['epfindia.gov.in'],
  indiapost: ['indiapost.gov.in'],
  amazon: ['amazon.in', 'amazon.com', 'amazon.co.uk', 'amazon.ae', 'amazonpay.in', 'amazon.de', 'amazon.ca', 'amazon.com.au'],
  flipkart: ['flipkart.com'],
  google: ['google.com', 'google.co.in', 'googleusercontent.com', 'g.co', 'goo.gl'],
  whatsapp: ['whatsapp.com', 'whatsapp.net', 'wa.me'],
  facebook: ['facebook.com', 'fb.com', 'fb.me', 'facebook.net'],
  instagram: ['instagram.com'],
  microsoft: ['microsoft.com', 'live.com', 'office.com', 'microsoftonline.com', 'outlook.com'],
  apple: ['apple.com', 'icloud.com'],
  netflix: ['netflix.com'],
  airtel: ['airtel.in', 'airtel.com'],
  jio: ['jio.com', 'jiomart.com', 'jiocinema.com', 'jiosaavn.com'],
  exiwave: ['exiwave.org', 'exiwave.com'],
}
const OFFICIAL = new Set(Object.values(BRANDS).flat())
/** Money, identity and ExiWave itself: a stranger using these names in an address is a warning on its own. */
const SENSITIVE = new Set(['sbi', 'onlinesbi', 'hdfcbank', 'hdfc', 'icicibank', 'icici', 'axisbank', 'kotak', 'paytm', 'phonepe', 'bhim',
  'npci', 'uidai', 'aadhaar', 'incometax', 'irctc', 'epfo', 'indiapost', 'exiwave', 'whatsapp'])

const SHORTENERS = new Set([
  'bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'cutt.ly', 'rb.gy', 'shorturl.at', 'tiny.cc', 'rebrand.ly',
  's.id', 't.ly', 'v.gd', 'bit.do', 'lnkd.in', 'buff.ly', 'shorte.st', 'adf.ly', 'surl.li', 'tinyurl.is', 'u.to', 'clck.ru',
  'qr.ae', 'urlz.fr', 'bl.ink', 'short.gy', 'shrtco.de', 'tny.im', 'x.co',
])

/** Endings mostly used by throw-away sites. A signal, never a verdict on its own. */
const RISKY_ENDINGS = new Set([
  'top', 'xyz', 'icu', 'click', 'link', 'rest', 'cyou', 'buzz', 'sbs', 'cfd', 'zip', 'mov', 'gq', 'tk', 'ml', 'cf', 'ga',
  'loan', 'win', 'bid', 'kim', 'country', 'quest', 'monster', 'bond', 'beauty', 'hair', 'lol', 'mom', 'autos', 'boats',
])

/** Words a fake page puts in its address to look official. Only counted in the host, never the path. */
const BAIT = ['kyc', 'verify', 'verification', 'login', 'signin', 'secure', 'update', 'account', 'reward', 'refund',
  'bonus', 'prize', 'lottery', 'claim', 'otp', 'wallet', 'unblock', 'suspend', 'blocked', 'gift', 'cashback', 'helpdesk', 'support']

const APP_FILE = /\.(apk|xapk|apks|aab|exe|msi|bat|cmd|scr|ps1|vbs|jar|dmg|pkg)$/i

// ── parsing ──────────────────────────────────────────────────────────────────────────────────────────────

type Parts = { url: string; host: string; path: string; https: boolean; userinfo: boolean; ip: boolean; nonAscii: boolean; punycode: boolean }

function parts(raw: string): Parts | null {
  let t = (raw ?? '').trim()
  if (!t) return null
  let https = true
  if (/^https?:\/\//i.test(t)) https = /^https:/i.test(t)
  else if (/^www\./i.test(t)) t = 'https://' + t
  else return null
  const m = /^https?:\/\/([^/?#\s]*)([^?#\s]*)/i.exec(t)
  if (!m) return null
  let authority = m[1]
  const at = authority.lastIndexOf('@')
  const userinfo = at >= 0
  if (userinfo) authority = authority.slice(at + 1)
  let host = authority.replace(/:\d{1,5}$/, '').toLowerCase().replace(/\.$/, '')
  if (host.startsWith('www.')) host = host.slice(4)
  if (!host) return null
  const ip = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[')
  const nonAscii = /[^\x00-\x7F]/.test(host)
  if (!ip && !nonAscii && !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return null
  const punycode = host.split('.').some((l) => l.startsWith('xn--'))
  let path = m[2] ?? ''
  try { path = decodeURIComponent(path) } catch { /* keep as typed */ }
  return { url: t, host, path, https, userinfo, ip, nonAscii, punycode }
}

/** "login.sbi.co.in.verify-kyc.top" → "verify-kyc.top"; "abc.co.in" → "abc.co.in". */
export function registrableDomain(host: string): string {
  const labels = host.split('.')
  if (labels.length <= 2) return host
  const lastTwo = labels.slice(-2).join('.')
  return TWO_PART.has(lastTwo) ? labels.slice(-3).join('.') : lastTwo
}

function isOfficial(host: string): string | null {
  for (const d of OFFICIAL) if (host === d || host.endsWith('.' + d)) return d
  return null
}

/** Letters people swap to fool the eye: paytrn → paytm, g00gle → google, amaz0n → amazon. */
export function unconfuse(s: string): string {
  return s.replace(/rn/g, 'm').replace(/vv/g, 'w').replace(/0/g, 'o').replace(/1/g, 'l').replace(/3/g, 'e').replace(/5/g, 's').replace(/\$/g, 's')
}

/** Edit distance, capped (we only care about 0, 1 and 2). */
export function closeTo(a: string, b: string, max = 1): boolean {
  if (Math.abs(a.length - b.length) > max) return false
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]
    prev[0] = i
    let rowMin = prev[0]
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1))
      diag = tmp
      rowMin = Math.min(rowMin, prev[j])
    }
    if (rowMin > max) return false
  }
  return prev[b.length] <= max
}

/** Which brand this host pretends to be, if any (and isn't). */
function imitation(host: string): { kind: 'LOOKALIKE' | 'BRAND_MISUSE'; brand: string; sensitive: boolean } | null {
  if (isOfficial(host)) return null
  const domain = registrableDomain(host)
  const name = domain.split('.')[0]
  const tokens = host.split(/[.-]/).filter(Boolean)
  for (const brand of Object.keys(BRANDS)) {
    // The brand's name used inside somebody else's address: sbi-kyc-update.in, sbi.co.in.secure-login.top.
    if (tokens.includes(brand)) return { kind: 'BRAND_MISUSE', brand, sensitive: SENSITIVE.has(brand) }
  }
  for (const brand of Object.keys(BRANDS)) {
    if (name === brand) continue
    if (unconfuse(name) === brand) return { kind: 'LOOKALIKE', brand, sensitive: true }
    // Typos only for names of 6+ letters: kodak/kotak and other short real words would be false alarms.
    if (brand.length >= 6 && name.length >= 6 && closeTo(name, brand, 1)) return { kind: 'LOOKALIKE', brand, sensitive: true }
  }
  return null
}

const ORDER: Risk[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']
const up = (a: Risk, b: Risk): Risk => (ORDER.indexOf(a) >= ORDER.indexOf(b) ? a : b)

/**
 * Judge one link. `listed` is what ExiWave's list said about it (from sipClient.checkLinks), if anything.
 * Null when the text isn't a web address.
 */
export function assessLink(raw: string, listed?: { verdict: string }[] | null): LinkAssessment | null {
  const p = parts(raw)
  if (!p) return null
  const domain = p.ip ? p.host : registrableDomain(p.host)
  const signals: LinkSignal[] = []
  let risk: Risk = 'LOW'
  let imitates: string | undefined
  const add = (s: LinkSignal, r: Risk) => { if (!signals.includes(s)) signals.push(s); risk = up(risk, r) }

  const verdicts = listed ?? []
  if (verdicts.some((v) => v.verdict === 'MALICIOUS')) add('LISTED_MALICIOUS', 'CRITICAL')
  else if (verdicts.some((v) => v.verdict === 'SUSPICIOUS')) add('LISTED_SUSPICIOUS', 'HIGH')

  const official = !p.ip && !p.nonAscii ? isOfficial(p.host) : null
  const im = !p.ip && !p.nonAscii ? imitation(p.host) : null
  if (p.userinfo) add('USERINFO', 'HIGH')
  if (APP_FILE.test(p.path)) add('APP_DOWNLOAD', 'HIGH')

  let medium = 0
  const mid = (s: LinkSignal) => { add(s, 'MEDIUM'); medium++ }
  if (im) {
    imitates = BRANDS[im.brand][0]
    if (im.sensitive) add(im.kind, 'HIGH')
    else mid(im.kind)   // "apple-pie-recipes.com": odd only together with something else
  }
  if (p.ip) mid('IP_ADDRESS')
  if (p.punycode) mid('PUNYCODE')
  if (p.nonAscii) mid('NON_ASCII')
  if (!official && SHORTENERS.has(domain)) mid('SHORTENER')
  const ending = p.host.split('.').pop() ?? ''
  if (!p.ip && RISKY_ENDINGS.has(ending)) mid('RISKY_ENDING')
  const sub = p.ip ? 0 : p.host.split('.').length - domain.split('.').length
  if (sub >= 3) mid('MANY_SUBDOMAINS')
  const first = domain.split('.')[0]
  if (!first.startsWith('xn--') && (first.match(/-/g) ?? []).length >= 3) mid('MANY_HYPHENS')

  // Bait words only count with something else odd about the address; on a normal site they mean nothing.
  const hostWords = p.host.split(/[.-]/)
  // 11 Dec (security test: "http://192.168.4.20/kyc-update" was only Medium): a site with no name has nothing
  // else to read, so for a bare IP address the words in the rest of the address count too.
  const pathWords = p.ip ? p.path.toLowerCase().split(/[^a-z0-9]+/) : []
  if (!official && medium > 0 && BAIT.some((w) => hostWords.includes(w) || pathWords.includes(w))) add('BAIT_WORDS', 'HIGH')
  // A bare IP address without https: nothing names the site and nothing protects the connection.
  if (p.ip && !p.https) add('IP_ADDRESS', 'HIGH')
  // Two odd things together are more than twice as telling.
  if (medium >= 2) risk = up(risk, 'HIGH')
  if (!p.https) { if (!signals.includes('NOT_HTTPS')) signals.push('NOT_HTTPS') }

  const reputation: Reputation = signals.includes('LISTED_MALICIOUS') ? 'MALICIOUS'
    : signals.includes('LISTED_SUSPICIOUS') || risk === 'HIGH' || risk === 'CRITICAL' ? 'SUSPICIOUS'
      : official ? 'OFFICIAL' : 'UNKNOWN'
  const recommendation: Recommendation = risk === 'CRITICAL' || risk === 'HIGH' ? 'DO_NOT_OPEN' : risk === 'MEDIUM' ? 'CAUTION' : 'OPEN'
  return { url: p.url, host: p.host, domain, risk, reputation, signals: sortSignals(signals), recommendation, imitates }
}

const SIGNAL_ORDER: LinkSignal[] = ['LISTED_MALICIOUS', 'LISTED_SUSPICIOUS', 'LOOKALIKE', 'BRAND_MISUSE', 'USERINFO', 'APP_DOWNLOAD', 'BAIT_WORDS',
  'IP_ADDRESS', 'PUNYCODE', 'NON_ASCII', 'SHORTENER', 'RISKY_ENDING', 'MANY_SUBDOMAINS', 'MANY_HYPHENS', 'NOT_HTTPS']
function sortSignals(s: LinkSignal[]): LinkSignal[] { return [...s].sort((a, b) => SIGNAL_ORDER.indexOf(a) - SIGNAL_ORDER.indexOf(b)) }

/**
 * What tapping does: open straight away, show the warning (with "Open anyway"), or show the warning without
 * that button (the Super Admin's "block malicious links" policy, for listed-malicious links only).
 */
export function guardAction(a: LinkAssessment | null, blockMalicious: boolean): 'open' | 'warn' | 'block' {
  if (!a) return 'open'
  if (a.signals.includes('LISTED_MALICIOUS') && blockMalicious) return 'block'
  return a.risk === 'LOW' ? 'open' : 'warn'
}
