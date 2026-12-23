import { apiGet, apiPost, apiDelete } from '../core/http/client'
import type { Me } from './types'

/** Translate a message / improve a draft. Text is sent only when the person taps Translate or Writing help. */
export type RewriteStyle = 'polish' | 'friendly' | 'formal' | 'shorter' | 'fix'
export const assistantTextApi = {
  translate: (text: string, targetLang: string) => apiPost<{ text: string; sourceLang: string | null }>('/assistant/translate', { text, targetLang }),
  rewrite: (text: string, style: RewriteStyle) => apiPost<{ text: string }>('/assistant/rewrite', { text, style })
}

/** Community announcement group (only admins post; every community member is in it). */
export const announcementsApi = {
  ensure: (circleId: string) => apiPost<{ groupId: string }>(`/circles/${circleId}/announcements`)
}

/** Passkeys (WebAuthn). Options/credentials are WebAuthn JSON (base64url fields). */
export type PasskeyView = { id: string; name: string; createdAt: string; lastUsedAt: string | null }
export const passkeysApi = {
  registerOptions: () => apiPost<{ challengeId: string; publicKey: Record<string, unknown> }>('/auth/passkeys/register/options'),
  register: (challengeId: string, credential: unknown, name?: string) => apiPost<PasskeyView>('/auth/passkeys/register', { challengeId, credential, name }),
  list: () => apiGet<PasskeyView[]>('/auth/passkeys'),
  remove: (id: string) => apiDelete<void>(`/auth/passkeys/${id}`),
  loginOptions: (phoneNumber?: string) => apiPost<{ challengeId: string; publicKey: Record<string, unknown> }>('/auth/passkeys/login/options', phoneNumber ? { phoneNumber } : {})
}

export type { Me }
