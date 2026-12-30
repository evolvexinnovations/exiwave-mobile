import { realtime, type RealtimeFrame } from '../../core/realtime/ws'
import { queryClient } from '../../core/query'
import { useAuthStore } from '../../core/auth/authStore'

/**
 * Someone changed or removed their profile photo (server frame `profile.updated`, sent to everyone who
 * saved them and to their own devices): re-read their profile now, so the new photo shows in chats,
 * Contact Info and call screens without waiting for the 10-minute profile cache (rows 47–49, 23 Nov).
 * After a reconnect every cached profile is marked stale (refetched the next time it is shown), because
 * frames sent while offline are not replayed.
 */
let started = false
let wasConnected = false

export function handleProfileFrame(f: RealtimeFrame): void {
  if (f.type === 'profile.updated') {
    const id = typeof f.data?.userId === 'string' ? f.data.userId : null
    if (!id) return
    void queryClient.invalidateQueries({ queryKey: ['profile', id] })
    if (id === useAuthStore.getState().userId) void queryClient.invalidateQueries({ queryKey: ['me'] })
    return
  }
  if (f.type === 'realtime.connected') {
    if (wasConnected) void queryClient.invalidateQueries({ queryKey: ['profile'], refetchType: 'none' })
    wasConnected = true
  }
}

/** Start listening (idempotent). Called from PhotoAvatar's effect; safe to also call from AppServices. */
export function ensureProfileSync(): void {
  if (started) return
  started = true
  try { realtime.on(handleProfileFrame) } catch { started = false }
}
