import { useMemo } from 'react'
import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { realtime, type RealtimeFrame } from '../../core/realtime/ws'
import type { InboundEnvelope } from '../../modules/types'
import type { ChatMessage } from '../chat/messageStore'
import { addEntries, parseGroupEvent, toMembershipEntry, type MembershipEntry } from './groupModel'

/**
 * Membership system lines for group chats ("Ravi added Sita", "Sita left", "You were removed").
 *
 * The server already sends them: every add / join / remove / leave publishes a GroupEvent, and
 * GroupEventRelay turns it into a "group-event" system envelope per told member (realtime frame type
 * "group.event" + queued for /messages/sync). Payload (base64 JSON): {groupId, event, actorId, subjectId}.
 * Who is told: member-joined / member-removed → every member; member-left → only the admins and the leaver
 * (WhatsApp's quiet exit).
 *
 * The chat screen never showed them because messageStore's onGroupEvent only looks for settings changes
 * (and bails early because the system envelope's own groupId is null — the id is only in the payload).
 * This module keeps the lines per group on the phone (persisted, capped) and turns them into ChatMessage
 * rows with body.kind === 'system' that the chat screen merges into its list (see MembershipLine.tsx).
 */
type State = {
  byGroup: Record<string, MembershipEntry[]>
  add: (entries: MembershipEntry[]) => void
  forget: (groupId: string) => void
}

export const useMembershipEvents = create<State>()(
  persist(
    (set) => ({
      byGroup: {},
      add: (entries) => set((s) => {
        if (entries.length === 0) return s
        const next = { ...s.byGroup }
        for (const e of entries) next[e.groupId] = addEntries(next[e.groupId] ?? [], [e])
        return { byGroup: next }
      }),
      forget: (groupId) => set((s) => { const next = { ...s.byGroup }; delete next[groupId.toLowerCase()]; return { byGroup: next } })
    }),
    { name: 'exiwave-membership-lines', storage: createJSONStorage(() => AsyncStorage) }
  )
)

/** File one "group-event" envelope (from /messages/sync or a realtime frame). Safe to call twice for the same envelope. */
export function ingestGroupEvent(env: Pick<InboundEnvelope, 'envelopeId' | 'ciphertext' | 'sentAt'>): void {
  const ev = parseGroupEvent(env.ciphertext)
  const entry = toMembershipEntry(env.envelopeId, env.sentAt || new Date().toISOString(), ev)
  if (entry) useMembershipEvents.getState().add([entry])
  // 8 Dec (owner): "even though it's deleted it still displaying for everyone" - this invalidation used to
  // live only in installMembershipEvents()'s LIVE-frame handler below. A member who was offline when the
  // group changed (deleted, role changed, removed...) gets the very same event later through
  // /messages/sync instead (see messageStore.ts's onGroupEvent, which calls this function directly) - that
  // path recorded the membership line but never refreshed ['groups']/['group', id], so the stale group kept
  // showing until something unrelated happened to refetch it. Do it here so both paths are covered.
  if (ev?.groupId) void import('../../core/query').then(({ queryClient }) => { void queryClient.invalidateQueries({ queryKey: ['group', ev.groupId] }); void queryClient.invalidateQueries({ queryKey: ['groups'] }) }).catch(() => {})
}

export function forgetMembershipLines(groupId: string): void {
  useMembershipEvents.getState().forget(groupId)
}

let installed = false
/** Listen for live "group.event" frames. Idempotent; AppServices should call it once at start-up. */
export function installMembershipEvents(): void {
  if (installed) return
  installed = true
  realtime.on((f: RealtimeFrame) => {
    if (f.type !== 'group.event') return
    const d = f.data as Partial<InboundEnvelope>
    if (d.contentType && d.contentType !== 'group-event') return
    // TC-355: a settings change ("only admins can send") reaches an open chat at once, not on the next 30-s
    // refresh - ingestGroupEvent() now does that invalidation itself (also covers the /messages/sync path).
    if (typeof d.envelopeId === 'string') ingestGroupEvent({ envelopeId: d.envelopeId, ciphertext: d.ciphertext ?? null, sentAt: d.sentAt ?? f.ts })
  })
}
// Not called here at load time: through the cycle realtime/ws → auth/session → messageStore → this file,
// `realtime` can still be uninitialised while this file loads (start-up crash). AppServices calls it.

export const MEMBERSHIP_ID_PREFIX = 'mbr:'

/** A membership line as a chat row (system, already read, never sent). */
export function membershipMessage(e: MembershipEntry): ChatMessage {
  return {
    id: MEMBERSHIP_ID_PREFIX + e.id, envelopeId: null, conversationKey: `group:${e.groupId}`, fromMe: false,
    senderId: e.actorId ?? e.subjectId ?? '', body: { kind: 'system', sentAt: e.at }, sentAt: e.at, state: 'read'
  }
}
export function isMembershipMessage(m: Pick<ChatMessage, 'id'>): boolean {
  return m.id.startsWith(MEMBERSHIP_ID_PREFIX)
}
export function membershipEntryOf(m: Pick<ChatMessage, 'id' | 'conversationKey'>): MembershipEntry | null {
  if (!isMembershipMessage(m)) return null
  const groupId = m.conversationKey.startsWith('group:') ? m.conversationKey.slice(6).toLowerCase() : ''
  const id = m.id.slice(MEMBERSHIP_ID_PREFIX.length)
  return useMembershipEvents.getState().byGroup[groupId]?.find((e) => e.id === id) ?? null
}

/** The membership lines of one group chat as chat rows, oldest first (merge with groupModel.mergeByTime). */
export function useMembershipMessages(conversationKey: string): ChatMessage[] {
  const groupId = conversationKey.startsWith('group:') ? conversationKey.slice(6).toLowerCase() : null
  const entries = useMembershipEvents((s) => (groupId ? s.byGroup[groupId] : undefined))
  return useMemo(() => (entries ?? []).map(membershipMessage), [entries])
}
