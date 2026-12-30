import { stripWakePhrase } from './transcript'

/**
 * "Hey Exi, call Neetha" — understood on the phone, no server round trip (tester row 101, 16 Nov).
 * Pure logic (no React Native) so it is tested in test/r1116-exi.test.ts.
 *
 *  parseCallCommand: is this a call request, to whom, and how?
 *    "call Neetha" / "ring Neetha" / "dial Neetha" / "phone Neetha"     → the phone's own dialer
 *    "ExiWave call Neetha" / "call Neetha on ExiWave"                    → an ExiWave voice call
 *    "video call Neetha" / "video call Neetha on ExiWave"                → an ExiWave video call
 *    plus the common Hindi / Telugu / Tamil shapes ("Neetha ko call karo", "Neetha ki call cheyyi").
 *  matchCallContacts: which saved contacts the spoken name means, best first, tolerant of what the
 *    recogniser usually gets wrong ("Neeta" for "Neetha", "Ravi Kumar" for "Ravi").
 */
export type CallVia = 'phone' | 'exiwave'
export interface CallCommand { name: string; via: CallVia; media: 'AUDIO' | 'VIDEO' }

const VERB = '(?:call|ring|dial|phone|make\\s+a\\s+call\\s+to|place\\s+a\\s+call\\s+to|give\\s+(?:a\\s+)?call\\s+to)'
const POLITE_PRE = "(?:(?:please|can\\s+you|could\\s+you|will\\s+you|would\\s+you|i\\s+want\\s+to|i\\s+wanna|let'?s)\\s+)*"
const EXI_WORD = '(?:exi\\s*wave|exiwave|exi\\s*way|exi\\s*wav|xy\\s*wave|sexy\\s*wave)'
const POLITE_POST = /[\s,.!?]+(?:please|now|right\s+now|for\s+me|quickly|immediately)\s*[.!?]*$/i
const TRAIL_VIA = new RegExp(`\\s+(?:on|using|via|through|with|in)\\s+(?:the\\s+)?(${EXI_WORD}|phone|mobile|sim|dialer|dialler|whats\\s*app|video)(?:\\s+(?:app|call))?\\s*$`, 'i')

const RE_VIDEO = new RegExp(`^${POLITE_PRE}(?:start\\s+(?:a\\s+)?)?(?:${EXI_WORD}\\s+)?video\\s*(?:call|chat)\\s+(?:to\\s+|with\\s+)?(.+)$`, 'i')
const RE_EXI = new RegExp(`^${POLITE_PRE}(?:${EXI_WORD})\\s+(?:voice\\s+|audio\\s+)?call\\s+(?:to\\s+|with\\s+)?(.+)$`, 'i')
const RE_VOICE = new RegExp(`^${POLITE_PRE}(?:voice|audio)\\s+call\\s+(?:to\\s+|with\\s+)?(.+)$`, 'i')
const RE_CALL = new RegExp(`^${POLITE_PRE}${VERB}\\s+(?:to\\s+)?(.+)$`, 'i')
/** Hindi / Telugu / Tamil word order: the name first, then "ko call karo" / "ki call cheyyi" / "ku call pannu". */
const RE_NAME_FIRST = /^(.+?)\s+(?:ko|ki|ku|kku|ke|ni|nu)\s+(video\s+)?(?:call|phone|fone|kol)\s*(?:karo|kar\s*do|kijiye|karna|lagao|milao|cheyyi|cheyandi|chey|cheyi|chei|pannu|pannunga|panu|pannuga)?\s*[.!?]*$/i
const RE_NAME_FIRST_NATIVE = /^(.+?)\s*(?:को|కి|కు|க்கு|கு)\s*(वीडियो\s*)?(?:कॉल|फोन|फ़ोन|కాల్|ఫోన్|கால்|போன்)\s*(?:करो|कर\s*दो|कीजिए|लगाओ|చెయ్యి|చేయి|చేయండి|பண்ணு|பண்ணுங்க|செய்)?\s*[.!?।]*$/

const NOT_A_NAME = /^(?:me|back|it|that|this|him|her|them|someone|somebody|anyone|a\s+taxi|a\s+cab|an?\s+uber|an?\s+ambulance|the\s+police|for\s+help|off|up)$/i

