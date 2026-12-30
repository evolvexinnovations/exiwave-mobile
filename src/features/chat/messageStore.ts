import { create } from 'zustand'
import { useWallpaperStore, saveWallpaperBytes, sharedWallpaperFrom, type Wallpaper } from './wallpaper'
import { lkNow } from '../../core/i18n/extra/look1221'
import { unreadableToAskAgain } from './askAgainModel'
import { nextTimedRetry } from './sendRetry'
import { nextNetworkRetry, staleFailed } from './sendRetryNet'
import { ingestGroupEvent } from '../groups/membershipEvents'
import { parseGroupEvent } from '../groups/groupModel'
import { AppState } from 'react-native'
import { messagingApi } from '../../modules/messaging'
import { transfersApi } from '../../modules/transfers'
import { persistMessages, loadAllMessages, clearPersistedConversation, deletePersistedMessages } from './persistence'
import { useChatPrefs, linkPreviewsOn } from './chatPrefs'
import { applyEventPatch, applyRsvp, isRsvpResponse, wireEvent, type EventBody, type RsvpResponse } from './events'
import { shouldSweep, shouldApplyDefaultTimer } from './round8Model'
import { CHAT_TIMER, parseTimerEvent, timerLineId, serverLacksTimers } from './disappearModel'
import { timerEvent, timerSystem, timerPreviewKey, timerText, fillLine, mentionWire, privacyRefusal } from './r1123Model'
import { rChat23Now } from '../../core/i18n/extra/r1123Chat'
import { envelopeCodec, newClientMessageId, type MessageBody, type BusinessItem } from '../../core/crypto/envelope'
import { mediaKindOf, previewKindOf } from './mediaKind'
import { richPreview, uniqueChoices, type LocationPayload, type ContactPayload, type PollPayload } from './richKinds'
import { applyLiveUpdate } from './liveLocationModel'
import { sealForUsers, forgetDevices, refreshKeys, E2EE_MARKER } from './secureSend'
import { businessPreview } from '../business/businessKinds'
import { saveLocal, saveLocalFromFile } from './localMedia'
import { serveMediaRequest } from './mediaHandoff'
import { MEDIA_REQUEST, MEDIA_REPLY, parseMediaRequest } from './mediaHandoffModel'
import { sealMediaAsync, openMediaBytesAsync, sealFileAsync, SEALED_NAME, SEALED_TYPE } from './mediaCrypto'
import { File, Paths } from 'expo-file-system'
import { tNow } from '../../core/i18n'
import { fxcNow } from '../../core/i18n/extra/fixesChat'
import { r8Now } from '../../core/i18n/extra/round8chat'
import { openFrom, diagnoseOpen } from '../../core/crypto/e2ee'
import { useKeyWatch, checkSenderIdentity } from './keyWatch'
import { getReceiverKeys, ensureKeys } from '../../core/crypto/keystore'
import { groupsApi } from '../../modules/groups'
import { scheduledApi } from '../../modules/scheduled'
import { useScheduledStore } from './scheduledStore'
import type { LocalScheduled } from './scheduledModel'
import { realtime } from '../../core/realtime/ws'
import { useAuthStore } from '../../core/auth/authStore'
import { selfChatState } from './selfTicks'
import { notifyIncoming, clearNotificationsFor, setUnreadBadge, previewOf, notifyReactions, dismissPushedFor, type ReactionNotice } from './notifier'
import { recordReactions } from '../home/reactionActivity'
import { removeKeepingPlace, restoreInPlace, undoWindow, type Removed } from './deleteUndoModel'
import type { ReactionEvent } from '../home/listModel'
import type { InboundEnvelope, SyncResponse } from '../../modules/types'
import { applyResync, noteEnvelopes, pendingGaps } from './convSeq'
import { queryClient } from '../../core/query'
import { callsApi } from '../../modules/calls'
import { callTargetOfKey } from './callTarget'
import { type Receipts } from './receipts'
import { applyReceiptItems, forwardState, keepPending, receiptItemOf, type ReceiptItem } from '../../core/realtime/receiptApply'
import { READ_SELF, parseReadSelf, applyReadElsewhere } from '../../core/realtime/readSelf'
import { UserFacingError, isNetworkFailure } from '../../shared/errors'
import { OFFICIAL_ACCOUNT_ID, officialMediaUrl } from '../official/officialAccount'

/**
 * Client-side message store. The backend is a transport (opaque envelopes, bounded queue), so the
 * client holds the conversation view: it pulls /messages/sync, decodes each envelope, files it under
 * a conversation key, acks DELIVERED immediately and READ for the open thread. Sent messages are
 * added optimistically. This store is in-memory; a production build would persist it (SQLite).
 *
 * Message interactions (reply, forward, react, edit, delete) ride on the same opaque transport:
 *  - reply / forward context is embedded in the message body (replyTo / forwarded).
 *  - reactions, edits and deletes are sent as separate envelopes with a 'reaction'|'edit'|'delete'
 *    content type and a `target` clientMessageId in the body; the client applies them to the target
 *    message and never renders them as their own bubble. The backend stays oblivious.
 */
export interface ChatMessage {
  id: string                 // clientMessageId
  envelopeId: string | null
  conversationKey: string    // `direct:<peerUserId>` or `group:<groupId>`
  fromMe: boolean
  senderId: string
  body: MessageBody
  sentAt: string
  state: 'sending' | 'sent' | 'delivered' | 'read' | 'failed'
  /** 30 Dec: failed only for lack of a connection — shown with a clock (no "Tap to retry"); it goes out by itself. */
  waitingNet?: boolean
  reactions?: Record<string, string>  // userId -> emoji
  /** Pinned in the chat for everyone (WhatsApp-style); the time it was pinned. */
  pinnedAt?: string
  edited?: boolean
  deleted?: boolean
  undecryptable?: boolean    // reached this device but couldn't be decrypted (sender had no keys for us)
  localUri?: string          // sender-side local preview for an attachment (not sent/persisted)
  /** Own group messages: per-member receipts, only what the group's settings and each member's privacy let the server report. */
  receipts?: Receipts
  /** Keep in chat: never removed by the disappearing-message sweep (synced via a 'keep' control). */
  kept?: boolean
  /** TC-258: when this message disappears, decided by the server when it accepted it (null/absent = never). */
  disappearAt?: string | null
}

/** 21 Dec: files this big are sent from disk (sealed + uploaded natively), never read into memory whole. */
export const LARGE_FILE_BYTES = 2 * 1024 * 1024

export interface AttachmentInput {
  /** Empty when `fileUri` is given (large files stay on disk). */
  bytes: Uint8Array
  /** 21 Dec: a large file sent straight from disk (file:// URI); `bytes` is then empty. */
  fileUri?: string
  fileName: string
  mimeType: string
  size: number
  caption?: string
  localUri?: string
  sticker?: boolean
  width?: number
  height?: number
  durationMs?: number
  /** Re-sent from another chat (shows the "Forwarded" label). */
  forwarded?: boolean
  forwardScore?: number
  /** View once: the receiver can open it a single time. */
  viewOnce?: boolean
  /** Voice notes: 28 waveform bars (0–31). */
  waveform?: number[]
  /** Round instant video (contract §7). */
  videoNote?: boolean
}

export type Conversation = {
  key: string
  kind: 'direct' | 'group'
  peerId: string            // userId for direct, groupId for group
  lastMessage: ChatMessage | null
  unread: number
}

export type SendOpts = {
  replyTo?: { id: string; text: string; author?: string }; forwarded?: boolean; sticker?: boolean
  forwardScore?: number; forwardOrigin?: string; mentions?: string[]; mentionLabels?: string[]; mentionAll?: boolean; link?: MessageBody['link']
}
/** Optional body fields shared by every send path (only what's set goes on the wire). */
function extraOf(o?: { forwarded?: boolean; forwardScore?: number; forwardOrigin?: string; mentions?: string[]; mentionLabels?: string[]; mentionAll?: boolean; link?: MessageBody['link']; viewOnce?: boolean }): Partial<MessageBody> {
  if (!o) return {}
  return {
    ...(o.forwarded ? { forwarded: true } : {}),
    ...(o.forwarded && o.forwardScore && o.forwardScore > 1 ? { forwardScore: Math.min(o.forwardScore, 255) } : {}),
    ...(o.forwarded && o.forwardOrigin && /^[0-9a-f-]{36}$/i.test(o.forwardOrigin) ? { forwardOrigin: o.forwardOrigin } : {}),
    ...(o.mentions && o.mentions.length ? { mentions: o.mentions.slice(0, 256), ...(o.mentionLabels?.length ? { mentionLabels: o.mentionLabels.slice(0, 256).map((l) => l.slice(0, 80)) } : {}) } : {}),
    ...(o.mentionAll ? { mentionAll: true } : {}),
    ...(o.link?.url && linkPreviewsOn() ? { link: o.link } : {}),
    ...(o.viewOnce ? { viewOnce: true } : {})
  }
}

const directKey = (userId: string) => `direct:${userId}`
const groupKey = (groupId: string) => `group:${groupId}`
const CONTROL_TYPES = new Set(['reaction', 'edit', 'delete', 'timer', 'vote', 'resend', 'pin', 'liveloc', 'rsvp', 'event-update', 'keep', 'chatprivacy'])
type ControlType = 'reaction' | 'edit' | 'delete' | 'timer' | 'vote' | 'resend' | 'pin' | 'liveloc' | 'rsvp' | 'event-update' | 'keep' | 'chatprivacy' | 'wallpaper'
// Undecryptable messages we already asked the sender to re-send (one request per message per session).
const resendRequested = new Set<string>()
// How many times we honoured a re-send request per message (cap: a broken peer can't make us loop).
const resendServed = new Map<string, number>()

/**
 * One-line description of a message for the chat list, notifications, reply quotes and forwards.
 * Rich kinds get an emoji summary ("📍 Location", "👤 Contact: Name", "📊 Poll: question").
 */
export function describeMessage(m: Pick<ChatMessage, 'body' | 'deleted' | 'undecryptable'>, fallbacks: { deleted: string; undecryptable: string; attachment: string; sticker?: string; gif?: string; photo?: string; video?: string; voice?: string; document?: string }): string {
  if (m.deleted) return fallbacks.deleted
  if (m.undecryptable) return fallbacks.undecryptable
  const rich = richPreview(m.body) ?? businessPreview(m.body)
  if (rich) return rich
  // 28 Dec (tester row 9): a sticker / GIF says so in the Chats and Groups lists, never "Attachment".
  const media = mediaKindOf(m.body)
  if (media === 'sticker' && fallbacks.sticker) return fallbacks.sticker
  if (media === 'gif' && fallbacks.gif) return fallbacks.gif
  // 28 Dec (mockup): a photo / video / voice message / document without a caption says which (caption wins).
  if (!m.body.text && m.body.transferId) {
    const k = previewKindOf(m.body)
    const word = k === 'photo' ? fallbacks.photo : k === 'video' ? fallbacks.video : k === 'voice' ? fallbacks.voice : k === 'document' ? fallbacks.document : undefined
    if (word) return word
  }
  return m.body.text || (m.body.transferId ? fallbacks.attachment : '')
}

export { mediaKindOf, previewKindOf }

/** When a message self-destructs (ms epoch), or null if it doesn't. Timer runs from when it was sent. */
export function expiresAtOf(m: ChatMessage): number | null {
  const ttl = m.body.ttlSeconds
  if (!ttl || ttl <= 0) return null
  return Date.parse(m.sentAt) + ttl * 1000
}

function parseKey(key: string): { kind: 'direct' | 'group'; id: string } {
  const [kind, id] = key.split(':') as ['direct' | 'group', string]
  return { kind, id }
}

/** The Undo offer shown after "Delete for me" (TC-234). One at a time: a new deletion finishes the previous one. */
export type DeleteUndo = { token: number; key: string; count: number; until: number; windowMs: number }

