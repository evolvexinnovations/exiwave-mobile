import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from '../core/http/client'
import type { Reason, TrustView } from '../features/security/sipClient'

/**
 * EXI-SIP Super Admin (4 Dec pm, mobile). Every call is checked on the server: platform staff may view and
 * handle incidents/reports; only a Super Admin may change policies, retention, read the audit trail, or mark
 * someone SUSPICIOUS/RESTRICTED. Opening shared evidence or looking someone up needs a written reason (10+
 * characters) and is written to the audit log.
 */
export type PlatformRole = 'SUPER_ADMIN' | 'PLATFORM_ADMIN'
export type Row = Record<string, unknown>

export type Dashboard = {
  since: string
  totals: Record<string, number>
  byKind: { kind: string; count: number }[]
  byRisk: { risk: string; count: number }[]
  byCountry: { country: string; count: number }[]
  byDay: { day: string; count: number }[]
  trust: Record<string, number>
  topFingerprints: { id: string; fpShort: string; forwards: number; forwarders: number; reports: number; linkFlagged: boolean; risk: string; lastSeenAt: string }[]
  mode: Record<string, string>
}
export type Filter = { days?: number; country?: string; risk?: string; kind?: string }
export type IncidentDetail = { incident: Row; detections: Row[] }
export type PolicyView = {
  key: string; label: string; help: string; product: string | null; enabled: boolean; settings: Record<string, unknown>
  overridden: boolean; version: number; updatedAt: string | null; defaults: Record<string, unknown>
}
export type UrlEntry = { id: string; kind: string; prefix: string; verdict: string; category: string; source: string; note: string; createdAt: string; expiresAt: string | null }
export type AdminTrustView = { userId: string; displayName: string; trust: TrustView }

function qs(f: Record<string, string | number | undefined | null>): string {
  const parts = Object.entries(f).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
  return parts.length ? '?' + parts.join('&') : ''
}

export const staffApi = {
  /** The person's platform role, or null (ordinary users). Used only to show or hide the staff screens. */
  role: async (): Promise<PlatformRole | null> => (await apiGet<{ platformRole: PlatformRole | null }>('/connect/me')).platformRole ?? null,
}

export const sipAdminApi = {
  dashboard: (f: Filter) => apiGet<Dashboard>('/admin/sip/dashboard' + qs(f)),
  detections: (f: Filter, limit = 100) => apiGet<Row[]>('/admin/sip/detections' + qs({ ...f, limit })),
  incidents: (state?: string, limit = 100) => apiGet<Row[]>('/admin/sip/incidents' + qs({ state, limit })),
  incident: (id: string) => apiGet<IncidentDetail>(`/admin/sip/incidents/${encodeURIComponent(id)}`),
  updateIncident: (id: string, body: { state?: string; assignToMe?: boolean; resolution?: string; reason: string; version?: number }) =>
    apiPatch<IncidentDetail>(`/admin/sip/incidents/${encodeURIComponent(id)}`, body),
  reports: (state = 'OPEN', limit = 100) => apiGet<Row[]>('/admin/sip/reports' + qs({ state, limit })),
  evidence: (id: string, reason: string) => apiGet<{ text: string; shared: boolean }>(`/admin/sip/reports/${encodeURIComponent(id)}/evidence` + qs({ reason })),
  decide: (id: string, state: string, reason: string, decision?: string) =>
    apiPost<{ id: string; state: string }>(`/admin/sip/reports/${encodeURIComponent(id)}/decision`, { state, reason, decision: decision ?? null }),
  policies: () => apiGet<PolicyView[]>('/admin/sip/policies'),
  savePolicy: (key: string, enabled: boolean, settings: Record<string, unknown>, reason: string) =>
    apiPut<PolicyView[]>(`/admin/sip/policies/${encodeURIComponent(key)}`, { enabled, settings, reason }),
  resetPolicy: (key: string, reason: string) => apiDelete<PolicyView[]>(`/admin/sip/policies/${encodeURIComponent(key)}` + qs({ reason })),
  retention: () => apiGet<{ key: string; days: number; updatedAt: string | null }[]>('/admin/sip/retention'),
  saveRetention: (days: Record<string, number>, reason: string) => apiPut<{ key: string; days: number; updatedAt: string | null }[]>('/admin/sip/retention', { days, reason }),
  audit: (limit = 200) => apiGet<Row[]>('/admin/sip/audit' + qs({ limit })),
  trust: (q: string, reason: string) => apiGet<AdminTrustView>('/admin/sip/trust' + qs({ q, reason })),
  classify: (userId: string, classification: string, reason: string) =>
    apiPut<TrustView>(`/admin/sip/trust/${encodeURIComponent(userId)}/classification`, { classification, reason }),
  urls: (limit = 200) => apiGet<UrlEntry[]>('/admin/sip/urls' + qs({ limit })),
  addUrl: (b: { address: string; kind: 'HOST' | 'URL'; verdict: string; category: string; note?: string; days?: number }) => apiPost<UrlEntry>('/admin/sip/urls', b),
  removeUrl: (id: string) => apiDelete<{ removed: boolean }>(`/admin/sip/urls/${encodeURIComponent(id)}`),
}

export type { Reason }
