import { apiPost } from '../core/http/client'

export type ReportCategory = 'SPAM' | 'HARASSMENT' | 'ILLEGAL' | 'OTHER'
export type ReportRequest = { reportedUserId?: string; groupId?: string; statusId?: string; channelId?: string; category: ReportCategory; note?: string; alsoBlock?: boolean }

/** Abuse reports: never revealed to the reported person; reviewed by the ExiWave team. */
export const reportsApi = {
  report: (body: ReportRequest) => apiPost<{ id: string }>('/reports', body)
}
