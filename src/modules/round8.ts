import { apiPost } from '../core/http/client'
import type { SummaryItem } from '../features/chat/round8Model'

/**
 * "Summarise unread" (contract §1). Only the unread messages are sent, and only when the person taps
 * Summarise. ≤200 items and ≤20,000 characters (built by buildSummaryInput). 409 = not available now.
 */
export const summarizeApi = {
  summarize: (messages: SummaryItem[], lang?: string) => apiPost<{ summary: string }>('/assistant/summarize', { messages, ...(lang ? { lang } : {}) })
}