interface MessageState {
  byConversation: Record<string, ChatMessage[]>
  /**
   * 3 Dec: schedule a text for later. Encrypted here exactly like a normal send (body.sentAt = the chosen time);
   * the server keeps only the sealed request and sends it then. This phone keeps the text (scheduledStore).
   */
  scheduleMessage: (key: string, text: string, sendAt: Date, opts?: SendOpts) => Promise<LocalScheduled>
  /** The server sent it: show it in the chat as my message (the sending phone gets no copy of its own). */
  placeScheduledSent: (local: LocalScheduled, envelopeId: string) => void
  /** Send a scheduled message from this phone now (needs-phone, failed, or "send now"); same clientMessageId, so never twice. */
  sendScheduledNow: (local: LocalScheduled) => Promise<string>
  /** Messages just deleted for me that can still come back (snackbar). */
  deleteUndo: DeleteUndo | null
  /** Delete for me WITH Undo: hidden at once, kept for the Undo window, then deleted on this phone only. */
  hideForMe: (key: string, ids: string[], windowMs?: number) => number
  /** Undo: the same messages back in their places (no duplicates). False when it's too late. */
  undoHide: (token: number) => boolean
  /** End the Undo window now (snackbar dismissed, app going to the background). */
  finalizeHides: () => void
  openKey: string | null
  hydrated: boolean
  /** 28 Dec (tester row 11): saved messages have been read AND the first server sync since launch ran — until then a
   *  chat that looks empty may just not be loaded yet (spinner, not "No messages yet"). */
  loaded: boolean
  hydrate: () => Promise<void>
  reset: () => void
  setOpen: (key: string | null) => void
  /** Close `key` only if it is still the open chat (switching chats must not close the new one). */
  closeChat: (key: string) => void
  sync: () => Promise<void>
  sendDirect: (peerUserId: string, text: string, opts?: SendOpts) => Promise<void>
  /** Business chats: answer a menu / button / product list with the tapped option (shown as its label). */
  sendSelect: (peerUserId: string, option: { id: string; label: string }, token?: string) => Promise<void>
  /** "Ask about this" from a business's Shop: the question goes to the business team with the product attached. */
  sendAsk: (peerUserId: string, item: BusinessItem, question: string) => Promise<void>
  sendGroup: (groupId: string, text: string, opts?: SendOpts) => Promise<void>
  sendAttachment: (key: string, input: AttachmentInput) => Promise<void>
  /** Rich kinds: a pin, a contact card, a poll. All ride inside the E2E body like text. */
  sendLocation: (key: string, loc: LocationPayload, opts?: SendOpts) => Promise<void>
  /** Start sharing live location: sends the first fix and returns the message id updates refer to. */
  sendLiveLocation: (key: string, loc: LocationPayload, minutes: number) => Promise<string | null>
  /** A new live position (or stop) for `target`, end-to-end encrypted like any control. */
  liveLocationUpdate: (key: string, target: string, upd: NonNullable<MessageBody['liveloc']>) => Promise<void>
  sendContactCard: (key: string, card: ContactPayload, opts?: SendOpts) => Promise<void>
  sendPoll: (key: string, poll: PollPayload, opts?: SendOpts) => Promise<void>
  /** Cast (or change, or retract with []) this user's vote on a poll in this chat. */
  vote: (key: string, pollId: string, choices: number[]) => Promise<void>
  react: (key: string, targetId: string, emoji: string) => Promise<void>
  /** Pin / unpin a message for everyone in the chat. */
  pinMessage: (key: string, targetId: string, on: boolean) => Promise<void>
  editMessage: (key: string, targetId: string, text: string) => Promise<void>
  deleteMessage: (key: string, targetId: string) => Promise<void>
  /** Remove a message from THIS phone only (the other people keep it). */
  deleteForMe: (key: string, targetId: string) => void
  retryMessage: (key: string, id: string) => Promise<void>
  /** `force`: also when the app isn't on screen (a notification's "Mark as read"). */
  markRead: (key: string, force?: boolean) => void
  /** Events (contract §4): send one; returns the new message id. */
  sendEvent: (key: string, event: EventBody) => Promise<string>
  /** Answer an event (latest answer wins). */
  rsvpEvent: (key: string, messageId: string, response: RsvpResponse) => Promise<void>
  /** Creator only: change or cancel an event. */
  updateEvent: (key: string, messageId: string, patch: Partial<Omit<EventBody, 'id' | 'rsvps'>>) => Promise<void>
  /** Advanced chat privacy on/off for everyone in the chat (contract §5). */
  setChatPrivacy: (key: string, on: boolean) => Promise<void>
  /** 21 Dec (tester row 18): give the other person the same wallpaper for this one-to-one chat. */
  shareWallpaper: (key: string, w: Wallpaper) => Promise<void>
  /** Keep (or stop keeping) a message in a disappearing chat (contract §6). */
  keepMessage: (key: string, messageId: string, kept: boolean) => Promise<void>
  /** Clear chat: removes this conversation's history from this phone (the other side keeps theirs). */
  clearConversation: (key: string) => Promise<void>
  /** Set the disappearing timer for a chat (0 = off) and tell the other side. */
  setDisappearing: (key: string, ttlSeconds: number) => Promise<void>
  /** Remove messages whose disappearing timer has elapsed (memory + disk). */
  sweepExpired: () => void
  conversations: () => Conversation[]
  messagesFor: (key: string) => ChatMessage[]
  unreadTotal: () => number
}

function stateRank(s: ChatMessage['state']): number {
  return { sending: 0, failed: 0, sent: 1, delivered: 2, read: 3 }[s]
}

// Derived views are memoized on the immutable `byConversation` (and openKey) reference so that
// selecting them from the store returns a STABLE array across renders. Returning a freshly built
// array from a Zustand selector makes useSyncExternalStore see a changed snapshot every render,
// which throws "Maximum update depth exceeded".
let convCache: { bc: Record<string, ChatMessage[]>; ok: string | null; out: Conversation[] } | null = null
let msgCache: { bc: Record<string, ChatMessage[]>; map: Map<string, ChatMessage[]> } | null = null

/**
 * 28 Dec (owner: "if a user lost his/her messages and it shows waiting for this message it looks so messy").
 * A message this phone can't decrypt (yet) is not shown - no "Waiting for this message" bubble, no chat-list preview,
 * no unread count, no notification. It stays stored: the sender's phone is asked for a fresh copy (on arrival and each
 * time the chat opens), and when that copy comes it appears in its place like any message. One that never becomes
 * readable (e.g. sent before a reinstall without backup) simply never shows - like WhatsApp after a restore.
 */
export function shownInChat(m: Pick<ChatMessage, 'undecryptable'>): boolean {
  return !m.undecryptable
}

function selectConversations(byConversation: Record<string, ChatMessage[]>, openKey: string | null): Conversation[] {
  return Object.entries(byConversation)
    .map(([key, msgs]): Conversation => {
      // 28 Dec: a message this phone can't read yet isn't shown anywhere (see shownInChat).
      const sorted = msgs.filter(shownInChat).sort((a, b) => a.sentAt.localeCompare(b.sentAt))
      const last = sorted[sorted.length - 1] ?? null
      const unread = key === openKey ? 0 : sorted.filter((m) => !m.fromMe && m.state === 'delivered').length
      const [kind, peerId] = key.split(':') as ['direct' | 'group', string]
      return { key, kind, peerId, lastMessage: last, unread }
    })
    .filter((c) => c.lastMessage && c.peerId)
    .sort((a, b) => (b.lastMessage?.sentAt ?? '').localeCompare(a.lastMessage?.sentAt ?? ''))
}

type Control = { key: string; op: 'reaction' | 'edit' | 'delete' | 'vote' | 'pin' | 'liveloc' | 'rsvp' | 'event-update' | 'keep'; from: string; body: MessageBody; envelopeId?: string }

// ---- Delete for me + Undo (TC-234): what is waiting to be deleted for good on this phone.
let undoSeq = 0
const pendingHides = new Map<number, { key: string; removed: Removed<ChatMessage>[]; timer: ReturnType<typeof setTimeout> }>()
/** The window ended: delete the hidden messages from this phone's storage (never from the server or for others). */
function finalizeHide(token: number) {
  const p = pendingHides.get(token)
  if (!p) return
  clearTimeout(p.timer)
  pendingHides.delete(token)
  void deletePersistedMessages(p.removed.map((r) => r.msg.id)).catch(() => {})
  useMessageStore.setState((s) => (s.deleteUndo?.token === token ? { deleteUndo: null } : s))
}
let hideAppStateWatched = false
/** If the app goes to the background (or is about to be closed) during the window, the deletion is made final. */
function watchAppStateForHides() {
  if (hideAppStateWatched) return
  hideAppStateWatched = true
  AppState.addEventListener('change', (st) => { if (st !== 'active' && pendingHides.size) useMessageStore.getState().finalizeHides() })
}

