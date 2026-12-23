import type { Dashboard } from '../../modules/sipAdmin'

/**
 * Super Admin security dashboard, the parts with no UI (4 Dec pm). The brief's KPI list, in its order, built from
 * the dashboard response. Fraud = scams, phishing, impersonation and fraud detections; suspicious sign-ins =
 * login anomalies and account take-over findings.
 */
export type Kpi = { key: string; label: string; value: number; tone: 'neutral' | 'good' | 'warn' | 'bad'; hint?: string }

const kindCount = (d: Dashboard, ...kinds: string[]) => d.byKind.filter((k) => kinds.includes(k.kind)).reduce((n, k) => n + Number(k.count || 0), 0)
const trust = (d: Dashboard, ...cs: string[]) => cs.reduce((n, c) => n + Number(d.trust[c] ?? 0), 0)
const total = (d: Dashboard, k: string) => Number(d.totals[k] ?? 0)

export function kpis(d: Dashboard): Kpi[] {
  const users = Object.values(d.trust).reduce((n, v) => n + Number(v || 0), 0)
  const suspicious = trust(d, 'SUSPICIOUS', 'RESTRICTED', 'UNDER_REVIEW')
  const tone = (v: number, level: 'bad' | 'warn' = 'bad'): Kpi['tone'] => (v > 0 ? level : 'good')
  return [
    { key: 'users', label: 'Registered users', value: users, tone: 'neutral', hint: 'Accounts with a Trust ID' },
    { key: 'verified', label: 'Verified users', value: trust(d, 'VERIFIED', 'TRUSTED'), tone: 'neutral', hint: 'Verified + trusted' },
    { key: 'unverified', label: 'Unverified users', value: trust(d, 'UNVERIFIED'), tone: 'neutral' },
    { key: 'suspicious', label: 'Suspicious accounts', value: suspicious, tone: tone(suspicious, 'warn'), hint: 'Under review, suspicious or restricted' },
    { key: 'spam', label: 'Spam detected', value: kindCount(d, 'SPAM'), tone: tone(kindCount(d, 'SPAM'), 'warn') },
    { key: 'fraud', label: 'Fraud attempts', value: kindCount(d, 'SCAM', 'PHISHING', 'IMPERSONATION', 'FRAUD'), tone: tone(kindCount(d, 'SCAM', 'PHISHING', 'IMPERSONATION', 'FRAUD')) },
    { key: 'urls', label: 'Suspicious URLs', value: kindCount(d, 'SUSPICIOUS_URL') + total(d, 'blockedLinks'), tone: 'neutral', hint: 'Detections + listed links' },
    { key: 'forwards', label: 'Forwarding events', value: total(d, 'forwards'), tone: 'neutral' },
    { key: 'unusualForwarding', label: 'Unusual forwarding', value: kindCount(d, 'BULK_FORWARDING') + total(d, 'riskyFingerprints'), tone: tone(kindCount(d, 'BULK_FORWARDING') + total(d, 'riskyFingerprints'), 'warn') },
    { key: 'logins', label: 'Suspicious sign-ins', value: kindCount(d, 'LOGIN_ANOMALY', 'ACCOUNT_TAKEOVER'), tone: tone(kindCount(d, 'LOGIN_ANOMALY', 'ACCOUNT_TAKEOVER'), 'warn') },
    { key: 'incidents', label: 'Open incidents', value: total(d, 'openIncidents'), tone: tone(total(d, 'openIncidents')), hint: `${total(d, 'newIncidents')} new in period` },
    { key: 'reports', label: 'Open user reports', value: total(d, 'openReports'), tone: tone(total(d, 'openReports'), 'warn'), hint: `${total(d, 'reportsInPeriod')} in period` },
  ]
}

/** Bars for the per-day chart: each day's share of the busiest day (0–1). */
export function dayBars(byDay: { day: string; count: number }[]): { day: string; count: number; share: number }[] {
  const max = byDay.reduce((m, d) => Math.max(m, Number(d.count || 0)), 0)
  return byDay.map((d) => ({ day: d.day, count: Number(d.count || 0), share: max ? Number(d.count || 0) / max : 0 }))
}

/** Same rule as the server: a reason of at least 10 characters (it goes to the audit log). */
export const reasonOk = (s: string | null | undefined) => (s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().length >= 10

// ── policy editor ───────────────────────────────────────────────────────────────────────────────────────
export type SettingEditor =
  | { type: 'bool' }
  | { type: 'number' }
  | { type: 'choice'; options: string[] }
  | { type: 'countries' }
  | { type: 'text' }

/** How to edit one setting, from its default's type (the server validates the same way). */
export function settingEditor(policyKey: string, key: string, def: unknown): SettingEditor {
  if (typeof def === 'boolean') return { type: 'bool' }
  if (typeof def === 'number') return { type: 'number' }
  if (Array.isArray(def)) return { type: 'countries' }
  if (key === 'mode') return { type: 'choice', options: policyKey === 'signup_countries' ? ['ALL', 'ALLOW', 'BLOCK'] : ['OBSERVE', 'ENFORCE'] }
  if (key === 'sensitivity') return { type: 'choice', options: ['LOW', 'MEDIUM', 'HIGH'] }
  if (key === 'alertAdminsAtLeast') return { type: 'choice', options: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] }
  return { type: 'text' }
}

/** "in, ae ,IN" → ["IN","AE"]; null if any entry isn't a 2-letter code. */
export function parseCountries(s: string): string[] | null {
  const out: string[] = []
  for (const raw of s.split(/[\s,]+/)) {
    const c = raw.trim().toUpperCase()
    if (!c) continue
    if (!/^[A-Z]{2}$/.test(c)) return null
    if (!out.includes(c)) out.push(c)
  }
  return out
}

/** A whole number 0–1,000,000 (the server's range), or null. */
export function parseWhole(s: string): number | null {
  const t = s.trim()
  if (!/^\d{1,7}$/.test(t)) return null
  const n = Number(t)
  return n <= 1_000_000 ? n : null
}

/** "camelCase" → "Camel case" for setting names. */
export function settingLabel(key: string): string {
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * What to send when saving: the COMPLETE settings. The server stores the override as one value, so sending only
 * the edited keys would drop the policy's other overrides.
 */
export function settingsToSave(effective: Record<string, unknown>, edits: Record<string, unknown>): Record<string, unknown> {
  return { ...effective, ...edits }
}
