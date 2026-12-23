import { apiGet, apiPost, apiDelete } from '../core/http/client'

/** Group voice chat (drop-in audio, contract §2). Audio only; the token may publish the microphone only. */
export type VoiceChatJoin = { room: string; token: string; url: string; startedAt: string; participants: string[] }
export type VoiceChatState = { active: boolean; startedAt?: string; participants: string[] }

export const groupVoiceChatApi = {
  /** Start (if none is running) or join the group's voice chat; returns LiveKit access. Members only. */
  join: (groupId: string) => apiPost<VoiceChatJoin>(`/groups/${groupId}/voice-chat`),
  /** Is a voice chat running in this group, and who is in it. */
  get: (groupId: string) => apiGet<VoiceChatState>(`/groups/${groupId}/voice-chat`),
  /** Leave; the server ends the voice chat when the last person leaves. */
  leave: (groupId: string) => apiDelete<void>(`/groups/${groupId}/voice-chat/me`)
}