export const useMessageStore = create<MessageState>((set, get) => ({
  byConversation: {},
  deleteUndo: null,
  openKey: null,
  hydrated: false,
  loaded: false,

  async hydrate() {
    if (get().hydrated) return
    set({ hydrated: true })
    try {
      const data = await loadAllMessages()
      // 15 Dec: an older app filed the official ExiWave announcements (plain, server-written) as unreadable
      // "Waiting for this message" bubbles. They can never be opened (ExiWave has no device to resend from):
      // drop them for good. Current builds read announcements directly.
      const officialKey = directKey(OFFICIAL_ACCOUNT_ID)
      const stuck = (data[officialKey] ?? []).filter((m) => m.undecryptable)
      if (stuck.length) {
        data[officialKey] = (data[officialKey] ?? []).filter((m) => !m.undecryptable)
        void deletePersistedMessages(stuck.map((m) => m.id)).catch(() => {})
      }
      hydrating = true
      set((s) => {
        const merged: Record<string, ChatMessage[]> = { ...data }
        for (const k of Object.keys(s.byConversation)) {
          merged[k] = merge(data[k] ?? [], s.byConversation[k])
        }
        return { byConversation: merged }
      })
      hydrating = false
      retryPendingReceipts()
      // TC-258: anything whose time ran out while the app was closed goes before the chat is shown.
      get().sweepExpired()
    } catch { hydrating = false }
    savedRead = true
    markLoaded()
  },

  reset() {
    // Signing out: nothing waits for Undo any more (the local store is being cleared anyway).
    for (const p of pendingHides.values()) clearTimeout(p.timer)
    pendingHides.clear()
    savedRead = false; firstSyncDone = false; staleScheduled = false; if (loadedCap) clearTimeout(loadedCap); loadedCap = null
    set({ byConversation: {}, openKey: null, hydrated: false, loaded: false, deleteUndo: null })
  },

  setOpen(key) {
    set({ openKey: key })
    if (key) { get().markRead(key); void clearNotificationsFor(key); askAgainForUnreadable(get().byConversation[key] ?? []) }
    setUnreadBadge(get().unreadTotal())
  },

  closeChat(key) {
    if (get().openKey === key) get().setOpen(null)
  },

  async sync() {
    // One sync at a time: overlapping runs (socket nudge + foreground + push) would fetch the same
    // un-acked page twice and file/notify it twice.
    if (syncRunning) { syncAgain = true; return syncRunning }
    // 29 Dec: once per sign-in, shortly after the first sync, settle own messages still marked "failed".
    if (!staleScheduled) { staleScheduled = true; setTimeout(() => { void retryStaleFailed() }, 8000) }
    syncRunning = (async () => {
      try {
        do { syncAgain = false; await syncOnce() } while (syncAgain)
      } finally { syncRunning = null; firstSyncDone = true; markLoaded() }
    })()
    return syncRunning
  },

  async sendDirect(peerUserId, text, opts) {
    const key = directKey(peerUserId)
    applyDefaultTimer(key)
    const cid = newClientMessageId()
    const body: MessageBody = { text, sentAt: new Date().toISOString(), to: peerUserId, ...(opts?.replyTo ? { replyTo: opts.replyTo } : {}), ...extraOf(opts), ...(opts?.sticker ? { sticker: true } : {}), ...ttlFor(key) }
    const myId = useAuthStore.getState().userId ?? 'me'
    optimistic(set, key, { id: cid, envelopeId: null, conversationKey: key, fromMe: true, senderId: myId, body, sentAt: body.sentAt, state: 'sending' })
    try {
      // Always fetch the recipient's CURRENT keys — if they published keys after our last send (e.g.
      // just installed/opened the app), a stale cache would encrypt to nothing and they'd never read it.
      forgetDevices(peerUserId)
      // Encrypt to every published device of the recipient (and our own other devices). The message is
      // marked 'sent' only once the backend accepts it; it becomes 'delivered' when the recipient acks.
      const deviceCiphertexts = await sealForUsers([peerUserId, myId], JSON.stringify(body))
      const res = await messagingApi.sendDirect({ recipientUserId: peerUserId, clientMessageId: cid, contentType: 'text', ciphertext: E2EE_MARKER, deviceCiphertexts })
      updateMsg(set, key, cid, { envelopeId: res.envelopeId, state: 'sent', ...(res.disappearAt ? { disappearAt: res.disappearAt } : {}) })
    } catch (e) {
      updateMsg(set, key, cid, { state: 'failed' })
      noteFailure(key, cid, e)
      throw e instanceof Error ? e : new Error('Message not sent')
    }
  },

  async scheduleMessage(key, text, sendAt, opts) {
    const { kind, id } = parseKey(key)
    applyDefaultTimer(key)
    const cid = newClientMessageId()
    const sentAt = sendAt.toISOString()
    const body: MessageBody = { text, sentAt, ...(kind === 'direct' ? { to: id } : {}), ...(opts?.replyTo ? { replyTo: opts.replyTo } : {}), ...extraOf(opts), ...ttlFor(key) }
    const myId = useAuthStore.getState().userId ?? 'me'
    if (kind === 'direct') forgetDevices(id)
    const users = kind === 'direct' ? [id, myId] : [...(await groupsApi.members(id)).map((m) => m.userId), myId]
    const deviceCiphertexts = await sealForUsers(users, JSON.stringify(body))
    const sealed = { clientMessageId: cid, contentType: 'text', ciphertext: E2EE_MARKER, deviceCiphertexts }
    const v = await scheduledApi.schedule(sentAt, kind === 'direct'
      ? { direct: { ...sealed, recipientUserId: id } }
      : { group: { ...sealed, groupId: id, ...mentionWire(opts) } })
    const local: LocalScheduled = { id: v.id, cid, key, body: body as LocalScheduled['body'], sendAt: v.sendAt, createdAt: v.createdAt, status: v.status, reason: null }
    useScheduledStore.getState().add(local)
    return local
  },

  placeScheduledSent(local, envelopeId) {
    const key = local.key
    const exists = (get().byConversation[key] ?? []).some((m) => m.id === local.cid)
    if (exists) updateMsg(set, key, local.cid, { envelopeId, state: 'sent' })
    else {
      const myId = useAuthStore.getState().userId ?? 'me'
      const body = local.body as unknown as MessageBody
      optimistic(set, key, { id: local.cid, envelopeId, conversationKey: key, fromMe: true, senderId: myId, body, sentAt: body.sentAt, state: 'sent' })
      updateMsg(set, key, local.cid, { state: 'sent' })
    }
  },

  async sendScheduledNow(local) {
    const key = local.key
    const { kind, id } = parseKey(key)
    const myId = useAuthStore.getState().userId ?? 'me'
    const body = { ...(local.body as unknown as MessageBody), sentAt: new Date().toISOString() }
    const exists = (get().byConversation[key] ?? []).some((m) => m.id === local.cid)
    if (exists) updateMsg(set, key, local.cid, { state: 'sending', body } as Partial<ChatMessage>)
    else optimistic(set, key, { id: local.cid, envelopeId: null, conversationKey: key, fromMe: true, senderId: myId, body, sentAt: body.sentAt, state: 'sending' })
    try {
      if (kind === 'direct') forgetDevices(id)
      const users = kind === 'direct' ? [id, myId] : [...(await groupsApi.members(id)).map((m) => m.userId), myId]
      const deviceCiphertexts = await sealForUsers(users, JSON.stringify(body))
      const res = kind === 'direct'
        ? await messagingApi.sendDirect({ recipientUserId: id, clientMessageId: local.cid, contentType: 'text', ciphertext: E2EE_MARKER, deviceCiphertexts })
        : await messagingApi.sendGroup({ groupId: id, clientMessageId: local.cid, contentType: 'text', ciphertext: E2EE_MARKER, deviceCiphertexts, ...mentionWire(body) })
      updateMsg(set, key, local.cid, { envelopeId: res.envelopeId, state: 'sent', ...(res.disappearAt ? { disappearAt: res.disappearAt } : {}) })
      return res.envelopeId
    } catch (e) {
      updateMsg(set, key, local.cid, { state: 'failed' })
      throw e instanceof Error ? e : new Error('Message not sent')
    }
  },

  async sendSelect(peerUserId, option, token) {
    const key = directKey(peerUserId)
    const cid = newClientMessageId()
    const label = option.label.slice(0, 200)
    const body: MessageBody = { kind: 'bselect', text: label, bselect: { id: option.id, ...(token ? { token } : {}) }, sentAt: new Date().toISOString(), to: peerUserId }
    const myId = useAuthStore.getState().userId ?? 'me'
    optimistic(set, key, { id: cid, envelopeId: null, conversationKey: key, fromMe: true, senderId: myId, body, sentAt: body.sentAt, state: 'sending' })
    try {
      const deviceCiphertexts = await sealForUsers([peerUserId, myId], JSON.stringify(body))
      const res = await messagingApi.sendDirect({ recipientUserId: peerUserId, clientMessageId: cid, contentType: 'text', ciphertext: E2EE_MARKER, deviceCiphertexts })
      updateMsg(set, key, cid, { envelopeId: res.envelopeId, state: 'sent', ...(res.disappearAt ? { disappearAt: res.disappearAt } : {}) })
    } catch (e) {
      updateMsg(set, key, cid, { state: 'failed' })
      noteFailure(key, cid, e)
      throw e instanceof Error ? e : new Error('Message not sent')
    }
  },

  async sendAsk(peerUserId, item, question) {
    const key = directKey(peerUserId)
    const cid = newClientMessageId()
    const shown: BusinessItem = { id: item.id, name: item.name.slice(0, 120), ...(item.price ? { price: item.price } : {}), ...(item.currency ? { currency: item.currency } : {}),
      ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}), ...(item.availability ? { availability: item.availability } : {}) }
    const body: MessageBody = { kind: 'bask', text: question.trim().slice(0, 1000), bask: { id: item.id, item: shown }, sentAt: new Date().toISOString(), to: peerUserId }
    const myId = useAuthStore.getState().userId ?? 'me'
    optimistic(set, key, { id: cid, envelopeId: null, conversationKey: key, fromMe: true, senderId: myId, body, sentAt: body.sentAt, state: 'sending' })
    try {
      const deviceCiphertexts = await sealForUsers([peerUserId, myId], JSON.stringify(body))
      const res = await messagingApi.sendDirect({ recipientUserId: peerUserId, clientMessageId: cid, contentType: 'text', ciphertext: E2EE_MARKER, deviceCiphertexts })
      updateMsg(set, key, cid, { envelopeId: res.envelopeId, state: 'sent', ...(res.disappearAt ? { disappearAt: res.disappearAt } : {}) })
    } catch (e) {
      updateMsg(set, key, cid, { state: 'failed' })
      noteFailure(key, cid, e)
      throw e instanceof Error ? e : new Error('Message not sent')
    }
  },

  async sendGroup(groupId, text, opts) {
    const key = groupKey(groupId)
    applyDefaultTimer(key)
    const cid = newClientMessageId()
    const body: MessageBody = { text, sentAt: new Date().toISOString(), ...(opts?.replyTo ? { replyTo: opts.replyTo } : {}), ...extraOf(opts), ...(opts?.sticker ? { sticker: true } : {}), ...ttlFor(key) }
    const myId = useAuthStore.getState().userId ?? 'me'
    optimistic(set, key, { id: cid, envelopeId: null, conversationKey: key, fromMe: true, senderId: myId, body, sentAt: body.sentAt, state: 'sending' })
    try {
      const members = await groupsApi.members(groupId)
      const deviceCiphertexts = await sealForUsers([...members.map((m) => m.userId), myId], JSON.stringify(body))
      // @mentions: only the member ids (never text) go next to the encrypted message, so the server can send
      // the mentioned members (or everyone, for @All) a "mention" push.
      const req: Parameters<typeof messagingApi.sendGroup>[0] & ReturnType<typeof mentionWire> = { groupId, clientMessageId: cid, contentType: 'text', ciphertext: E2EE_MARKER, deviceCiphertexts, ...mentionWire(opts) }
      const res = await messagingApi.sendGroup(req)
      updateMsg(set, key, cid, { envelopeId: res.envelopeId, state: 'sent', ...(res.disappearAt ? { disappearAt: res.disappearAt } : {}) })
    } catch (e) {
      updateMsg(set, key, cid, { state: 'failed' })
      noteFailure(key, cid, e)
      throw e instanceof Error ? e : new Error('Message not sent')
    }
  },

  async sendAttachment(key, input) {
    applyDefaultTimer(key)
    const { kind, id } = parseKey(key)
    const cid = newClientMessageId()
    const myId = useAuthStore.getState().userId ?? 'me'
    const sentAt = new Date().toISOString()
    const metaBody: MessageBody = { text: input.caption, fileName: input.fileName, mimeType: input.mimeType, size: input.size, width: input.width, height: input.height, durationMs: input.durationMs, ...(input.waveform?.length ? { waveform: input.waveform } : {}), sentAt, ...(kind === 'direct' ? { to: id } : {}), ...(input.sticker ? { sticker: true } : {}), ...(input.videoNote ? { videoNote: true } : {}), ...extraOf(input), ...ttlFor(key) }
    optimistic(set, key, { id: cid, envelopeId: null, conversationKey: key, fromMe: true, senderId: myId, body: metaBody, sentAt, state: 'sending', localUri: input.localUri })
    pendingUploads.set(cid, input)
    await uploadAndSend(set, key, cid, metaBody, input)
  },

  async sendLocation(key, loc, opts) {
    const location: LocationPayload = { lat: loc.lat, lng: loc.lng, ...(loc.accuracy != null ? { accuracy: Math.round(loc.accuracy) } : {}), ...(loc.label ? { label: loc.label.slice(0, 160) } : {}) }
    await sendRich(set, key, { kind: 'location', location }, opts)
  },

  async sendLiveLocation(key, loc, minutes) {
    const until = new Date(Date.now() + minutes * 60_000).toISOString()
    const location: LocationPayload = { lat: loc.lat, lng: loc.lng, ...(loc.accuracy != null ? { accuracy: Math.round(loc.accuracy) } : {}), live: { until, seq: 0 } }
    const before = new Set((get().byConversation[key] ?? []).map((m) => m.id))
    await sendRich(set, key, { kind: 'location', location })
    const mine = (get().byConversation[key] ?? []).filter((m) => m.fromMe && !before.has(m.id) && m.body.location?.live)
    return mine.length ? mine[mine.length - 1].id : null
  },

  async liveLocationUpdate(key, target, upd) {
    const myId = useAuthStore.getState().userId ?? 'me'
    set((s) => ({ byConversation: applyControls(s.byConversation, [{ key, op: 'liveloc', from: myId, body: { target, liveloc: upd, sentAt: upd.at } }]) }))
    await sendControl(key, 'liveloc', { target, liveloc: upd, sentAt: upd.at })
  },

  async sendContactCard(key, card, opts) {
    const contact: ContactPayload = { name: card.name.trim().slice(0, 120), phones: card.phones.filter(Boolean).slice(0, 10), ...(card.emails?.length ? { emails: card.emails.filter(Boolean).slice(0, 5) } : {}), ...(card.org?.trim() ? { org: card.org.trim().slice(0, 120) } : {}) }
    await sendRich(set, key, { kind: 'contact', contact }, opts)
  },

  async sendPoll(key, poll, opts) {
    // Never send the local `votes` aggregate; recipients fold their own from 'vote' controls.
    const { votes: _votes, ...clean } = poll
    await sendRich(set, key, { kind: 'poll', poll: clean }, opts)
  },

  async vote(key, pollId, choices) {
    const myId = useAuthStore.getState().userId ?? 'me'
    const target = (get().byConversation[key] ?? []).find((m) => m.id === pollId)
    if (!target?.body.poll) return
    const clean = uniqueChoices(choices, target.body.poll.options.length, target.body.poll.multi)
    const before = snapshot(get, key, pollId)
    set((s) => ({ byConversation: applyControls(s.byConversation, [{ key, op: 'vote', from: myId, body: { target: pollId, choices: clean, sentAt: '' } }]) }))
    try { await sendControl(key, 'vote', { target: pollId, choices: clean, sentAt: new Date().toISOString() }) } catch (e) { restore(set, key, before); throw e }
  },

  async retryMessage(key, id) {
    const msg = (get().byConversation[key] ?? []).find((m) => m.id === id)
    if (!msg || msg.state !== 'failed') return
    const { kind, id: peer } = parseKey(key)
    const myId = useAuthStore.getState().userId ?? 'me'
    // An attachment that failed before its upload finished has no transferId: sending its body as is
    // would deliver an empty bubble. Upload it again (bytes kept from the first try, else the local copy).
    if (msg.body.fileName && !msg.body.transferId) {
      const input = pendingUploads.get(id) ?? inputFromLocal(msg)
      if (!input) throw new Error(fxcNow('fxc.retryGone'))
      pendingUploads.set(id, input)
      updateMsg(set, key, id, { state: 'sending' })
      await uploadAndSend(set, key, id, msg.body, input)
      return
    }
    const contentType = msg.body.transferId ? 'media' : 'text'
    updateMsg(set, key, id, { state: 'sending' })
    try {
      const recipients = kind === 'group' ? [...(await groupsApi.members(peer)).map((m) => m.userId), myId] : [peer, myId]
      const wire: MessageBody = msg.body.poll?.votes ? { ...msg.body, poll: { ...msg.body.poll, votes: undefined } } : msg.body.event ? { ...msg.body, event: wireEvent(msg.body.event) } : msg.body
      const deviceCiphertexts = await sealForUsers(recipients, JSON.stringify(wire))
      // Same clientMessageId → the backend dedupes, so a retry never creates a duplicate.
      const res = kind === 'group'
        ? await messagingApi.sendGroup({ groupId: peer, clientMessageId: msg.id, contentType, ciphertext: E2EE_MARKER, deviceCiphertexts })
        : await messagingApi.sendDirect({ recipientUserId: peer, clientMessageId: msg.id, contentType, ciphertext: E2EE_MARKER, deviceCiphertexts })
      updateMsg(set, key, id, { envelopeId: res.envelopeId, state: 'sent', ...(res.disappearAt ? { disappearAt: res.disappearAt } : {}) })
    } catch (e) {
      updateMsg(set, key, id, { state: 'failed' })
      noteFailure(key, id, e)
      throw e instanceof Error ? e : new Error('Message not sent')
    }
  },

  async react(key, targetId, emoji) {
    const myId = useAuthStore.getState().userId ?? 'me'
    const target = (get().byConversation[key] ?? []).find((m) => m.id === targetId)
    const remove = !!target?.reactions && target.reactions[myId] === emoji
    const before = snapshot(get, key, targetId)
    set((s) => ({ byConversation: applyControls(s.byConversation, [{ key, op: 'reaction', from: myId, body: { target: targetId, emoji, remove, sentAt: '' } }]) }))
    // The chat list shows "You reacted 👍 to “…”" until a newer message (WhatsApp).
    if (target) recordReactions([{ key, from: myId, emoji, remove, targetId, targetFromMe: target.fromMe, targetText: previewOf(target), at: new Date().toISOString() }], myId)
    try { await sendControl(key, 'reaction', { target: targetId, emoji, remove, sentAt: new Date().toISOString() }) } catch (e) { restore(set, key, before); throw e }
  },

  async pinMessage(key, targetId, on) {
    const myId = useAuthStore.getState().userId ?? 'me'
    const before = snapshot(get, key, targetId)
    const at = new Date().toISOString()
    set((s) => ({ byConversation: applyControls(s.byConversation, [{ key, op: 'pin', from: myId, body: { target: targetId, remove: !on, sentAt: at } }]) }))
    try { await sendControl(key, 'pin', { target: targetId, remove: !on, sentAt: at }) } catch (e) { restore(set, key, before); throw e }
  },

  async editMessage(key, targetId, text) {
    const myId = useAuthStore.getState().userId ?? 'me'
    const before = snapshot(get, key, targetId)
    set((s) => ({ byConversation: applyControls(s.byConversation, [{ key, op: 'edit', from: myId, body: { target: targetId, text, sentAt: '' } }]) }))
    try { await sendControl(key, 'edit', { target: targetId, text, sentAt: new Date().toISOString() }) } catch (e) { restore(set, key, before); throw e }
  },

  async deleteMessage(key, targetId) {
    const myId = useAuthStore.getState().userId ?? 'me'
    const before = snapshot(get, key, targetId)
    set((s) => ({ byConversation: applyControls(s.byConversation, [{ key, op: 'delete', from: myId, body: { target: targetId, sentAt: '' } }]) }))
    try { await sendControl(key, 'delete', { target: targetId, sentAt: new Date().toISOString() }) } catch (e) { restore(set, key, before); throw e }
  },

  hideForMe(key, ids, windowMs) {
    get().finalizeHides() // one Undo at a time
    const list = get().byConversation[key]
    const unique = [...new Set(ids)]
    if (!list || unique.length === 0) return 0
    const { kept, removed } = removeKeepingPlace(list, unique)
    if (removed.length === 0) return 0
    const token = ++undoSeq
    const ms = undoWindow(windowMs)
    pendingHides.set(token, { key, removed, timer: setTimeout(() => finalizeHide(token), ms) })
    watchAppStateForHides()
    set((s) => ({ byConversation: { ...s.byConversation, [key]: kept }, deleteUndo: { token, key, count: removed.length, until: Date.now() + ms, windowMs: ms } }))
    return token
  },

  undoHide(token) {
    const p = pendingHides.get(token)
    if (!p) return false
    clearTimeout(p.timer)
    pendingHides.delete(token)
    set((s) => ({
      byConversation: { ...s.byConversation, [p.key]: restoreInPlace(s.byConversation[p.key] ?? [], p.removed) },
      deleteUndo: s.deleteUndo?.token === token ? null : s.deleteUndo
    }))
    return true
  },

  finalizeHides() {
    for (const token of [...pendingHides.keys()]) finalizeHide(token)
  },

  deleteForMe(key, targetId) {
    set((s) => {
      const list = s.byConversation[key]
      if (!list) return s
      return { byConversation: { ...s.byConversation, [key]: list.filter((m) => m.id !== targetId) } }
    })
    void deletePersistedMessages([targetId]).catch(() => {})
  },

  async setDisappearing(key, ttlSeconds) {
    const prev = useChatPrefs.getState().disappearing[key] ?? 0
    if (!timerEvent(prev, ttlSeconds)) return
    const myId = useAuthStore.getState().userId ?? 'me'
    // TC-258: the server decides. It stores the timer, stamps every later message with its disappear time, and
    // tells everyone in the chat (dated event). The line appears only once the server has accepted the change.
    const { kind, id } = parseKey(key)
    try {
      const v = await messagingApi.setDisappearing(kind === 'group' ? { groupId: id, ttlSeconds } : { peerId: id, ttlSeconds })
      const at = v.changedAt ?? new Date().toISOString()
      useChatPrefs.getState().setDisappearing(key, v.ttlSeconds)
      set((s) => ({ byConversation: { ...s.byConversation, [key]: merge(s.byConversation[key] ?? [], [timerLine(timerLineId(myId, v.ttlSeconds, at), key, myId, true, prev, v.ttlSeconds, at)]) } }))
      // Older ExiWave apps only understand the encrypted timer message: send it too (newer apps ignore it).
      void sendControl(key, 'timer', { target: '-', ttlSeconds: v.ttlSeconds, sentAt: at, serverManaged: true } as never, newClientMessageId()).catch(() => {})
      return
    } catch (e) {
      if (!serverLacksTimers(e)) throw e // a real refusal or no connection: nothing changes, no event is shown
    }
    // Older server without disappearing timers: the phones agree between themselves, as before.
    // Both sides must agree: if the other side can't be told, put this phone's timer back too, so
    // one person's messages don't vanish while the other's stay.
    const at = new Date().toISOString()
    // "You turned on disappearing messages." here; the other phones draw "<name> turned on…" from the same control.
    const lineId = newClientMessageId()
    useChatPrefs.getState().setDisappearing(key, ttlSeconds)
    set((s) => ({ byConversation: { ...s.byConversation, [key]: merge(s.byConversation[key] ?? [], [timerLine(lineId, key, myId, true, prev, ttlSeconds, at)]) } }))
    try { await sendControl(key, 'timer', { target: '-', ttlSeconds, sentAt: at }, lineId) }
    catch (e) { useChatPrefs.getState().setDisappearing(key, prev); get().deleteForMe(key, lineId); throw e }
  },

  sweepExpired() {
    const now = Date.now()
    const gone: string[] = []
    const goneEnvelopes: string[] = []
    set((s) => {
      let next = s.byConversation
      for (const [k, arr] of Object.entries(s.byConversation)) {
        const keep = arr.filter((m) => { if (shouldSweep(m, now)) { gone.push(m.id); if (m.envelopeId) goneEnvelopes.push(m.envelopeId); return false } return true })
        if (keep.length !== arr.length) { if (next === s.byConversation) next = { ...next }; next[k] = keep }
      }
      return next === s.byConversation ? s : { byConversation: next }
    })
    if (gone.length) void deletePersistedMessages(gone)
    // A notification must not keep showing a message that has disappeared.
    if (goneEnvelopes.length) void dismissPushedFor(goneEnvelopes)
  },

  async clearConversation(key) {
    // 29 Dec (tester row 74): clearing a chat also hides its call cards (every place that clears a chat comes here).
    try { (require('./clearedCalls') as typeof import('./clearedCalls')).useClearedCalls.getState().markCleared(key) } catch { /* tests */ } // eslint-disable-line @typescript-eslint/no-require-imports
    set((s) => { const next = { ...s.byConversation }; delete next[key]; return { byConversation: next } })
    await clearPersistedConversation(key)
    setUnreadBadge(get().unreadTotal())
    // 17 Dec (tester TC45): the chat's call cards (and those calls in the Calls tab) go too.
    const target = callTargetOfKey(key)
    if (target) {
      try { await callsApi.clearLogWith(target) } catch { /* offline: the cards come back until next time */ }
      void queryClient.invalidateQueries({ queryKey: ['calls'] })
    }
  },

  markRead(key, force) {
    if (!force && !appActive()) return
    set((s) => {
      const msgs = s.byConversation[key]
      if (!msgs) return s
      // 30 Dec (owner: Circles still showed "1" after reading): the unread count counts every delivered message from
      // others, but only those with an envelope can be acknowledged. Lines made on this phone (group/circle events)
      // have none, so they stayed unread for ever. They are marked read here too (nothing to tell the server).
      const toRead = msgs.filter((m) => !m.fromMe && m.state === 'delivered')
      if (toRead.length === 0) return s
      const acks = toRead.filter((m) => m.envelopeId).map((m) => ({ envelopeId: m.envelopeId!, state: 'READ' as const }))
      if (acks.length) {
        realtime.ack(acks)
        void messagingApi.ack(acks).catch(() => {})
      }
      return { byConversation: { ...s.byConversation, [key]: msgs.map((m) => (toRead.includes(m) ? { ...m, state: 'read' as const } : m)) } }
    })
  },

  async sendEvent(key, event) {
    const cid = newClientMessageId()
    await sendRich(set, key, { kind: 'event', event: wireEvent(event) }, undefined, cid)
    onEventsChanged([{ key, id: cid }]) // the creator counts as going: plan their reminders
    return cid
  },

  async rsvpEvent(key, messageId, response) {
    const myId = useAuthStore.getState().userId ?? 'me'
    const target = (get().byConversation[key] ?? []).find((m) => m.id === messageId)
    if (!target?.body.event || !isRsvpResponse(response)) return
    const before = snapshot(get, key, messageId)
    const body: MessageBody = { target: messageId, eventId: target.body.event.id, response, sentAt: new Date().toISOString() }
    set((s) => ({ byConversation: applyControls(s.byConversation, [{ key, op: 'rsvp', from: myId, body }]) }))
    try { await sendControl(key, 'rsvp', body) } catch (e) { restore(set, key, before); throw e }
    onEventsChanged([{ key, id: messageId }])
  },

  async updateEvent(key, messageId, patch) {
    const myId = useAuthStore.getState().userId ?? 'me'
    const target = (get().byConversation[key] ?? []).find((m) => m.id === messageId)
    if (!target?.body.event || !target.fromMe) return
    const before = snapshot(get, key, messageId)
    const body: MessageBody = { target: messageId, eventId: target.body.event.id, patch, sentAt: new Date().toISOString() }
    set((s) => ({ byConversation: applyControls(s.byConversation, [{ key, op: 'event-update', from: myId, body }]) }))
    try { await sendControl(key, 'event-update', body) } catch (e) { restore(set, key, before); throw e }
    onEventsChanged([{ key, id: messageId }])
  },

  async setChatPrivacy(key, on) {
    const myId = useAuthStore.getState().userId ?? 'me'
    const prefs = useChatPrefs.getState()
    const prev = prefs.advancedPrivacy.includes(key)
    const at = new Date().toISOString()
    const lineId = newClientMessageId()
    prefs.setAdvancedPrivacy(key, on)
    set((s) => ({ byConversation: { ...s.byConversation, [key]: merge(s.byConversation[key] ?? [], [systemLine(lineId, key, myId, true, on, at)]) } }))
    try { await sendControl(key, 'chatprivacy', { on, sentAt: at }, lineId) }
    catch (e) {
      useChatPrefs.getState().setAdvancedPrivacy(key, prev)
      get().deleteForMe(key, lineId)
      throw e
    }
  },

  async shareWallpaper(key, w) {
    const { kind, id } = parseKey(key)
    if (kind !== 'direct') return
    const myId = useAuthStore.getState().userId ?? 'me'
    let payload: Record<string, unknown>
    if (w.kind === 'photo') {
      // The photo goes like an attachment: sealed on this phone, only ciphertext on the relay, key inside the message.
      const bytes = await new File(w.uri).bytes()
      const sealed = await sealMediaAsync(bytes)
      const created = await transfersApi.create({ recipientUserId: id, fileName: SEALED_NAME, contentType: SEALED_TYPE, size: sealed.cipher.length })
      await transfersApi.upload(created.id, sealed.cipher)
      const { uri: _local, ...rest } = w
      payload = { ...rest, transferId: created.id, mediaKey: sealed.mediaKey, mediaNonce: sealed.mediaNonce }
    } else payload = { ...w }
    const at = new Date().toISOString()
    const lineId = newClientMessageId()
    set((s) => ({ byConversation: { ...s.byConversation, [key]: merge(s.byConversation[key] ?? [], [wallpaperLine(lineId, key, myId, true, at)]) } }))
    try { await sendControl(key, 'wallpaper', { wallpaper: payload, sentAt: at }, lineId) }
    catch (e) { get().deleteForMe(key, lineId); throw e }
  },

  async keepMessage(key, messageId, kept) {
    const myId = useAuthStore.getState().userId ?? 'me'
    const before = snapshot(get, key, messageId)
    const body: MessageBody = { target: messageId, kept, sentAt: new Date().toISOString() }
    set((s) => ({ byConversation: applyControls(s.byConversation, [{ key, op: 'keep', from: myId, body }]) }))
    try { await sendControl(key, 'keep', body) } catch (e) { restore(set, key, before); throw e }
  },

  conversations() {
    const { byConversation, openKey } = get()
    if (convCache && convCache.bc === byConversation && convCache.ok === openKey) return convCache.out
    const out = selectConversations(byConversation, openKey)
    convCache = { bc: byConversation, ok: openKey, out }
    return out
  },

  messagesFor(key) {
    const bc = get().byConversation
    if (!msgCache || msgCache.bc !== bc) msgCache = { bc, map: new Map<string, ChatMessage[]>() }
    let out = msgCache.map.get(key)
    if (!out) {
      out = (bc[key] ?? []).filter(shownInChat).sort((a, b) => a.sentAt.localeCompare(b.sentAt))
      msgCache.map.set(key, out)
    }
    return out
  },

  unreadTotal() {
    return get().conversations().reduce((n, c) => n + c.unread, 0)
  }
}))

