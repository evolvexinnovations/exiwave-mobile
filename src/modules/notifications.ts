import { apiGet, apiPatch } from '../core/http/client'
import type { NotificationPreference } from './types'

export const notificationsApi = {
  preferences: () => apiGet<NotificationPreference>('/notifications/preferences'),
  update: (body: Partial<NotificationPreference>) => apiPatch<NotificationPreference>('/notifications/preferences', body)
}
