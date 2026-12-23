import { apiGet, apiPatch, apiPut, apiPost, apiDelete } from '../core/http/client'
import type { PolicyView, WindowView, CheckResult, Channel } from './types'

export const privacyApi = {
  policy: () => apiGet<PolicyView>('/privacy/policy'),
  update: (body: Partial<Omit<PolicyView, 'people' | 'schedule' | 'overrides' | 'version' | 'updatedAt' | 'timerRules' | 'serverTime'>> & { expectedVersion?: number }) =>
    apiPatch<PolicyView>('/privacy/policy', body),
  replaceSchedule: (channel: Channel, windows: Omit<WindowView, 'channel'>[]) =>
    apiPut<PolicyView>(`/privacy/policy/schedule/${channel}`, { windows: windows.map((w) => ({ ...w, channel })) }),
  setPerson: (userId: string, body: { channel: Channel; allow: boolean; bypassSchedule: boolean; bypassQuietHours: boolean; windowStart?: string | null; windowEnd?: string | null }) =>
    apiPut<PolicyView>(`/privacy/policy/people/${userId}`, body),
  removePerson: (userId: string, channel: Channel) => apiDelete<PolicyView>(`/privacy/policy/people/${userId}/${channel}`),
  createOverride: (body: { channel: Channel; mode: 'OPEN' | 'CLOSED'; until: string }) => apiPost<PolicyView>('/privacy/policy/overrides', body),
  deleteOverride: (id: string) => apiDelete<PolicyView>(`/privacy/policy/overrides/${id}`),
  /** 12 Dec: Timer Rule - hold off one-to-one calls or messages from startsAt until endsAt (ISO instants). */
  setTimer: (channel: 'CALL' | 'MESSAGE', startsAt: string, endsAt: string) => apiPut<PolicyView>(`/privacy/policy/timer/${channel}`, { startsAt, endsAt }),
  clearTimer: (channel: 'CALL' | 'MESSAGE') => apiDelete<PolicyView>(`/privacy/policy/timer/${channel}`),
  check: (userId: string, channel: Channel) => apiGet<CheckResult>('/privacy/check', { params: { userId, channel } })
}
