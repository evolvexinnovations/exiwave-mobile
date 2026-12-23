import { apiGet, apiPatch, apiPut } from '../core/http/client'
import type { LastSeenVisibility, OnlineVisibility, PresenceSettingsView, PresenceView } from './types'

/** Personal presence privacy + the one endpoint that reveals someone's presence (server-enforced). */
export const presenceApi = {
  mine: () => apiGet<PresenceSettingsView>('/privacy/presence'),
  update: (body: { typingIndicators?: boolean; lastSeen?: LastSeenVisibility; online?: OnlineVisibility }) => apiPatch<PresenceSettingsView>('/privacy/presence', body),
  setExcept: (userIds: string[]) => apiPut<PresenceSettingsView>('/privacy/presence/except', { userIds }),
  of: (userId: string) => apiGet<PresenceView>(`/presence/${userId}`)
}

/** 15 Dec: every other member of a group, each filtered by that member's own presence privacy (server-side). */
export const groupPresenceApi = {
  of: (groupId: string) => apiGet<PresenceView[]>(`/groups/${groupId}/presence`)
}