/**
 * 30 Dec (owner: "even if i see all the messages still showing as 1 2 etc on app icon"): the icon number was only
 * updated at a few moments (opening a chat, after a sync), so reading messages any other way — new messages read in an
 * open chat, a circle's announcements, a chat read on another device — left the old number. Now it follows every
 * change to the messages (once per moment, not per message).
 */
let badgeTimer: ReturnType<typeof setTimeout> | null = null
useMessageStore.subscribe((s, prev) => {
  if (s.byConversation === prev.byConversation && s.openKey === prev.openKey) return
  if (badgeTimer) return
  badgeTimer = setTimeout(() => {
    badgeTimer = null
    setUnreadBadge(useMessageStore.getState().unreadTotal())
  }, 300)
})

export { directKey, groupKey }

// Mirror the in-memory store to SQLite. `hydrating` suppresses the write that the hydrate() load
// itself triggers (those rows are already on disk). Every other change persists the conversations
// whose message arrays changed identity.
let hydrating = false
useMessageStore.subscribe((state, prev) => {
  if (hydrating || state.byConversation === prev.byConversation) return
  const changed: ChatMessage[] = []
  for (const k of Object.keys(state.byConversation)) {
    if (state.byConversation[k] !== prev.byConversation[k]) changed.push(...state.byConversation[k])
  }
  if (changed.length) void persistMessages(changed).catch(() => {})
})

// Coming back to the app with a chat on screen: what arrived meanwhile is now actually seen.
try {
  AppState.addEventListener('change', (st) => {
    const k = useMessageStore.getState().openKey
    if (st === 'active' && k) { useMessageStore.getState().markRead(k); void clearNotificationsFor(k) }
  })
} catch { /* not available in tests */ }

