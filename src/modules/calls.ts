import { apiGet, apiPost, apiPut } from '../core/http/client'
import type { GroupCallItem } from '../features/calls/groupCallHistory'
import type { CallView, IceConfig, LiveKitAccess, GroupCallView, Page } from './types'
import type { QualityReport } from '../core/calls/callQuality'
import { sinceInstall } from '../core/install/installEpoch'

export const callsApi = {
  initiate: (calleeId: string, media: 'AUDIO' | 'VIDEO') => apiPost<CallView>('/calls', { calleeId, media }),
  current: () => apiGet<CallView | null>('/calls/current'),
  // 18 Dec: a fresh install that didn't restore a backup lists only calls from after it was installed.
  history: async (page = 0, size = 50) => { const p = await apiGet<Page<CallView>>('/calls/history', { params: { page, size } }); return { ...p, items: sinceInstall(p.items, (c) => c.createdAt) } },
  ice: () => apiGet<IceConfig>('/calls/ice-servers'),
  livekit: (callId: string) => apiGet<LiveKitAccess>(`/calls/${callId}/livekit`),
  // Group calls (LiveKit rooms; one active call per group)
  groupStart: (groupId: string, media: 'AUDIO' | 'VIDEO') => apiPost<{ call: GroupCallView; livekit: LiveKitAccess }>(`/groups/${groupId}/call`, { media }),
  groupCurrent: (groupId: string) => apiGet<GroupCallView | null>(`/groups/${groupId}/call`),
  // 5 Dec: past group calls (Calls tab, and the call cards inside a group)
  groupHistory: async (size = 100) => sinceInstall(await apiGet<GroupCallItem[]>('/group-calls/history', { params: { size } }), (c) => c.createdAt),
  groupCallsIn: async (groupId: string, size = 100) => sinceInstall(await apiGet<GroupCallItem[]>(`/groups/${groupId}/calls`, { params: { size } }), (c) => c.createdAt),
  // 5 Dec: delete calls from MY call log (1:1 and group); only my log changes
  deleteFromLog: (ids: string[]) => apiPost<{ deleted: number }>('/calls/history/delete', { ids }),
  clearLog: () => apiPost<{ deleted: number }>('/calls/history/clear', {}),
  /** 17 Dec (TC45): only the calls of one chat ("Clear chat"). Only my log changes. */
  clearLogWith: (with_: { peerId: string } | { groupId: string }) => apiPost<{ deleted: number }>('/calls/history/clear', with_),
  groupJoin: (callId: string) => apiPost<{ call: GroupCallView; livekit: LiveKitAccess }>(`/group-calls/${callId}/join`),
  groupLeave: (callId: string) => apiPost<GroupCallView>(`/group-calls/${callId}/leave`),
  groupEnd: (callId: string) => apiPost<GroupCallView>(`/group-calls/${callId}/end`),
  get: (id: string) => apiGet<CallView>(`/calls/${id}`),
  accept: (id: string) => apiPost<CallView>(`/calls/${id}/accept`),
  /** reason 'BUSY': this phone is on a normal phone call, so the caller sees "On another call". */
  decline: (id: string, reason?: 'BUSY') => apiPost<CallView>(`/calls/${id}/decline`, reason ? { reason } : undefined),
  connected: (id: string) => apiPost<CallView>(`/calls/${id}/connected`),
  end: (id: string) => apiPost<CallView>(`/calls/${id}/end`),
  /** Callee: this device is ringing (drives the caller's ringback). */
  ringing: (id: string) => apiPost<CallView>(`/calls/${id}/ringing`),
  /** My consent to have MY speech captioned/translated for the other person. */
  captionsConsent: (id: string, share: boolean) => apiPut<CallView>(`/calls/${id}/captions/consent`, { share }),
  /** Translate one finalized caption of the other person (server checks their consent). */
  translateCaption: (id: string, text: string, to: string, from?: string) =>
    apiPost<{ text: string; to: string; translated: boolean }>(`/calls/${id}/captions/translate`, { text, to, from }),
  quality: (id: string, r: QualityReport) => apiPost<void>(`/calls/${id}/quality`, r),
  signal: (id: string, kind: string, payload: string) => apiPost<void>(`/calls/${id}/signal`, { kind, payload })
}
