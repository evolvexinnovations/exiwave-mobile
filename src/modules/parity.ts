import { apiGet, apiPost, apiPatch, apiPut, apiDelete } from '../core/http/client'
import type { GroupView, Me, Visibility } from './types'

export type InviteLink = { groupId: string; token: string; url: string; createdAt: string }
export type GroupPreview = { id: string; name: string; description: string; memberCount: number; avatarUpdatedAt: string | null; joinApproval: boolean; alreadyMember: boolean; requestPending: boolean }
export type JoinResult = { status: 'JOINED' | 'REQUESTED'; group: GroupView | null }
export type JoinRequest = { userId: string; displayName: string; requestedAt: string }

/** Group invite links and "approve new members" requests. */
export const groupLinksApi = {
  link: (groupId: string) => apiGet<InviteLink>(`/groups/${groupId}/invite-link`),
  reset: (groupId: string) => apiPost<InviteLink>(`/groups/${groupId}/invite-link/reset`),
  preview: (token: string) => apiGet<GroupPreview>(`/groups/join/${encodeURIComponent(token)}`),
  join: (token: string) => apiPost<JoinResult>(`/groups/join/${encodeURIComponent(token)}`),
  cancelRequest: (token: string) => apiDelete<void>(`/groups/join/${encodeURIComponent(token)}/request`),
  requests: (groupId: string) => apiGet<JoinRequest[]>(`/groups/${groupId}/join-requests`),
  approve: (groupId: string, userId: string) => apiPost<void>(`/groups/${groupId}/join-requests/${userId}/approve`),
  reject: (groupId: string, userId: string) => apiPost<void>(`/groups/${groupId}/join-requests/${userId}/reject`)
}

/** Two-step verification settings (signed in). */
export const twoStepApi = {
  set: (pin: string) => apiPut<void>('/auth/two-step', { pin }),
  /** 21 Dec (tester row 21): off needs the current PIN. */
  disable: (pin: string) => apiPost<void>('/auth/two-step/off', { pin }),
  /** 21 Dec (tester row 22): Forgot PIN — a code to the registered number, then a new PIN or off. */
  recoverRequest: () => apiPost<{ maskedNumber: string; codeLength: number; expiresInSeconds: number; resendAfterSeconds: number; delivered: boolean }>('/auth/two-step/recover/request'),
  recover: (code: string, newPin?: string) => apiPost<void>('/auth/two-step/recover', newPin ? { code, newPin } : { code }),
  check: (pin: string) => apiPost<{ ok: boolean }>('/auth/two-step/check', { pin }),
  // 22 Dec (owner, decision 3 = B): the recovery email.
  /** Your recovery email, one waiting for its code, and whether the server can send email. */
  email: () => apiGet<TwoStepEmailState>('/auth/two-step/email'),
  /** Add or change: emails a code to the new address. */
  requestEmail: (email: string) => apiPost<TwoStepEmailSent>('/auth/two-step/email/request', { email }),
  verifyEmail: (code: string) => apiPost<TwoStepEmailState>('/auth/two-step/email/verify', { code }),
  removeEmail: () => apiDelete<void>('/auth/two-step/email'),
  /** Forgot PIN (signed in): the code by email instead of SMS; finish with recover(code, newPin?). */
  recoverEmailRequest: () => apiPost<TwoStepEmailSent>('/auth/two-step/recover/email/request')
}

export type TwoStepEmailState = { email?: string | null; pendingEmail?: string | null; available: boolean }
export type TwoStepEmailSent = { maskedEmail: string; codeLength: number; expiresInSeconds: number; resendAfterSeconds: number; delivered: boolean }

/** "Who can add me to groups" and "Who can see my About". */
export const privacyExtraApi = {
  update: (body: { groupAddVisibility?: Visibility; aboutVisibility?: Visibility; phoneVisibility?: Visibility }) => apiPatch<Me>('/users/me', body)
}

export { inviteTokenFrom } from '../features/chat/formatting'
