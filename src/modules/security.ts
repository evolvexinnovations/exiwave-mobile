import { apiGet, apiPost, apiPut } from '../core/http/client'

export type LoginEvent = {
  id: string; deviceId: string | null; method: string; ip: string | null; city: string | null; region: string | null; country: string | null
  userAgent: string | null; latitude: number | null; longitude: number | null; accuracyM: number | null; locatedAt: string | null; createdAt: string
}
export type PrivateDetails = { addressLine: string | null; city: string | null; state: string | null; postalCode: string | null; country: string | null; updatedAt: string | null }

/** 3 Dec — the person's own security records (see TraceController on the server). */
export const securityApi = {
  logins: () => apiGet<LoginEvent[]>('/me/logins'),
  loginLocation: (latitude: number, longitude: number, accuracyM: number | null) => apiPost<{ saved: boolean }>('/me/login-location', { latitude, longitude, accuracyM }),
  details: () => apiGet<PrivateDetails>('/me/private-details'),
  saveDetails: (d: Omit<PrivateDetails, 'updatedAt'>) => apiPut<PrivateDetails>('/me/private-details', d)
}