let keyRetry: ReturnType<typeof setTimeout> | null = null
function scheduleKeyRetry() {
  if (keyRetry) return
  keyRetry = setTimeout(() => { keyRetry = null; void useMessageStore.getState().sync?.().catch(() => {}) }, 3000)
}

/** Save synced messages, trying twice more if the local store is busy. False = still not saved. */
async function saveWithRetry(msgs: ChatMessage[]): Promise<boolean> {
  for (const wait of [0, 400, 1500]) {
    if (wait) await new Promise((r) => setTimeout(r, wait))
    try { await persistMessages(msgs); return true } catch { /* try again */ }
  }
  return false
}

// 28 Dec (tester row 11): see `loaded`. A failed first sync (offline) still counts, so the spinner never sticks;
// a 6 s cap covers a sync that hangs.
let savedRead = false
let firstSyncDone = false
let staleScheduled = false
let loadedCap: ReturnType<typeof setTimeout> | null = null
function markLoaded() {
  if (!loadedCap) loadedCap = setTimeout(() => { if (!useMessageStore.getState().loaded) useMessageStore.setState({ loaded: true }) }, 6000)
  if (savedRead && firstSyncDone && !useMessageStore.getState().loaded) useMessageStore.setState({ loaded: true })
}
let syncRunning: Promise<void> | null = null
let syncAgain = false
type Ack = { envelopeId: string; state: 'DELIVERED' | 'PERSISTED' | 'READ' }
const MAX_SYNC_PAGES = 50 // 5,000 envelopes: the server's per-device queue cap

/** Is the app on screen? A chat only counts as "being read" while the user can see it. */
function appActive(): boolean {
  try { return AppState.currentState === 'active' } catch { return true }
}

/**
 * Pull, decode and file everything pending for this device. Each page is acknowledged before the
 * next is fetched (the server keeps returning un-acked items, so acking at the very end looped on the
 * first page once >100 were pending). Messages are acked PERSISTED once saved on the phone — DELIVERED
 * alone keeps them pending server-side, so every sync re-sent them (re-notifying, and filling the
 * 5,000 queue until new messages were dropped). The socket still gets DELIVERED for instant ticks.
 */
/**
 * 23 Dec (delivery reliability): where syncOnce's pages come from. First the device's queue (/messages/sync) until
 * it's empty; then, if message numbers jumped in any chat (a message that should be here never arrived), up to five
 * chats are asked again (/messages/resync) and only what's new on this phone is passed on. Returns null when done.
 */
function syncPager(): { next: () => Promise<SyncResponse | null> } {
  let queueDone = false
  let gapsLeft: { key: string; after: number }[] | null = null
  return {
    async next() {
      if (!queueDone) {
        const res = await messagingApi.sync(100)
        if (res.envelopes.length === 0 || !res.hasMore) queueDone = true
        noteEnvelopes(res.envelopes)
        if (res.envelopes.length) return res
      }
      if (gapsLeft === null) gapsLeft = pendingGaps(5)
      const g = gapsLeft.shift()
      if (!g) return null
      try {
        const r = await messagingApi.resync(g.key, g.after)
        const fresh = applyResync(g.key, r)
        const last = Math.max(g.after, ...r.envelopes.map((e) => e.convSeq ?? 0))
        if (r.hasMore && last > g.after) gapsLeft.unshift({ key: g.key, after: last })
        return { envelopes: fresh, hasMore: true }
      } catch {
        return { envelopes: [], hasMore: true } // try this gap again on the next sync
      }
    }
  }
}

async function syncOnce(): Promise<void> {
  const set = useMessageStore.setState as unknown as (fn: (s: MessageState) => Partial<MessageState>) => void
  const get = useMessageStore.getState
  const myId = useAuthStore.getState().userId
  const rkeys = myId ? await getReceiverKeys(myId) : null
  // 5 Dec (owner): "some text doesn't show even after the internet is back". If this phone's own keys can't be
  // read right now (secure storage briefly unavailable at start-up / unlock), opening would fail for EVERY
  // message and they'd be acknowledged as unreadable — lost. Leave them on the server and try again shortly.
  if (myId && !rkeys) { scheduleKeyRetry(); return }
  const allAdditions: Record<string, ChatMessage[]> = {}
  const pager = syncPager()
  for (let page = 0; page < MAX_SYNC_PAGES; page++) {
    let saveFailed = false
    const res = await pager.next()
    if (!res) break
    if (res.envelopes.length === 0) continue
    const acks: Ack[] = []
    const additions: Record<string, ChatMessage[]> = {}
    const controls: Control[] = []
    const systemLines: Record<string, ChatMessage[]> = {}
    const receipts: InboundEnvelope[] = []
    // official.retract (10 Dec, "I should also able to delete that announcement" - AppAdminService.deleteAnnouncement):
    // matched by announcementId, not by message id (see the content-type handler below for why).
    const retractedAnnouncementIds: string[] = []
    // Announcements from before announcementId existed: matched by sender + post time instead.
    const retractedLegacy: { senderId: string; at: number }[] = []
    const retractedMessageIds: string[] = []
    const readElsewhere: string[] = []
    // Envelopes from others that are never a chat message (timer, edit, delete, …): if the server
    // already showed its generic "New message" banner for one, it is taken down after the sync.
    const quiet: string[] = []
    const visible = appActive()
    // Nothing on the server needs keeping once we've handled (or deliberately dropped) an envelope.
    const done = (env: InboundEnvelope) => acks.push({ envelopeId: env.envelopeId, state: 'PERSISTED' })
    // Senders whose keys were looked up again this round (see the sender-identity check below).
    const refreshedKeys = new Set<string>()
    for (const env of res.envelopes) {
      // Server metadata (receipts, group events) and empty envelopes must be acknowledged too.
      if (env.contentType === 'receipt') { receipts.push(env); done(env); continue }
      // My saved names, sent by my phone for ExiWave Web: nothing for a phone to show.
      if (env.contentType === 'phonebook') { done(env); continue }
      // Read on my other device (e.g. ExiWave Web): clear the unread here too.
      if (env.contentType === READ_SELF) { if (env.ciphertext) { try { readElsewhere.push(...parseReadSelf(decodeReceipt(env.ciphertext))) } catch { /* malformed */ } } done(env); continue }
      if (env.contentType === 'group-event') { onGroupEvent(env); done(env); continue }
      // Official-account announcement (AppAdminService.postAnnouncement -> AnnouncementChatFanOut, 10 Dec):
      // a server-authored plaintext envelope, not E2E (ExiWave has no device to encrypt with) - same framing
      // as the other system envelopes above. Shown as an ordinary incoming text bubble from "ExiWave".
      if (env.contentType === 'official.announcement' || env.contentType === 'official.retract') {
        // 11 Dec security: only the official account may send these; from anyone else they're dropped.
        if (env.senderId !== OFFICIAL_ACCOUNT_ID) { done(env); continue }
      }
      if (env.contentType === 'official.announcement') {
        let text = ''
        let sentAt = env.sentAt
        let mediaUrl: string | undefined
        let mediaType: 'image' | 'video' | undefined
        let announcementId: string | undefined
        try {
          const parsed = JSON.parse(decodeReceipt(env.ciphertext || '')) as { text?: string; sentAt?: string; mediaUrl?: string; mediaType?: string; announcementId?: string }
          text = parsed.text || ''
          sentAt = parsed.sentAt || env.sentAt
          announcementId = parsed.announcementId
          // 10 Dec: optional plain (non-E2E) media on the official broadcast - see MessageBody.mediaUrl.
          if (parsed.mediaUrl && (parsed.mediaType === 'image' || parsed.mediaType === 'video')) {
            mediaUrl = officialMediaUrl(env.senderId, parsed.mediaUrl)
            mediaType = parsed.mediaType
          }
        } catch { /* malformed: drop silently */ }
        if (text || mediaUrl) {
          const key = directKey(env.senderId)
          ;(additions[key] ??= []).push({
            id: env.clientMessageId, envelopeId: env.envelopeId, conversationKey: key, fromMe: false,
            senderId: env.senderId, body: { text, sentAt, mediaUrl, mediaType, announcementId }, sentAt, state: 'delivered', undecryptable: false
          })
        }
        done(env); continue
      }
      // Official-account announcement retraction (AppAdminService.deleteAnnouncement, 10 Dec): the server
      // never learns each recipient's own per-message clientMessageId (sendOfficialAnnouncement generates a
      // fresh random one per user and doesn't keep it), so this can't be matched the way an ordinary
      // "delete" control is (by target message id) - it's matched by announcementId instead, against every
      // stored message carrying that id, further down where additions/controls are applied to byConversation.
      if (env.contentType === 'official.retract') {
        try {
          const parsed = JSON.parse(decodeReceipt(env.ciphertext || '')) as { announcementId?: string; sentAt?: string }
          if (parsed.announcementId) retractedAnnouncementIds.push(parsed.announcementId)
          const at = parsed.sentAt ? Date.parse(parsed.sentAt) : NaN
          if (!Number.isNaN(at)) retractedLegacy.push({ senderId: env.senderId, at })
        } catch { /* malformed: drop silently */ }
        done(env); continue
      }
      // TC-258: the server's record of a disappearing-timer change (both people get it, dated by the server).
      if (env.contentType === CHAT_TIMER) {
        let ev: ReturnType<typeof parseTimerEvent> = null
        try { ev = env.ciphertext ? parseTimerEvent(decodeReceipt(env.ciphertext)) : null } catch { /* malformed: no line */ }
        if (ev) {
          const key = ev.groupId ? groupKey(ev.groupId) : ev.peerId ? directKey(ev.peerId) : null
          if (key) {
            useChatPrefs.getState().setDisappearing(key, ev.ttlSeconds)
            ;(systemLines[key] ??= []).push(timerLine(timerLineId(ev.by, ev.ttlSeconds, ev.at), key, ev.by, ev.by === myId, ev.previous, ev.ttlSeconds, ev.at))
          }
        }
        done(env); continue
      }
      if (!env.ciphertext) { done(env); continue }
      const opened = rkeys ? openFrom(rkeys, env.ciphertext) : null
      // M-02 fix: the ciphertext decrypted fine (it was sealed to one of our real X3DH sessions), but
      // that alone doesn't prove it came from env.senderId — the server supplies that id separately
      // from the header's own `ik`. If we have identity keys pinned for this user (we've sent them a
      // message, or opened their verify screen) and this header's `ik` isn't one of them, a party that
      // controls message delivery could have sealed this with a key of its own choosing. Treat it the
      // same as an undecryptable message (no content shown, no sender attribution trusted) rather than
      // display it as a genuine message from them. A user we have no pinned keys for yet is unaffected
      // (TOFU) — nothing to compare against on the very first exchange.
      let senderMismatch = !!opened && env.senderId !== myId
        && checkSenderIdentity(useKeyWatch.getState().known[env.senderId], opened.senderIk) === 'mismatch'
      // 28 Dec (owner: "if person A sends and person B does not receive it, it's purely ExiWave's mistake"). The keys we
      // had for the sender were simply OLD (they reinstalled / changed phone since we last fetched them): every message
      // from them was opened fine and then thrown away as "E4" - and a re-sent copy failed the same way, so it was lost
      // for good. Like WhatsApp: look up their current keys on the server; if this message's key is one of them, it's
      // theirs - show it (the key change is recorded: "security code changed", if that notice is turned on). Only a key
      // the server doesn't list for them at all is still refused.
      if (senderMismatch && opened && !refreshedKeys.has(env.senderId)) {
        refreshedKeys.add(env.senderId)
        if (await refreshKeys(env.senderId)) {
          senderMismatch = checkSenderIdentity(useKeyWatch.getState().known[env.senderId], opened.senderIk) === 'mismatch'
        }
      }
      const plain = senderMismatch ? null : opened?.plaintext ?? null
      if (!plain) {
        // Reached THIS device but can't be read (sender encrypted before our keys were on the server),
        // or (see above) decrypted but failed the sender-identity check.
        // File a visible placeholder under the sender so the user knows something arrived.
        // Nothing from the official account is ever end-to-end: an unreadable one is junk, not a message to wait for.
        if (env.senderId !== myId && env.senderId !== OFFICIAL_ACCOUNT_ID && !CONTROL_TYPES.has(env.contentType)) {
          const key = env.conversationType === 'GROUP' && env.groupId ? groupKey(env.groupId) : directKey(env.senderId)
          ;(additions[key] ??= []).push({
            id: env.clientMessageId, envelopeId: env.envelopeId, conversationKey: key, fromMe: false,
            senderId: env.senderId, sentAt: env.sentAt, state: 'delivered', undecryptable: true,
            // 11 Dec: why it couldn't be opened (E1-E4, see diagnoseOpen); shown small on the bubble for reports.
            body: { sentAt: env.sentAt, failCode: senderMismatch ? 'E4' : rkeys ? diagnoseOpen(rkeys, env.ciphertext) : 'E0' }
          })
          console.warn('[e2ee] could not open message', env.envelopeId, senderMismatch ? 'E4' : rkeys ? diagnoseOpen(rkeys, env.ciphertext) : 'E0')
        } else if (env.senderId !== myId) quiet.push(env.envelopeId)
        done(env)
        continue
      }
      let body: MessageBody | null = null
      try { body = JSON.parse(plain) as MessageBody } catch { body = null }
      if (!body) { done(env); continue }
      const key = keyFor(env, body, myId)
      if (!key) { done(env); continue }
      if (env.senderId !== myId && (env.contentType === 'timer' || env.contentType === 'chatprivacy' || env.contentType === 'resend' || env.contentType === 'wallpaper')) quiet.push(env.envelopeId)
      if (env.contentType === 'timer') {
        // A change the server already announced (chat-timer event): the copy for older apps is ignored here.
        if ((body as { serverManaged?: boolean }).serverManaged) { done(env); continue }
        if (typeof body.ttlSeconds === 'number') {
          const prev = useChatPrefs.getState().disappearing[key] ?? 0
          useChatPrefs.getState().setDisappearing(key, body.ttlSeconds)
          // Both phones show who changed it ("Neetha turned on disappearing messages."); a repeat changes nothing.
          if (timerEvent(prev, body.ttlSeconds)) (systemLines[key] ??= []).push(timerLine(env.clientMessageId, key, env.senderId, env.senderId === myId, prev, body.ttlSeconds, body.sentAt || env.sentAt))
        }
        done(env); continue
      }
      if (env.contentType === 'chatprivacy') {
        if (typeof body.on === 'boolean') {
          useChatPrefs.getState().setAdvancedPrivacy(key, body.on)
          ;(systemLines[key] ??= []).push(systemLine(env.clientMessageId, key, env.senderId, env.senderId === myId, body.on, body.sentAt || env.sentAt))
        }
        done(env); continue
      }
      if (env.contentType === 'wallpaper') {
        // 21 Dec (tester row 18): the other person set a wallpaper "for both of you" — this chat gets it too (from my
        // own other device: already applied here). Only one-to-one chats; a line in the chat says who set it.
        if (env.senderId !== myId && key.startsWith('direct:') && body.wallpaper && typeof body.wallpaper === 'object') {
          void applySharedWallpaper(key, body.wallpaper)
          ;(systemLines[key] ??= []).push(wallpaperLine(env.clientMessageId, key, env.senderId, false, body.sentAt || env.sentAt))
        }
        done(env); continue
      }
      if (env.contentType === 'resend') {
        if (body.target && env.senderId !== myId) void serveResend(env.senderId, body.target, body.groupId).catch(() => {})
        done(env); continue
      }
      // 30 Dec: my ExiWave Web asks for files the relay no longer has — only ever from my own account.
      if (env.contentType === MEDIA_REQUEST) {
        if (env.senderId === myId) void serveMediaRequest(parseMediaRequest(body))
        done(env); continue
      }
      // My phone's answer to my web: nothing to show on a phone.
      if (env.contentType === MEDIA_REPLY) { done(env); continue }
      if (CONTROL_TYPES.has(env.contentType)) {
        if (body.target) controls.push({ key, op: env.contentType as Control['op'], from: env.senderId, body, envelopeId: env.envelopeId })
        else if (env.senderId !== myId) quiet.push(env.envelopeId)
        done(env); continue
      }
      const fromMe = env.senderId === myId
      const openNow = visible && get().openKey === key && !fromMe
      const msg: ChatMessage = {
        id: body.resendOf || env.clientMessageId, // a re-delivery slots into the placeholder it replaces
        envelopeId: env.envelopeId,
        conversationKey: key,
        fromMe,
        senderId: env.senderId,
        body: body.resendOf ? { ...body, resendOf: undefined } : body,
        sentAt: body.sentAt || env.sentAt,
        // Own copies from our other devices are already "sent"; a message read on screen is stored read.
        state: fromMe ? selfChatState(key, myId, 'sent') : openNow ? 'read' : 'delivered',
        undecryptable: false,
        ...(env.disappearAt ? { disappearAt: env.disappearAt } : {})
      }
      ;(additions[key] ??= []).push(msg)
      acks.push({ envelopeId: env.envelopeId, state: openNow ? 'READ' : 'PERSISTED' })
    }
    // Only what's NEW gets banners and counts; a re-delivered copy must not ring twice.
    const before = get().byConversation
    const fresh: Record<string, ChatMessage[]> = {}
    for (const [key, msgs] of Object.entries(additions)) {
      const known = new Set((before[key] ?? []).filter((m) => !m.undecryptable).map((m) => m.id))
      const nw = msgs.filter((m) => !known.has(m.id))
      if (nw.length) fresh[key] = nw
    }
    if (Object.keys(additions).length || controls.length || Object.keys(systemLines).length || retractedAnnouncementIds.length) {
      set((s) => {
        let next = { ...s.byConversation }
        for (const [key, msgs] of Object.entries(additions)) next[key] = merge(next[key] ?? [], msgs)
        // System lines are shown in the chat but never notify or count as unread (stored as read).
        for (const [key, msgs] of Object.entries(systemLines)) next[key] = merge(next[key] ?? [], msgs)
        if (controls.length) next = applyControls(next, controls)
        if (retractedAnnouncementIds.length || retractedLegacy.length) {
          const ids = new Set(retractedAnnouncementIds)
          const legacyHit = (m: ChatMessage) => !m.body.announcementId && retractedLegacy.some((r) =>
            r.senderId === m.senderId && Math.abs(Date.parse(m.body.sentAt || m.sentAt) - r.at) < 1000)
          // 11 Dec (owner): a deleted announcement disappears from the chat completely - no
          // "This message was deleted" line (that's for messages people delete themselves).
          for (const k of Object.keys(next)) {
            const arr = next[k]
            const kept = arr.filter((m) => {
              const hit = (!!m.body.announcementId && ids.has(m.body.announcementId)) || legacyHit(m)
              if (hit) retractedMessageIds.push(m.id)
              return !hit
            })
            if (kept.length !== arr.length) next[k] = kept
          }
        }
        return { byConversation: next }
      })
      // 11 Dec (owner: "they saw the message but it stayed grey, never blue"): messages that land in the chat that
      // is open right now, while the app is on screen, are read - even if this sync started while the app was
      // still coming back to the foreground / reconnecting (`visible` above is taken once, at the start). Before,
      // they were stored as delivered and nothing marked them read again while the chat stayed open.
      const openKey = get().openKey
      if (openKey && appActive() && (additions[openKey] ?? []).some((m) => !m.fromMe && !m.undecryptable)) get().markRead(openKey)
      const changedEvents = controls.filter((c) => c.op === 'event-update' || (c.op === 'rsvp' && c.from === myId))
      if (changedEvents.length) onEventsChanged(changedEvents.map((c) => ({ key: c.key, id: c.body.target! })))
      if (controls.length) quiet.push(...onControlsArrived(controls, get().byConversation, myId, visible ? get().openKey : null))
    }
    if (quiet.length) void dismissPushedFor(quiet).catch(() => {})
    if (receipts.length) applyReceipts(receipts, set)
    if (readElsewhere.length) {
      set((s) => { const r = applyReadElsewhere(s.byConversation, readElsewhere); return r.next === s.byConversation ? s : { byConversation: r.next } })
      void dismissPushedFor(readElsewhere).catch(() => {})
      setUnreadBadge(get().unreadTotal())
    }
    for (const [k, v] of Object.entries(fresh)) (allAdditions[k] ??= []).push(...v)
    // Durable on the phone first, then tell the server it can drop its copy.
    if (retractedMessageIds.length) await deletePersistedMessages(retractedMessageIds).catch(() => {})
    const toSave = Object.values(additions).flat().filter((m) => !retractedMessageIds.includes(m.id))
    if (toSave.length) {
      const now = get().byConversation
      // 18 Dec (owner: "few messages are missing"): "kept on this phone" is only told to the server once the
      // messages really are saved here. A failed save (storage busy while a background sync also writes) is tried
      // again; if it still fails they are only marked delivered, so the server keeps them for the next sync.
      saveFailed = !(await saveWithRetry(toSave.map((m) => (now[m.conversationKey] ?? []).find((x) => x.id === m.id) ?? m)))
    }
    if (saveFailed) {
      const unsaved = new Set(toSave.map((m) => m.envelopeId).filter(Boolean) as string[])
      for (const a of acks) if (unsaved.has(a.envelopeId) && a.state === 'PERSISTED') a.state = 'DELIVERED'
    }
    if (acks.length) {
      realtime.ack(acks.filter((d) => d.state !== 'READ').map((d) => ({ envelopeId: d.envelopeId, state: 'DELIVERED' as const })))
      await messagingApi.ack(acks).catch(() => {})
    }
    if (saveFailed) break // the same page would come straight back; the next sync picks it up
  }
  if (Object.keys(allAdditions).length) {
    // An unreadable message is the strongest signal that senders couldn't find THIS device's keys.
    const unreadable = Object.values(allAdditions).flat().filter((m) => m.undecryptable)
    if (myId && unreadable.length) {
      void ensureKeys(myId, useAuthStore.getState().deviceId, { force: true }).catch(() => {})
        .then(() => {
          for (const m of unreadable) {
            if (resendRequested.has(m.id)) continue
            resendRequested.add(m.id)
            const { kind, id } = parseKey(m.conversationKey)
            void sendControl(directKey(m.senderId), 'resend', { target: m.id, sentAt: new Date().toISOString(), ...(kind === 'group' ? { groupId: id } : {}) }).catch(() => {})
          }
        })
    }
    const incoming: Record<string, ChatMessage[]> = {}
    for (const [k, v] of Object.entries(allAdditions)) { const theirs = v.filter((m) => !m.fromMe); if (theirs.length) incoming[k] = theirs }
    if (Object.keys(incoming).length) void notifyIncoming(incoming, appActive() ? get().openKey : null, myId).catch(() => {})
    setUnreadBadge(get().unreadTotal())
  }
}

