import { apiPost, apiGet } from '../core/http/client'
import type { ParsedUpi } from './types'

export const paymentsApi = {
  parseUpi: (uri: string) => apiPost<ParsedUpi>('/payments/upi/parse', { uri }),
  capabilities: () => apiGet<Record<string, unknown>>('/payments/capabilities')
}
