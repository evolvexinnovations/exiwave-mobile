import { apiGet, apiPost, apiPatch, apiDelete, apiPut, http } from '../core/http/client'
import type { GroupView, GroupMemberView, GroupInviteView, GroupRole, Page, GroupSettingsView, UpdateGroupSettings } from './types'

export const groupsApi = {
  settings: (id: string) => apiGet<GroupSettingsView>(`/groups/${id}/settings`),
  updateSettings: (id: string, body: UpdateGroupSettings) => apiPatch<GroupSettingsView>(`/groups/${id}/settings`, body),
  create: (body: { name: string; description?: string; inviteUserIds?: string[] }) => apiPost<GroupView>('/groups', body),
  mine: (page = 0, size = 50) => apiGet<Page<GroupView>>('/groups', { params: { page, size } }),
  get: (id: string) => apiGet<GroupView>(`/groups/${id}`),
  update: (id: string, body: { expectedVersion?: number; name?: string; description?: string; onlyAdminsPost?: boolean; onlyAdminsInvite?: boolean }) => apiPatch<GroupView>(`/groups/${id}`, body),
  remove: (id: string) => apiDelete<void>(`/groups/${id}`),
  members: (id: string) => apiGet<GroupMemberView[]>(`/groups/${id}/members`),
  invite: (id: string, userIds: string[]) => apiPost<{ sent: number; skipped: number }>(`/groups/${id}/invites`, { userIds }),
  myInvites: (page = 0, size = 50) => apiGet<Page<GroupInviteView>>('/groups/invites', { params: { page, size } }),
  /** 23 Dec: joined / declined / withdrawn invitations (Group settings → Group invites → Past). */
  pastInvites: (page = 0, size = 50) => apiGet<Page<GroupInviteView>>('/groups/invites', { params: { page, size, past: true } }),
  /** 23 Dec: "My contacts except…" — contacts who may not add me to groups. */
  addExceptions: () => apiGet<string[]>('/users/me/group-add-exceptions'),
  setAddExceptions: (userIds: string[]) => apiPut<string[]>('/users/me/group-add-exceptions', { userIds }),
  acceptInvite: (inviteId: string) => apiPost<GroupView>(`/groups/invites/${inviteId}/accept`),
  declineInvite: (inviteId: string) => apiPost<void>(`/groups/invites/${inviteId}/decline`),
  leave: (id: string) => apiPost<void>(`/groups/${id}/leave`),
  removeMember: (id: string, userId: string) => apiDelete<void>(`/groups/${id}/members/${userId}`),
  setRole: (id: string, userId: string, role: GroupRole) => apiPut<void>(`/groups/${id}/members/${userId}/role`, { role }),

  /** Upload/replace a group's photo (raw image bytes; type carried in Content-Type). */
  uploadAvatar: async (id: string, bytes: Uint8Array, mime: string): Promise<void> => {
    await http.put(`/groups/${id}/avatar`, bytes, { headers: { 'Content-Type': mime }, transformRequest: [(d) => d] })
  },
  deleteAvatar: (id: string) => apiDelete<void>(`/groups/${id}/avatar`),
  avatarImage: async (id: string): Promise<{ data: ArrayBuffer; mime: string }> => {
    const res = await http.get<ArrayBuffer>(`/groups/${id}/avatar`, { responseType: 'arraybuffer' })
    return { data: res.data, mime: (res.headers?.['content-type'] as string) || 'image/jpeg' }
  }
}