/**
 * Which chat an envelope belongs to. Groups carry their id. A direct message from someone else files
 * under them; our OWN copy (sent from another of our devices) files under the recipient, which the
 * sender puts inside the encrypted body (`to`) because the server envelope only names the sender.
 * A group re-send arrives as a direct message (so only the requester gets it) and names its group.
 */
function keyFor(env: InboundEnvelope, body: MessageBody, myId: string | null): string | null {
  if (env.conversationType === 'GROUP' && env.groupId) return groupKey(env.groupId)
  if (body.resendOf && body.groupId) {
    const g = groupKey(body.groupId)
    const ph = (useMessageStore.getState().byConversation[g] ?? []).find((m) => m.id === body.resendOf)
    if (ph && ph.senderId === env.senderId) return g
  }
  if (env.senderId !== myId) return directKey(env.senderId)
  // Message yourself (contract §3): our own copy addressed to us files under our own id.
  return body.to ? directKey(body.to) : null
}

/**
 * Reactions that arrived in a sync: the chat list's "Neetha reacted ❤️ to “photo”" line, and a
 * notification when someone reacts to MY message (WhatsApp). Returns the envelope ids of the other
 * controls from other people, whose generic server banner (if any) should be taken down.
 */
// A reaction's sync-ack is a separate, best-effort round trip (fire-and-forget) from the sync that
// delivers it - if that ack never lands (killed app, flaky connection), the backend hands the SAME
// reaction out again next sync. Without this, that redelivery re-ran notifyReactions and popped a
// second "X reacted to your message" notification for nothing that actually changed - a "notification
// but no new message" report. Remembered for the session: a reaction is re-sent at most once this way.
const notifiedReactions = new Set<string>()

function onControlsArrived(controls: Control[], bc: Record<string, ChatMessage[]>, myId: string | null, openKey: string | null): string[] {
  const events: ReactionEvent[] = []
  const notices: ReactionNotice[] = []
  const quiet: string[] = []
  for (const c of controls) {
    const fromOther = c.from !== myId
    const target = c.op === 'reaction' && c.body.target ? findMessage(bc, c.key, c.body.target) : null
    if (!target) { if (fromOther && c.envelopeId) quiet.push(c.envelopeId); continue }
    const ev: ReactionEvent = { key: target.conversationKey, from: c.from, emoji: c.body.emoji, remove: !!c.body.remove, targetId: target.id, targetFromMe: target.fromMe, targetText: previewOf(target), at: c.body.sentAt || new Date().toISOString() }
    events.push(ev)
    if (fromOther && target.fromMe && !ev.remove && ev.emoji && !target.deleted) {
      const dedupeKey = c.envelopeId ?? `${c.from}:${target.id}:${ev.emoji}`
      if (!notifiedReactions.has(dedupeKey)) {
        notifiedReactions.add(dedupeKey)
        notices.push({ key: ev.key, from: c.from, emoji: ev.emoji, targetText: ev.targetText, envelopeId: c.envelopeId ?? null, targetId: target.id })
      } else if (c.envelopeId) quiet.push(c.envelopeId)
    }
    else if (fromOther && c.envelopeId) quiet.push(c.envelopeId)
  }
  recordReactions(events, myId)
  if (notices.length) void notifyReactions(notices, openKey, myId).catch(() => {})
  return quiet
}

function findMessage(bc: Record<string, ChatMessage[]>, key: string, id: string): ChatMessage | null {
  const here = (bc[key] ?? []).find((m) => m.id === id)
  if (here) return here
  for (const [k, arr] of Object.entries(bc)) {
    if (k === key) continue
    const m = arr.find((x) => x.id === id)
    if (m) return m
  }
  return null
}

/** Bytes of attachments still being sent (kept in memory so "retry" can upload them again). */
const pendingUploads = new Map<string, AttachmentInput>()

/** Rebuild an upload from the sender's local copy (after an app restart the in-memory bytes are gone). */
function inputFromLocal(msg: ChatMessage): AttachmentInput | null {
  if (!msg.localUri) return null
  try {
    const f = new File(msg.localUri)
    if (!f.exists) return null
    // 21 Dec: a large file is re-sent from disk, not read into memory.
    const big = (f.size ?? 0) >= LARGE_FILE_BYTES
    const bytes = big ? new Uint8Array(0) : f.bytesSync()
    return { bytes, ...(big ? { fileUri: f.uri } : {}), fileName: msg.body.fileName ?? 'file', mimeType: msg.body.mimeType ?? 'application/octet-stream', size: big ? (f.size ?? 0) : bytes.length, caption: msg.body.text, localUri: msg.localUri, width: msg.body.width, height: msg.body.height, durationMs: msg.body.durationMs, sticker: msg.body.sticker, videoNote: msg.body.videoNote }
  } catch { return null }
}

