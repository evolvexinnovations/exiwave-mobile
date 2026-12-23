/**
 * EXI-SIP calls from the app, with small in-memory caches so chats never wait on them and the server isn't
 * asked twice for the same thing. Every check fails OPEN (a network problem never blocks reading or sending),
 * except the server's own forwarding limits, which the server enforces anyway.
 */
import { apiGet, apiPost, apiPut } from '../../core/http/client'
import { fingerprintOf, linkHashes, matchingHashes, extractLinks, type LinkHashes } from './sipModel'
import { cachedPolicy, cachedPolicyEntry, setCachedPolicy, resetCachedPolicy, type ClientPolicy } from './sipPolicyCache'

export { cachedPolicy, type ClientPolicy }

export type Reason = { code: string; text: string }
export type ForwardCheck = { risk: string; reasons: Reason[]; recommendation: string; circulation: number }
export type UrlVerdict = { hash: string; kind: string; verdict: 'MALICIOUS' | 'SUSPICIOUS' | 'SAFE'; category: string }
export type SenderRisk = { level: string; reasons: Reason[]; inContacts: boolean; accountAgeDays: number; verifiedBusiness: boolean }
export type TrustView = {
  trustId: string; country: string | null; classification: string; reasons: Reason[]; securityStatus: string; reviewedByPerson: boolean
  accountCreatedAt: string; verifications: { method: string; status: string; verifiedAt: string | null }[]
  devices: { deviceId: string; name: string; platform: string; score: number; level: string; reasons: Reason[]; lastSeenAt: string | null }[]
  incidentsOpen: number; updatedAt: string
}
export type SecurityAlert = { id: string; level: string; code: string; message: string; createdAt: string; seenAt: string | null }


const HOUR = 3600_000
let fpKey: { at: number; epoch: string; key: string; enabled: boolean } | null = null
let prefixes: { at: number; set: Set<string> } | null = null
const lookups = new Map<string, Promise<ForwardCheck | null>>()
const linkResults = new Map<string, Promise<UrlVerdict[]>>()
const senders = new Map<string, { at: number; p: Promise<SenderRisk | null> }>()

export async function clientPolicy(): Promise<ClientPolicy> {
  const hit = cachedPolicyEntry()
  if (hit && Date.now() - hit.at < HOUR) return hit.v
  try { return setCachedPolicy(await apiGet<Partial<ClientPolicy>>('/sip/client-policy')) }
  catch { return cachedPolicy() }
}

async function key(): Promise<{ epoch: string; key: string } | null> {
  const month = new Date().toISOString().slice(0, 7)
  if (fpKey && fpKey.epoch === month && Date.now() - fpKey.at < 6 * HOUR) return fpKey.enabled ? fpKey : null
  try {
    const k = await apiGet<{ epoch: string; key: string; enabled: boolean }>('/sip/fingerprint-key')
    fpKey = { at: Date.now(), epoch: k.epoch, key: k.key, enabled: k.enabled && !!k.key }
    return fpKey.enabled ? fpKey : null
  } catch { return null }
}

/** For the forward request: the fingerprint of the text (only forwarded messages), or nothing. */
export async function forwardFingerprint(text: string | undefined | null): Promise<{ fingerprint: string; epoch: string } | null> {
  if (!text || !(await clientPolicy()).fingerprints) return null
  const k = await key()
  if (!k) return null
  const fingerprint = fingerprintOf(k.key, text)
  return fingerprint ? { fingerprint, epoch: k.epoch } : null
}

/** A recipient asks how a forwarded message has circulated. Cached per text. */
export function lookupForward(text: string | undefined | null): Promise<ForwardCheck | null> {
  if (!text) return Promise.resolve(null)
  const cacheKey = text.length > 200 ? text.slice(0, 200) + text.length : text
  let p = lookups.get(cacheKey)
  if (!p) {
    p = (async () => {
      const fp = await forwardFingerprint(text)
      if (!fp) return null
      try { return await apiPost<ForwardCheck>('/sip/fingerprints/lookup', fp) } catch { lookups.delete(cacheKey); return null }
    })()
    lookups.set(cacheKey, p)
  }
  return p
}

async function prefixSet(): Promise<Set<string>> {
  if (prefixes && Date.now() - prefixes.at < HOUR) return prefixes.set
  try { prefixes = { at: Date.now(), set: new Set((await apiGet<{ prefixes: string[] }>('/sip/url-prefixes')).prefixes) } }
  catch { return prefixes?.set ?? new Set() }
  return prefixes.set
}

export type LinkWarning = { link: string; host: string; verdict: 'MALICIOUS' | 'SUSPICIOUS'; category: string }

/** Links in a message that are on ExiWave's list. Only hashes whose prefix matched are ever sent. */
export function checkLinks(text: string | undefined | null): Promise<LinkWarning[]> {
  const links = extractLinks(text)
  if (!links.length) return Promise.resolve([])
  const cacheKey = links.join(' ')
  let p = linkResults.get(cacheKey)
  if (!p) {
    p = (async () => {
      if (!(await clientPolicy()).urlCheck) return []
      const hashed = links.map(linkHashes).filter((x): x is LinkHashes => !!x)
      const ask = matchingHashes(hashed, await prefixSet())
      if (!ask.length) return []
      try { return await apiPost<UrlVerdict[]>('/sip/url-check', { hashes: ask }) } catch { linkResults.delete(cacheKey); return [] }
    })()
    linkResults.set(cacheKey, p)
  }
  return p.then((verdicts) => {
    const out: LinkWarning[] = []
    for (const v of verdicts) {
      if (v.verdict === 'SAFE') continue
      const l = links.map(linkHashes).find((x) => x && (x.hostHash === v.hash || x.urlHash === v.hash))
      if (l && !out.some((o) => o.link === l.link)) out.push({ link: l.link, host: l.host, verdict: v.verdict, category: v.category })
    }
    return out
  })
}

export function senderRisk(userId: string): Promise<SenderRisk | null> {
  const hit = senders.get(userId)
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.p
  const p = apiGet<SenderRisk>(`/sip/sender-risk/${encodeURIComponent(userId)}`).catch(() => null)
  senders.set(userId, { at: Date.now(), p })
  return p
}

export const sipApi = {
  me: () => apiGet<TrustView>('/sip/me'),
  alerts: () => apiGet<SecurityAlert[]>('/sip/alerts'),
  seen: (id: string) => apiPost<{ seen: boolean }>(`/sip/alerts/${encodeURIComponent(id)}/seen`),
  consents: () => apiGet<Record<string, boolean>>('/sip/consents'),
  setConsent: (purpose: string, granted: boolean) => apiPut<Record<string, boolean>>('/sip/consents', { purpose, granted }),
  evidence: (reportId: string, body: { text?: string; consent: boolean; epoch?: string; fingerprint?: string }) =>
    apiPost<{ evidenceStored: boolean; linkedToForward: boolean }>(`/sip/reports/${encodeURIComponent(reportId)}/evidence`, body),
}

/** Test hook. */
export function resetSipCaches() { resetCachedPolicy(); fpKey = null; prefixes = null; lookups.clear(); linkResults.clear(); senders.clear() }
