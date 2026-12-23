import { apiGet, apiPost, apiPatch, apiDelete, apiPut, http, unwrap } from '../core/http/client'
import { pageMembersLocally, missingEndpoint } from '../features/communities/communityModel'
import type { CircleView, CircleMemberView, CommunityGroupView, CircleMemberPage, CircleItemView, CircleRole, CircleKind, Page, Sector, CommunityVerification, VerificationRequestView, VerificationLevel, VerificationRoles, VerificationSummary, ReviewQueueItem, ReviewDetail, BadgeView, HistoryEntry, RequestStatus } from './types'

export const circlesApi = {
  /** TC-247: only the name is needed by the server; the app asks for name, description, photo and cover. */
  create: (body: CommunityDetails & { kind?: CircleKind; sector?: Sector }) => apiPost<CircleView>('/circles', body),
  search: (p: { q?: string; sector?: Sector; verified?: 'all' | 'verified' | 'unverified'; page?: number; size?: number }) =>
    apiGet<Page<CircleView>>('/circles/search', { params: { q: p.q || undefined, sector: p.sector, verified: p.verified ?? 'all', page: p.page ?? 0, size: p.size ?? 50 } }),
  /** 23 Dec: My Invitations — pending, accepted (incl. added straight away) and declined. */
  invitations: () => apiGet<CircleInvitation[]>('/circles/invitations'),
  mine: (state = 'ACTIVE', page = 0, size = 50) => apiGet<Page<CircleView>>('/circles', { params: { state, page, size } }),
  get: (id: string) => apiGet<CircleView>(`/circles/${id}`),
  update: (id: string, body: Partial<CommunityDetails> & { sector?: Sector; groupCreatePolicy?: import('./types').GroupCreatePolicy }) => apiPatch<CircleView>(`/circles/${id}`, body),
  remove: (id: string) => apiDelete<void>(`/circles/${id}`),
  members: (id: string) => apiGet<CircleMemberView[]>(`/circles/${id}/members`),
  invite: (id: string, userIds: string[]) => apiPost<{ sent: number; skipped: number }>(`/circles/${id}/invites`, { userIds }),
  accept: (id: string) => apiPost<CircleView>(`/circles/${id}/accept`),
  decline: (id: string) => apiPost<CircleView>(`/circles/${id}/decline`),
  leave: (id: string) => apiPost<void>(`/circles/${id}/leave`),
  removeMember: (id: string, userId: string) => apiDelete<void>(`/circles/${id}/members/${userId}`),
  setRole: (id: string, userId: string, role: CircleRole) => apiPut<void>(`/circles/${id}/members/${userId}/role`, null, { params: { role } }),
  items: (id: string, type?: string, page = 0, size = 50) => apiGet<Page<CircleItemView>>(`/circles/${id}/items`, { params: { type, page, size } }),
  createItem: (id: string, body: { type: 'UPDATE' | 'TASK' | 'EVENT'; title: string; body?: string; startsAt?: string; endsAt?: string; dueAt?: string; assignedTo?: string }) => apiPost<CircleItemView>(`/circles/${id}/items`, body),
  updateItem: (id: string, itemId: string, body: Partial<{ title: string; body: string; startsAt: string; endsAt: string; dueAt: string; assignedTo: string; completed: boolean }>) => apiPatch<CircleItemView>(`/circles/${id}/items/${itemId}`, body),
  deleteItem: (id: string, itemId: string) => apiDelete<void>(`/circles/${id}/items/${itemId}`),

  // ---- TC-247
  /** Members tab: search + pages. `fullList` false = an ordinary member sees only the people who run it. */
  memberPage: async (id: string, q: string, page = 0, size = 30): Promise<CircleMemberPage> => {
    try {
      return await apiGet<CircleMemberPage>(`/circles/${id}/members/page`, { params: { q: q || undefined, page, size } })
    } catch (e) {
      // An older server has only the full list: search and page it here (phone, 1 Dec).
      if (!missingEndpoint((e as { status?: number | null }).status)) throw e
      return pageMembersLocally(await apiGet<CircleMemberView[]>(`/circles/${id}/members`), q, page, size)
    }
  },
  groups: (id: string) => apiGet<CommunityGroupView[]>(`/circles/${id}/groups`),
  newGroup: (id: string, body: { name: string; description?: string }) => apiPost<CommunityGroupView>(`/circles/${id}/groups/new`, body),
  joinGroup: (id: string, groupId: string) => apiPost<CommunityGroupView>(`/circles/${id}/groups/${groupId}/join`),
  removeGroup: (id: string, groupId: string) => apiDelete<void>(`/circles/${id}/groups/${groupId}`),
  announcements: (id: string, page = 0, size = 50) => apiGet<Page<CircleItemView>>(`/circles/${id}/items`, { params: { type: 'ANNOUNCEMENT', page, size } }),
  postAnnouncement: (id: string, body: { title: string; body?: string }) => apiPost<CircleItemView>(`/circles/${id}/items`, { type: 'ANNOUNCEMENT', ...body }),
  editAnnouncement: (id: string, itemId: string, body: Partial<{ title: string; body: string; pinned: boolean }>) => apiPatch<CircleItemView>(`/circles/${id}/items/${itemId}`, body),
  /** Profile image (avatar) or cover banner, raw JPEG bytes, with upload progress. */
  async setImage(id: string, kind: 'avatar' | 'cover', bytes: Uint8Array, mime = 'image/jpeg', onProgress?: (f: number) => void): Promise<string> {
    const res = await http.put<{ data: { updatedAt: string } }>(`/circles/${id}/image/${kind}`, bytes, {
      headers: { 'Content-Type': mime }, transformRequest: [(d) => d], timeout: 120_000,
      onUploadProgress: (e) => { if (onProgress && e.total) onProgress(Math.min(1, e.loaded / e.total)) }
    })
    onProgress?.(1)
    return unwrap(res.data).updatedAt
  },
  removeImage: (id: string, kind: 'avatar' | 'cover') => apiDelete<void>(`/circles/${id}/image/${kind}`),
  async image(id: string, kind: 'avatar' | 'cover'): Promise<{ data: ArrayBuffer; mime: string }> {
    const res = await http.get<ArrayBuffer>(`/circles/${id}/image/${kind}`, { responseType: 'arraybuffer' })
    return { data: res.data, mime: (res.headers?.['content-type'] as string) || 'image/jpeg' }
  },
  async groupAvatar(id: string, groupId: string): Promise<{ data: ArrayBuffer; mime: string }> {
    const res = await http.get<ArrayBuffer>(`/circles/${id}/groups/${groupId}/avatar`, { responseType: 'arraybuffer' })
    return { data: res.data, mime: (res.headers?.['content-type'] as string) || 'image/jpeg' }
  }
}

