import { apiGet, apiPatch, apiPost, apiDelete, http } from '../core/http/client'
import type { Me, PublicProfile, PhotoVisibility } from './types'

export const usersApi = {
  me: () => apiGet<Me>('/users/me'),
  updateProfile: (body: { displayName?: string; about?: string; photoVisibility?: PhotoVisibility; languages?: string[] }) => apiPatch<Me>('/users/me', body),
  exportData: () => apiGet<Record<string, unknown>>('/users/me/export'),
  requestDeletion: () => apiPost<{ purgeAfter: string }>('/users/me/delete'),
  profile: (userId: string) => apiGet<PublicProfile>(`/contacts/profile/${userId}`),

  /** Upload/replace my profile photo (raw image bytes; type carried in Content-Type). */
  uploadAvatar: async (bytes: Uint8Array, mime: string): Promise<void> => {
    await http.put('/users/me/avatar', bytes, { headers: { 'Content-Type': mime }, transformRequest: [(d) => d] })
  },
  deleteAvatar: () => apiDelete<void>('/users/me/avatar'),

  /** Download a user's avatar bytes with their content type. */
  avatarImage: async (userId: string): Promise<{ data: ArrayBuffer; mime: string }> => {
    const res = await http.get<ArrayBuffer>(`/users/${userId}/avatar`, { responseType: 'arraybuffer' })
    const mime = (res.headers?.['content-type'] as string) || 'image/jpeg'
    return { data: res.data, mime }
  }
}
