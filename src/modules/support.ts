import { apiGet, apiPost } from '../core/http/client'

export type SupportKind = 'REPORT' | 'HELP'
export type SupportAbout = 'CHAT' | 'GROUP' | 'CIRCLE' | 'CHANNEL' | 'OTHER'
export type SupportCategory = 'SPAM' | 'HARASSMENT' | 'ILLEGAL' | 'OTHER'
export type NewSupportRequest = { kind: SupportKind; about: SupportAbout; targetId?: string; targetName?: string; category?: SupportCategory; message?: string; alsoBlock?: boolean }
export type MySupportRequest = { id: string; kind: SupportKind; about: SupportAbout; targetName: string; category: SupportCategory | null; message: string
  state: 'OPEN' | 'ANSWERED' | 'CLOSED'; reply: string | null; answeredAt: string | null; createdAt: string }

/** 23 Dec (owner): Settings → Help & support → report something or ask ExiWave for help. Answers arrive as a chat from ExiWave. */
export const supportApi = {
  send: (body: NewSupportRequest) => apiPost<MySupportRequest>('/support/requests', body),
  mine: () => apiGet<MySupportRequest[]>('/support/requests'),
}