/**
 * 21 Dec (file/PDF crash: out of memory): a large file is sealed file → file natively and uploaded from disk; only a
 * small buffer is ever in memory. null when this build can't seal files (the caller then reads it as before).
 */
async function uploadFromDisk(kind: string, id: string, input: AttachmentInput): Promise<{ transferId: string; mediaKey: string; mediaNonce: string } | null> {
  const src = new File(input.fileUri!)
  const sealedFile = new File(Paths.cache, `exi-seal-${Date.now()}-${Math.random().toString(36).slice(2)}.bin`)
  try {
    const sealed = await sealFileAsync(src.uri, sealedFile.uri)
    if (!sealed) return null
    const created = await transfersApi.create({
      ...(kind === 'group' ? { groupId: id } : { recipientUserId: id }),
      fileName: SEALED_NAME, contentType: SEALED_TYPE, size: sealed.size
    })
    await transfersApi.uploadFile(created.id, sealedFile)
    try { await saveLocalFromFile(created.id, src, input.fileName, input.mimeType) } catch { /* keep going; download path can re-save */ }
    return { transferId: created.id, mediaKey: sealed.mediaKey, mediaNonce: sealed.mediaNonce }
  } finally {
    try { if (sealedFile.exists) sealedFile.delete() } catch { /* cache */ }
  }
}

/** Upload the bytes, then send the E2E message that points at them (shared by send and retry). */
async function uploadAndSend(set: (fn: (s: MessageState) => Partial<MessageState>) => void, key: string, cid: string, metaBody: MessageBody, input: AttachmentInput): Promise<void> {
  const { kind, id } = parseKey(key)
  const myId = useAuthStore.getState().userId ?? 'me'
  try {
    // End-to-end: only ciphertext goes to the relay, under a neutral name and type. The real name,
    // type and the key travel inside the encrypted message body.
    const up = input.fileUri && input.bytes.length === 0 ? await uploadFromDisk(kind, id, input) : null
    let body: MessageBody
    if (up) body = { ...metaBody, transferId: up.transferId, mediaKey: up.mediaKey, mediaNonce: up.mediaNonce }
    else {
      const bytes = input.bytes.length || !input.fileUri ? input.bytes : await new File(input.fileUri).bytes() // older build: no file sealing
      const sealed = await sealMediaAsync(bytes)
      const created = await transfersApi.create({
        ...(kind === 'group' ? { groupId: id } : { recipientUserId: id }),
        fileName: SEALED_NAME, contentType: SEALED_TYPE, size: sealed.cipher.length
      })
      await transfersApi.upload(created.id, sealed.cipher)
      try { saveLocal(created.id, bytes, input.fileName, input.mimeType) } catch { /* keep going; download path can re-save */ }
      body = { ...metaBody, transferId: created.id, mediaKey: sealed.mediaKey, mediaNonce: sealed.mediaNonce }
    }
    // The upload is done: from here a retry only has to re-send this body.
    updateMsg(set, key, cid, { body })
    pendingUploads.delete(cid)
    const recipients = kind === 'group' ? [...(await groupsApi.members(id)).map((m) => m.userId), myId] : [id, myId]
    const deviceCiphertexts = await sealForUsers(recipients, JSON.stringify(body))
    const res = kind === 'group'
      ? await messagingApi.sendGroup({ groupId: id, clientMessageId: cid, contentType: 'media', ciphertext: E2EE_MARKER, deviceCiphertexts })
      : await messagingApi.sendDirect({ recipientUserId: id, clientMessageId: cid, contentType: 'media', ciphertext: E2EE_MARKER, deviceCiphertexts })
    updateMsg(set, key, cid, { envelopeId: res.envelopeId, state: 'sent', body, ...(res.disappearAt ? { disappearAt: res.disappearAt } : {}) })
  } catch (e) {
    updateMsg(set, key, cid, { state: 'failed' })
    noteFailure(key, cid, e)
    // The recipient's privacy refused it: keep the server's reason so the chat can explain it (row 117).
    if (privacyRefusal(e) !== null) throw e
    // No internet: keep the network error (the chat explains "you're offline", once) — it resends on reconnect.
    if (isNetworkFailure(e)) throw e
    throw new UserFacingError(tNow('chat.failed'))
  }
}

/** The target message as it was, so a failed edit / delete / reaction can be put back. */
function snapshot(get: () => MessageState, key: string, id: string): ChatMessage | null {
  return (get().byConversation[key] ?? []).find((m) => m.id === id) ?? null
}
function restore(set: (fn: (s: MessageState) => Partial<MessageState>) => void, key: string, prev: ChatMessage | null) {
  if (!prev) return
  set((s) => ({ byConversation: { ...s.byConversation, [key]: (s.byConversation[key] ?? []).map((m) => (m.id === prev.id ? prev : m)) } }))
}

/**
 * Default message timer (Privacy): a brand-new chat starts with it. Set on this phone and told to the
 * other side like any timer change, before the first message so that message already disappears.
 */
function applyDefaultTimer(key: string): void {
  const prefs = useChatPrefs.getState()
  const existing = (useMessageStore.getState().byConversation[key] ?? []).length
  if (!shouldApplyDefaultTimer(existing, prefs.disappearing[key], prefs.defaultTimer ?? 0)) return
  const at = new Date().toISOString()
  const lineId = newClientMessageId()
  const myId = useAuthStore.getState().userId ?? 'me'
  prefs.setDisappearing(key, prefs.defaultTimer)
  useMessageStore.setState((s) => ({ byConversation: { ...s.byConversation, [key]: merge(s.byConversation[key] ?? [], [timerLine(lineId, key, myId, true, 0, prefs.defaultTimer, at)]) } }))
  void sendControl(key, 'timer', { target: '-', ttlSeconds: prefs.defaultTimer, sentAt: at }, lineId).catch(() => {})
}

/**
 * A local timer line ("You turned on disappearing messages.") — never sent as a message, stored read, never swept
 * (it has no timer of its own). It sorts by the time of the control that caused it. `text` is the chat-list preview;
 * the chat draws the line from `system` with the person's saved name.
 */
function timerLine(id: string, key: string, by: string, fromMe: boolean, prev: number, ttl: number, at: string): ChatMessage {
  const sys = timerSystem(by, prev, ttl)
  const ev = timerEvent(prev, ttl) ?? (ttl > 0 ? 'on' : 'off')
  const text = fillLine(rChat23Now(timerPreviewKey(ev)), { time: timerText(ttl, rChat23Now) })
  return { id, envelopeId: null, conversationKey: key, fromMe, senderId: by, body: { kind: 'system', system: sys as unknown as MessageBody['system'], text, sentAt: at }, sentAt: at, state: fromMe ? 'sent' : 'read' }
}

/** "X set a wallpaper for this chat" — local-only, stored read. */
function wallpaperLine(id: string, key: string, by: string, fromMe: boolean, at: string): ChatMessage {
  const text = fromMe ? lkNow('lk.wp.lineYou') : lkNow('lk.wp.lineThem', { name: '' }).trim()
  return { id, envelopeId: null, conversationKey: key, fromMe, senderId: by, body: { kind: 'system', system: { type: 'wallpaper', by }, text, sentAt: at }, sentAt: at, state: fromMe ? 'sent' : 'read' }
}

/** Fetch + open a shared wallpaper photo and make it this chat's wallpaper. A bad payload changes nothing. */
async function applySharedWallpaper(key: string, raw: Record<string, unknown>): Promise<void> {
  try {
    const w = sharedWallpaperFrom(raw)
    if (!w) return
    if (w.kind !== 'photo') { useWallpaperStore.getState().setForChat(key, w); return }
    const { transferId, mediaKey, mediaNonce } = raw as { transferId?: string; mediaKey?: string; mediaNonce?: string }
    if (!transferId || !mediaKey || !mediaNonce) return
    const cipher = new Uint8Array(await transfersApi.download(transferId))
    const bytes = await openMediaBytesAsync(cipher, mediaKey, mediaNonce)
    if (!bytes) return
    const uri = saveWallpaperBytes(bytes)
    useWallpaperStore.getState().setForChat(key, { ...w, uri })
    void transfersApi.complete(transferId).catch(() => {})
  } catch (e) { console.warn('[wallpaper] shared wallpaper not applied', e) }
}

/** A local-only line in the chat ("Ravi turned on Advanced chat privacy"); stored read so it never counts as unread. */
function systemLine(id: string, key: string, by: string, fromMe: boolean, on: boolean, at: string): ChatMessage {
  // `text` is only the chat-list preview; the chat draws the line from `system` (with the person's name).
  const text = fromMe ? r8Now(on ? 'r8.acp.youOn' : 'r8.acp.youOff') : r8Now(on ? 'r8.acp.menuOn' : 'r8.acp.menuOff')
  return { id, envelopeId: null, conversationKey: key, fromMe, senderId: by, body: { kind: 'system', system: { type: 'chatprivacy', on, by }, text, sentAt: at }, sentAt: at, state: fromMe ? 'sent' : 'read' }
}

/** Event changed (time, cancel, my answer from another device): re-plan its local reminders. */
function onEventsChanged(items: { key: string; id: string }[]): void {
  try {
    const { refreshEventReminders } = require('./eventReminders') as typeof import('./eventReminders') // eslint-disable-line @typescript-eslint/no-require-imports
    for (const it of items) void refreshEventReminders(it.key, it.id).catch(() => {})
  } catch { /* reminders are a convenience */ }
}

/** Body fragment carrying the chat's disappearing timer, if one is set. */
function ttlFor(key: string): { ttlSeconds?: number } {
  const ttl = useChatPrefs.getState().disappearing[key]
  return ttl && ttl > 0 ? { ttlSeconds: ttl } : {}
}

/** Send a rich-kind body (location / contact / poll) as an ordinary E2E message with optimistic UI. */
async function sendRich(set: (fn: (s: MessageState) => Partial<MessageState>) => void, key: string, fragment: Pick<MessageBody, 'kind' | 'location' | 'contact' | 'poll' | 'event'>, opts?: SendOpts, presetId?: string): Promise<void> {
  applyDefaultTimer(key)
  const { kind, id } = parseKey(key)
  const cid = presetId ?? newClientMessageId()
  const myId = useAuthStore.getState().userId ?? 'me'
  const body: MessageBody = { ...fragment, sentAt: new Date().toISOString(), ...(kind === 'direct' ? { to: id } : {}), ...(opts?.replyTo ? { replyTo: opts.replyTo } : {}), ...extraOf(opts), ...ttlFor(key) }
  optimistic(set, key, { id: cid, envelopeId: null, conversationKey: key, fromMe: true, senderId: myId, body, sentAt: body.sentAt, state: 'sending' })
  try {
    if (kind === 'direct') forgetDevices(id)
    const recipients = kind === 'group' ? [...(await groupsApi.members(id)).map((m) => m.userId), myId] : [id, myId]
    const deviceCiphertexts = await sealForUsers(recipients, JSON.stringify(body))
    const res = kind === 'group'
      ? await messagingApi.sendGroup({ groupId: id, clientMessageId: cid, contentType: 'text', ciphertext: E2EE_MARKER, deviceCiphertexts })
      : await messagingApi.sendDirect({ recipientUserId: id, clientMessageId: cid, contentType: 'text', ciphertext: E2EE_MARKER, deviceCiphertexts })
    updateMsg(set, key, cid, { envelopeId: res.envelopeId, state: 'sent', ...(res.disappearAt ? { disappearAt: res.disappearAt } : {}) })
  } catch (e) {
    updateMsg(set, key, cid, { state: 'failed' })
    noteFailure(key, cid, e)
    throw e instanceof Error ? e : new Error('Message not sent')
  }
}

/** The other side couldn't read one of our messages: re-encrypt it to their CURRENT keys and send it again. */
/**
 * 12 Dec (owner: "whether it is older version or new version messages should be visible"). Unreadable messages were
 * re-requested only once, at the moment they arrived - and those requests used to be refused between group members
 * whose privacy settings don't allow one-to-one messages, so the messages stayed "Waiting for this message" for good.
 * Opening a chat asks the senders again (once per message per app session, recent messages, a few at a time).
 */
function askAgainForUnreadable(msgs: ChatMessage[]): void {
  const todo = unreadableToAskAgain(msgs, resendRequested, Date.now())
  if (!todo.length) return
  for (const m of todo) resendRequested.add(m.id)
  void (async () => {
    for (const m of todo) {
      const { kind, id } = parseKey(m.conversationKey)
      try { await sendControl(directKey(m.senderId), 'resend', { target: m.id, sentAt: new Date().toISOString(), ...(kind === 'group' ? { groupId: id } : {}) }) }
      catch { resendRequested.delete(m.id) } // offline / refused: try again next time the chat opens
    }
  })()
}

