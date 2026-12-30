import { apiPost, apiGet, apiPut, apiDelete } from '../core/http/client'
import type { AssistantResult, ExiCapabilityView, ImportantDateView } from './types'

export type ExiTurn = { role: 'user' | 'assistant'; content: string }

/**
 * Diagnostics only. `diagnostics` (model, raw error) is never shown to users — the assistant is always
 * just "Exi". Older servers return `model`/`lastError` at the top level; both shapes are tolerated.
 */
export type ExiStatus = {
  enabled: boolean
  lastOkAt: string | null
  lastErrorAt: string | null
  diagnostics?: { model?: string | null; lastError?: string | null } | null
  model?: string | null
  lastError?: string | null
}

/** The original request echoed back with NEEDS_CAPABILITY, to resend once the capability is on. */
export type ExiRequest = { text: string; timezone?: string; language?: string }

export interface ImportantDateBody { label: string; relation?: string | null; month: number; day: number; year?: number | null; remindDaysBefore?: number[]; timezone: string }

export const assistantApi = {
  status: () => apiGet<ExiStatus>('/assistant/status'),
  capabilities: () => apiGet<ExiCapabilityView[]>('/assistant/capabilities'),
  /**
   * `history` = the user's own recent @Exi turns (max 10) so Exi can follow the conversation; `language` = app language.
   * 8 Dec (owner): "no upload option in exi assistant" - `image`, when present, is a photo the user attached to this
   * question (base64 + its mime type); never stored server-side beyond this one request.
   */
  ask: (text: string, timezone?: string, language?: string, history?: ExiTurn[], chats?: string, image?: { base64: string; mime: string }, exchangeId?: string) =>
    // Long answers and pictures take longer than quick commands: allow up to 90 s.
    apiPost<AssistantResult>('/assistant/ask', {
      text, timezone, language, history: (history ?? []).slice(-10), ...(chats ? { chats } : {}),
      ...(image ? { imageBase64: image.base64, imageMime: image.mime } : {}),
      // 12 Dec: tags the server's history copy so "Clear this prompt" / "Clear chat" can remove exactly this exchange.
      ...(exchangeId ? { exchangeId } : {})
    }, { timeout: 90_000 }),
  /** 12 Dec: removes these exchanges (question + answer each) from the server's Exi history copy. Nothing else. */
  forgetHistory: (exchangeIds: string[]) => apiPost<{ deleted: number }>('/assistant/history/forget', { exchangeIds }),
  /** Exi pictures left for this account (e.g. 7 of 10). */
  imageQuota: () => apiGet<{ enabled: boolean; limit: number; used: number; remaining: number; period: string }>('/assistant/images/quota'),
  confirm: (confirmationId: string) => apiPost<AssistantResult>(`/assistant/confirm/${confirmationId}`),
  /** 28 Dec: today's allowances - Exi questions (e.g. 8 of 20 used) and pictures. limit 0 = no limit. */
  allowances: () => apiGet<{ available?: boolean; questions: { limit: number; used: number; remaining: number } | null; images: { enabled: boolean; limit: number; used: number; remaining: number } | null }>('/assistant/allowances'),
  dates: {
    list: () => apiGet<ImportantDateView[]>('/assistant/dates'),
    create: (body: ImportantDateBody) => apiPost<ImportantDateView>('/assistant/dates', body),
    update: (id: string, body: ImportantDateBody) => apiPut<ImportantDateView>(`/assistant/dates/${id}`, body),
    remove: (id: string) => apiDelete<unknown>(`/assistant/dates/${id}`)
  }
}