function cleanName(raw: string): string {
  let s = raw.trim().replace(/[.!?।]+$/, '').trim()
  for (let i = 0; i < 2; i++) s = s.replace(POLITE_POST, '').trim()
  s = s.replace(/^(?:my\s+)?(?:contact\s+|friend\s+)?/i, (m) => (/(contact|friend)/i.test(m) ? '' : m)).trim()
  return s.replace(/['’]s\s+(?:phone|number|mobile)$/i, '').replace(/\s+(?:phone|number|mobile)$/i, '').trim()
}

/** A call request? `null` when the text is something else (then Exi's server answers it). */
export function parseCallCommand(text: string): CallCommand | null {
  let t = stripWakePhrase(text ?? '').replace(/\s+/g, ' ').trim()
  if (!t) return null
  t = t.replace(/^(?:ok(?:ay)?|hey|so|um+|uh+)[\s,]+/i, '').trim()
  let via: CallVia = 'phone'
  let media: 'AUDIO' | 'VIDEO' = 'AUDIO'
  let rest: string | null = null

  // "… on ExiWave" / "… on video" at the end decides how, whatever the verb.
  const tail = TRAIL_VIA.exec(t)
  if (tail) {
    const how = tail[1].toLowerCase()
    if (/video/.test(how)) { via = 'exiwave'; media = 'VIDEO' }
    else if (!/phone|mobile|sim|dial/.test(how)) via = 'exiwave'
    t = t.slice(0, tail.index).trim()
  }

  let m: RegExpExecArray | null
  if ((m = RE_VIDEO.exec(t))) { rest = m[1]; via = 'exiwave'; media = 'VIDEO' }
  else if ((m = RE_EXI.exec(t))) { rest = m[1]; via = 'exiwave' }
  else if ((m = RE_VOICE.exec(t))) { rest = m[1]; via = 'exiwave' }
  else if ((m = RE_CALL.exec(t))) rest = m[1]
  else if ((m = RE_NAME_FIRST.exec(t))) { rest = m[1]; if (m[2]) { via = 'exiwave'; media = 'VIDEO' } }
  else if ((m = RE_NAME_FIRST_NATIVE.exec(t))) { rest = m[1]; if (m[2]) { via = 'exiwave'; media = 'VIDEO' } }
  if (rest == null) return null
  // "call Neetha video" / "call Neetha on video" handled above; "call Neetha's mobile" → Neetha.
  const name = cleanName(rest)
  if (!name || name.length > 40 || NOT_A_NAME.test(name)) return null
  // A request that merely contains "call" ("call me back tomorrow at 5", "remind me to call Mom") is not a call now.
  if (/\b(?:at|tomorrow|today|tonight|later|in\s+\d+|after|before|remind|when)\b/i.test(name)) return null
  if (name.split(' ').length > 4) return null
  return { name, via, media }
}

// ------------------------------------------------------------------------------------------ matching

export interface CallCandidate {
  /** Name as saved (phone contact name, or the ExiWave alias / display name). */
  name: string
  /** A dialable number (E.164 or as saved), when the phone's address book has one. */
  phone?: string | null
  /** The ExiWave user, when this person is an ExiWave contact. */
  userId?: string | null
}
export interface CallMatch extends CallCandidate { score: number }

/** Lower case, no accents / punctuation / honorifics, single spaces. */
export function normName(s: string): string {
  return (s ?? '')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\b(?:mr|mrs|ms|miss|dr|sir|madam|garu|gaaru|ji|anna|akka|amma|bhai|didi)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Collapse sounds the recogniser mixes up: th/t, dh/d, ee/i, oo/u, double letters, trailing h/a. */
function phonetic(s: string): string {
  return s
    .replace(/th/g, 't').replace(/dh/g, 'd').replace(/bh/g, 'b').replace(/kh/g, 'k').replace(/ph/g, 'f').replace(/sh/g, 's')
    .replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/y/g, 'i').replace(/w/g, 'v')
    .replace(/(.)\1+/g, '$1')
    .replace(/h\b/g, '').replace(/a\b/g, '')
}

function lev(a: string, b: string): number {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[b.length]
}

/** 0 = no match … 100 = exactly the saved name. */
export function nameScore(spoken: string, saved: string): number {
  const q = normName(spoken), n = normName(saved)
  if (!q || !n) return 0
  if (q === n) return 100
  const qw = q.split(' '), nw = n.split(' ')
  if (n.startsWith(q + ' ')) return 90 // "Ravi" → "Ravi Kumar"
  if (nw.includes(q)) return 85 // "Kumar" → "Ravi Kumar"
  if (qw.length > 1 && qw.every((w) => nw.includes(w))) return 88 // words in another order
  const pq = phonetic(q), pn = phonetic(n)
  if (pq === pn) return 80 // "Neeta" → "Neetha"
  const pnw = nw.map(phonetic)
  if (pnw[0] === pq || pnw.includes(pq)) return 75
  if (pq.length >= 4 && pn.startsWith(pq)) return 60
  const d = Math.min(lev(pq, pn), ...pnw.map((w) => lev(pq, w)))
  if (pq.length >= 4 && d === 1) return 55
  if (pq.length >= 7 && d === 2) return 45
  return 0
}

/**
 * The contacts the spoken name means, best first. The same person from the address book and from
 * ExiWave (same normalised name) becomes one entry with both a number and a userId. When one
 * clearly beats the rest only that one is returned, so Exi can call at once; otherwise the close
 * ones are returned for "Which Neetha?".
 */
export function matchCallContacts(spoken: string, candidates: CallCandidate[], max = 5): CallMatch[] {
  const merged = new Map<string, CallCandidate>()
  for (const c of candidates) {
    if (!c?.name) continue
    const phone = c.phone ? c.phone.replace(/[^\d+]/g, '') : ''
    const k = normName(c.name)
    if (!k) continue
    const prev = merged.get(k)
    if (!prev) { merged.set(k, { name: c.name.trim(), phone: phone || null, userId: c.userId ?? null }); continue }
    // Same name, a different number → two people (or two numbers): keep both.
    if (phone && prev.phone && phone !== prev.phone) { merged.set(`${k}#${phone}`, { name: c.name.trim(), phone, userId: c.userId ?? null }); continue }
    if (phone && !prev.phone) prev.phone = phone
    if (c.userId && !prev.userId) prev.userId = c.userId
  }
  const scored: CallMatch[] = []
  for (const c of merged.values()) { const s = nameScore(spoken, c.name); if (s > 0) scored.push({ ...c, score: s }) }
  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
  if (!scored.length) return []
  const top = scored[0].score
  // One clear winner: an exact name beats partial ones; a strong match beats weak fuzzy ones.
  const close = scored.filter((s) => s.score >= top - (top >= 100 ? 0 : 10) && s.score >= Math.min(top, 45))
  return close.slice(0, max)
}

/** What to do with the matches: call now, ask which one, or say nobody was found. */
export type CallPlan =
  | { kind: 'call'; target: CallMatch; via: CallVia; media: 'AUDIO' | 'VIDEO'; fellBackToPhone: boolean }
  | { kind: 'choose'; options: CallMatch[] }
  | { kind: 'notFound' }
  | { kind: 'noNumber'; target: CallMatch }

export function planCall(cmd: CallCommand, matches: CallMatch[]): CallPlan {
  if (!matches.length) return { kind: 'notFound' }
  if (matches.length > 1) return { kind: 'choose', options: matches }
  return callTarget(cmd, matches[0])
}

/** One person chosen: how to reach them (an ExiWave call needs a userId, a phone call a number). */
export function callTarget(cmd: Pick<CallCommand, 'via' | 'media'>, target: CallMatch): CallPlan {
  if (cmd.via === 'exiwave') {
    if (target.userId) return { kind: 'call', target, via: 'exiwave', media: cmd.media, fellBackToPhone: false }
    if (target.phone) return { kind: 'call', target, via: 'phone', media: 'AUDIO', fellBackToPhone: true }
    return { kind: 'noNumber', target }
  }
  if (target.phone) return { kind: 'call', target, via: 'phone', media: 'AUDIO', fellBackToPhone: false }
  // No number in the address book, but they're on ExiWave: an ExiWave call still reaches them.
  if (target.userId) return { kind: 'call', target, via: 'exiwave', media: 'AUDIO', fellBackToPhone: false }
  return { kind: 'noNumber', target }
}

/** tel: URL for the phone's dialer (keeps + and digits only). */
export function telUrl(phone: string): string | null {
  const p = (phone ?? '').replace(/[^\d+]/g, '')
  return p.replace(/\+/g, '').length >= 3 ? `tel:${p}` : null
}