/** Fields a community owner/admin edits (create and the About tab). */
export type CommunityDetails = { name: string; description?: string; category?: string; website?: string; info?: string; rules?: string }

export type NewVerificationRequest = { requestedLevel: VerificationLevel; orgName: string; orgType: string; relationship: string; contactEmail?: string; contactPhone?: string; website?: string; note?: string; declaration: boolean }

/** Community managers' side of verification. The server decides every status; the app only asks. */
export const verificationApi = {
  community: (circleId: string) => apiGet<CommunityVerification>(`/circles/${circleId}/verification`),
  /** Work-email verification: sends a 6-digit code to an official address (personal mailboxes are refused). */
  emailStart: (circleId: string, email: string, orgName: string) =>
    apiPost<{ sentTo: string; expiresAt: string; domain: string }>(`/circles/${circleId}/verification/email`, { email, orgName }),
  emailConfirm: (circleId: string, code: string) => apiPost<CommunityVerification>(`/circles/${circleId}/verification/email/confirm`, { code }),
  start: (circleId: string, body: NewVerificationRequest) => apiPost<VerificationRequestView>(`/circles/${circleId}/verification/requests`, body),
  async addEvidence(requestId: string, fileName: string, type: string, bytes: Uint8Array): Promise<VerificationRequestView> {
    const res = await http.put<{ data: VerificationRequestView }>(`/verification/requests/${requestId}/evidence`, bytes, {
      params: { fileName, type }, headers: { 'Content-Type': 'application/octet-stream' }, transformRequest: [(d) => d], timeout: 120_000
    })
    return unwrap(res.data)
  },
  removeEvidence: (requestId: string, evidenceId: string) => apiDelete<VerificationRequestView>(`/verification/requests/${requestId}/evidence/${evidenceId}`),
  async evidence(requestId: string, evidenceId: string): Promise<ArrayBuffer> {
    const res = await http.get<ArrayBuffer>(`/verification/requests/${requestId}/evidence/${evidenceId}`, { responseType: 'arraybuffer' })
    return res.data
  },
  submit: (requestId: string) => apiPost<VerificationRequestView>(`/verification/requests/${requestId}/submit`),
  respond: (requestId: string, message: string) => apiPost<VerificationRequestView>(`/verification/requests/${requestId}/respond`, { message }),
  withdraw: (requestId: string) => apiPost<VerificationRequestView>(`/verification/requests/${requestId}/withdraw`),
  roles: () => apiGet<VerificationRoles>('/verification/roles')
}

/** Reviewer side (the server checks the reviewer role on every call). */
export const reviewApi = {
  summary: () => apiGet<VerificationSummary>('/admin/verification/summary'),
  queue: (p: { status?: RequestStatus; sector?: Sector; q?: string; from?: string; to?: string; page?: number }) =>
    apiGet<Page<ReviewQueueItem>>('/admin/verification/requests', { params: { status: p.status, sector: p.sector, q: p.q || undefined, from: p.from, to: p.to, page: p.page ?? 0, size: 30 } }),
  detail: (id: string) => apiGet<ReviewDetail>(`/admin/verification/requests/${id}`),
  approve: (id: string, body: { level: VerificationLevel; orgName?: string; reason: string; notes?: string; validDays?: number }) => apiPost<ReviewDetail>(`/admin/verification/requests/${id}/approve`, body),
  reject: (id: string, body: { reason: string; notes?: string }) => apiPost<ReviewDetail>(`/admin/verification/requests/${id}/reject`, body),
  requestInfo: (id: string, body: { message: string; notes?: string }) => apiPost<ReviewDetail>(`/admin/verification/requests/${id}/request-info`, body),
  communityAction: (circleId: string, action: 'suspend' | 'reinstate' | 'revoke' | 'reconfirm', reason: string) => apiPost<BadgeView>(`/admin/verification/communities/${circleId}/${action}`, { reason }),
  history: (circleId: string) => apiGet<HistoryEntry[]>(`/admin/verification/communities/${circleId}/history`)
}

export type CircleInvitation = { circleId: string; circleName: string; inviterId: string; inviterName: string; state: 'PENDING' | 'ACCEPTED' | 'DECLINED'; invitedAt: string; decidedAt: string | null; avatarUpdatedAt: string | null; memberCount: number }