async function serveResend(requester: string, targetId: string, groupId?: string): Promise<void> {
  const served = resendServed.get(targetId) ?? 0
  if (served >= 3) return
  resendServed.set(targetId, served + 1)
  const key = groupId ? groupKey(groupId) : directKey(requester)
  const original = (useMessageStore.getState().byConversation[key] ?? []).find((m) => m.id === targetId && m.fromMe && !m.deleted && !m.undecryptable)
  if (!original) return
  const myId = useAuthStore.getState().userId ?? ''
  const body: MessageBody = { ...original.body, resendOf: original.id, ...(groupId ? { groupId } : {}) }
  forgetDevices(requester)
  // Only the requester (plus our own devices) needs the copy; the server dedupes by clientMessageId so use a fresh one.
  const deviceCiphertexts = await sealForUsers([requester, myId], JSON.stringify(body))
  const contentType = original.body.transferId ? 'media' : 'text'
  // Always a DIRECT send, even for a group message: a group send would fan out to every member, and
  // all but the requester would get a copy with no ciphertext for them ("can't decrypt" bubbles).
  // The body names the group so the requester files it back into the group chat.
  await messagingApi.sendDirect({ recipientUserId: requester, clientMessageId: newClientMessageId(), contentType, ciphertext: E2EE_MARKER, deviceCiphertexts })
}

async function sendControl(key: string, contentType: ControlType, body: MessageBody, presetId?: string): Promise<void> {
  const { kind, id } = parseKey(key)
  const cid = presetId ?? newClientMessageId()
  const myId = useAuthStore.getState().userId ?? ''
  const recipients = kind === 'group' ? [...(await groupsApi.members(id)).map((m) => m.userId), myId] : [id, myId]
  const wire: MessageBody = kind === 'direct' ? { ...body, to: id } : body
  const deviceCiphertexts = await sealForUsers(recipients, JSON.stringify(wire))
  if (kind === 'group') await messagingApi.sendGroup({ groupId: id, clientMessageId: cid, contentType, ciphertext: E2EE_MARKER, deviceCiphertexts })
  else await messagingApi.sendDirect({ recipientUserId: id, clientMessageId: cid, contentType, ciphertext: E2EE_MARKER, deviceCiphertexts })
}

/** Apply reaction/edit/delete controls to the target messages, returning a new byConversation map. */
function applyControls(bc: Record<string, ChatMessage[]>, controls: Control[]): Record<string, ChatMessage[]> {
  let next = bc
  let mutated = false
  const edit = (m: ChatMessage, c: Control): ChatMessage => {
    if (c.op === 'reaction') {
      const reactions = { ...(m.reactions ?? {}) }
      if (c.body.remove) delete reactions[c.from]
      else if (c.body.emoji) reactions[c.from] = c.body.emoji
      return { ...m, reactions }
    }
    if (c.op === 'pin') return m.deleted ? m : { ...m, pinnedAt: c.body.remove ? undefined : (c.body.sentAt || new Date().toISOString()) }
    if (c.op === 'liveloc') return c.from === m.senderId && m.body.location && c.body.liveloc ? { ...m, body: { ...m.body, location: applyLiveUpdate(m.body.location, c.body.liveloc) } } : m
    // Edits are allowed for 15 minutes after sending (WhatsApp); a late edit from another phone is ignored.
    if (c.op === 'edit' && c.from === m.senderId) return editTooLate(m.sentAt, c.body.sentAt) ? m : { ...m, body: { ...m.body, text: c.body.text }, edited: true }
    if (c.op === 'delete' && c.from === m.senderId) return { ...m, deleted: true, body: { ...m.body, text: '' } }
    if (c.op === 'rsvp') {
      if (!m.body.event || m.deleted || !isRsvpResponse(c.body.response) || (c.body.eventId && c.body.eventId !== m.body.event.id)) return m
      return { ...m, body: { ...m.body, event: applyRsvp(m.body.event, c.from, c.body.response) } }
    }
    if (c.op === 'event-update') {
      if (!m.body.event || m.deleted || c.from !== m.senderId || (c.body.eventId && c.body.eventId !== m.body.event.id)) return m
      return { ...m, body: { ...m.body, event: applyEventPatch(m.body.event, c.body.patch) }, edited: true }
    }
    if (c.op === 'keep') return m.deleted ? m : { ...m, kept: !!c.body.kept }
    if (c.op === 'vote') {
      // Latest vote per user wins (replaces the previous set); an empty set retracts.
      if (!m.body.poll || m.deleted) return m
      const choices = uniqueChoices(c.body.choices, m.body.poll.options.length, m.body.poll.multi)
      const votes = { ...(m.body.poll.votes ?? {}) }
      if (choices.length === 0) delete votes[c.from]; else votes[c.from] = choices
      return { ...m, body: { ...m.body, poll: { ...m.body.poll, votes } } }
    }
    return m
  }
  for (const c of controls) {
    const target = c.body.target
    if (!target) continue
    // The control's conversation key usually holds the target; fall back to scanning all keys.
    const keys = next[c.key] ? [c.key, ...Object.keys(next).filter((k) => k !== c.key)] : Object.keys(next)
    for (const k of keys) {
      const arr = next[k]
      if (!arr) continue
      const i = arr.findIndex((m) => m.id === target)
      if (i === -1) continue
      const updated = edit(arr[i], c)
      if (updated === arr[i]) break
      if (!mutated) { next = { ...next }; mutated = true }
      next[k] = arr.map((m, idx) => (idx === i ? updated : m))
      break
    }
  }
  return next
}

function merge(existing: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const byId = new Map(existing.map((m) => [m.id, m]))
  for (const m of incoming) {
    const prev = byId.get(m.id)
    if (!prev || stateRank(m.state) > stateRank(prev.state) || (prev.undecryptable && !m.undecryptable)) byId.set(m.id, { ...prev, ...m })
  }
  return [...byId.values()]
}

function optimistic(set: (fn: (s: MessageState) => Partial<MessageState>) => void, key: string, msg: ChatMessage) {
  set((s) => ({ byConversation: { ...s.byConversation, [key]: [...(s.byConversation[key] ?? []), msg] } }))
}

/**
 * Messages that failed only because there was no connection (this app run). When the connection comes back
 * they are re-sent once, automatically, through the normal retry (same clientMessageId → the server never
 * stores a duplicate; same end-to-end encryption). A refusal (blocked, privacy, too large) is never retried.
 */
const netFailed = new Map<string, string>()
let resending: Promise<void> | null = null
const timedAttempts = new Map<string, number>()
const netAttempts = new Map<string, number>()
function noteFailure(key: string, id: string, e: unknown) {
  if (isNetworkFailure(e)) {
    netFailed.set(id, key)
    // 30 Dec (owner: "net off → Tap to retry; it should send by itself when the net is back"): a clock, not "Tap to retry".
    markWaitingNet(key, id, true)
    // 29 Dec: the request may have reached the server (only the answer was lost) — settle it soon with the same id.
    const soon = nextNetworkRetry(netAttempts, id)
    if (soon !== null) setTimeout(() => { void useMessageStore.getState().retryMessage(key, id).catch(() => {}) }, soon)
    return
  }
  netFailed.delete(id)
  // 5 Dec: "too many, wait" / server briefly down → try again on a timer (20 s, 1 min, 3 min, 10 min).
  const wait = isNetworkFailure(e) ? null : nextTimedRetry(timedAttempts, id, e)
  if (wait !== null) setTimeout(() => { void useMessageStore.getState().retryMessage(key, id).catch(() => {}) }, wait)
}

/**
 * 29 Dec: after a restart, own messages still marked "failed" from the last two days are re-sent once with their own
 * id. If the server already had them it just answers with the original (no duplicate) and "Tap to retry" goes away;
 * a real refusal stays failed.
 */
async function retryStaleFailed() {
  const all = useMessageStore.getState().byConversation
  for (const [key, msgs] of Object.entries(all)) {
    for (const m of staleFailed(msgs, Date.now())) {
      try { await useMessageStore.getState().retryMessage(key, m.id) } catch { /* stays failed; the user can tap retry */ }
    }
  }
}

function markWaitingNet(key: string, id: string, on: boolean) {
  useMessageStore.setState((s) => {
    const list = s.byConversation[key]
    if (!list?.some((m) => m.id === id && !!m.waitingNet !== on)) return s
    return { byConversation: { ...s.byConversation, [key]: list.map((m) => (m.id === id ? { ...m, waitingNet: on || undefined } : m)) } }
  })
}

/** 30 Dec: every message waiting for the connection — this run's, and those kept from before a restart. */
export function waitingNetItems(byConversation: Record<string, ChatMessage[]>, extra: Map<string, string>): [string, string][] {
  const out = new Map(extra)
  for (const [key, msgs] of Object.entries(byConversation)) for (const m of msgs) if (m.fromMe && m.state === 'failed' && m.waitingNet) out.set(m.id, key)
  return [...out.entries()]
}

/** Re-send the messages that failed for lack of a connection (called when the connection is back). */
export function resendNetworkFailed(): Promise<void> {
  if (resending) return resending
  resending = (async () => {
    try {
      const items = waitingNetItems(useMessageStore.getState().byConversation, netFailed)
      netFailed.clear()
      for (const [id, key] of items) {
        try { await useMessageStore.getState().retryMessage(key, id) } catch { /* noted again by its own catch if still offline */ }
      }
    } finally { resending = null }
  })()
  return resending
}

function updateMsg(set: (fn: (s: MessageState) => Partial<MessageState>) => void, key: string, id: string, patch: Partial<ChatMessage>) {
  if (patch.state) patch = { ...patch, state: selfChatState(key, useAuthStore.getState().userId, patch.state) }
  // Sent (or sending again): no longer "waiting for the connection".
  if (patch.state && patch.state !== 'failed') patch = { ...patch, waitingNet: undefined }
  // A receipt can arrive before the send response: its "delivered"/"read" must survive the later "sent".
  set((s) => ({ byConversation: { ...s.byConversation, [key]: (s.byConversation[key] ?? []).map((m) => (m.id === id ? { ...m, ...patch, ...(patch.state ? { state: forwardState(m.state, patch.state)! } : {}) } : m)) } }))
  if (patch.envelopeId) retryPendingReceipts()
}

/**
 * Apply a page of delivery receipts in ONE store update that only replaces the chats that changed
 * (each update re-saves the changed chats to disk; mapping every chat per receipt rewrote the whole DB).
 * Group messages turn "read" only once every other member has read them, not on the first reader.
 */
function applyReceipts(envs: InboundEnvelope[], set: (fn: (s: MessageState) => Partial<MessageState>) => void) {
  const now = Date.now()
  const items: ReceiptItem[] = []
  for (const env of envs) {
    if (!env.ciphertext) continue
    let payload: { envelopeId?: string; clientMessageId?: string; recipientId?: string; state?: string; at?: string } | null = null
    try { payload = JSON.parse(decodeReceipt(env.ciphertext)) } catch { continue }
    const it = receiptItemOf(payload, now)
    if (it) items.push(it)
  }
  if (!items.length) return
  applyReceiptItemsToStore([...pendingReceipts, ...items], set)
}

/**
 * Receipts that matched no message yet (the chat history is still loading from disk at start-up, or
 * the send response with the envelope id hasn't come back) wait here and are tried again after
 * hydrate and after each send completes — they used to be dropped, leaving a single grey tick.
 */
let pendingReceipts: ReceiptItem[] = []
function applyReceiptItemsToStore(items: ReceiptItem[], set: (fn: (s: MessageState) => Partial<MessageState>) => void) {
  if (!items.length) return
  let unmatched: ReceiptItem[] = items
  set((s) => {
    const r = applyReceiptItems(s.byConversation, items, groupOthers)
    unmatched = r.unmatched
    return r.next === s.byConversation ? s : { byConversation: r.next }
  })
  pendingReceipts = keepPending(unmatched, Date.now())
}
function retryPendingReceipts() {
  if (!pendingReceipts.length) return
  const set = useMessageStore.setState as unknown as (fn: (s: MessageState) => Partial<MessageState>) => void
  applyReceiptItemsToStore(pendingReceipts, set)
}

/** Members of a group other than me, from the cached group (0 = unknown → never claim "read by all"). */
function groupOthers(groupId: string): number {
  // 15 Dec: read receipts that arrived before this group was opened (the single-group cache was empty) left the
  // message grey forever. The home screen's group list has the member count too, so use it as a fallback.
  const g = queryClient.getQueryData<{ memberCount?: number }>(['group', groupId])
    ?? queryClient.getQueryData<{ id: string; memberCount?: number }[]>(['groups'])?.find((x) => x.id === groupId)
  return g?.memberCount && g.memberCount > 1 ? g.memberCount - 1 : 0
}

/** Server group events: a settings change refreshes the cached settings so every member's UI follows at once. */
function onGroupEvent(env: InboundEnvelope) {
  if (!env.ciphertext) return
  // "X added Y" / "Y left" lines in the group chat (the group id is inside the payload, not on the envelope).
  ingestGroupEvent(env)
  const ev = parseGroupEvent(env.ciphertext)
  const groupId = ev?.groupId ?? env.groupId
  if (!groupId) return
  if (ev?.event?.includes('settings')) void queryClient.invalidateQueries({ queryKey: ['group', groupId, 'settings'] })
  void queryClient.invalidateQueries({ queryKey: ['group', groupId] })
  // 5 Dec (owner): a new name / photo must also show in the chat list, not only inside the group.
  void queryClient.invalidateQueries({ queryKey: ['groups'] })
}

function decodeReceipt(b64: string): string {
  // Backend receipts are base64 of UTF-8 JSON; reuse the codec's decoder via a round-trip.
  const body = envelopeCodec.decode(b64) as unknown
  if (typeof body === 'string') return body
  return JSON.stringify(body)
}

/** A remote edit sent more than 16 min (15 + clock slack) after the message: not applied. Unknown times: applied. */
export function editTooLate(originalSentAt: string | undefined, editSentAt: string | undefined): boolean {
  const a = Date.parse(originalSentAt ?? ''), b = Date.parse(editSentAt ?? '')
  return Number.isFinite(a) && Number.isFinite(b) && b - a > 16 * 60_000
}
