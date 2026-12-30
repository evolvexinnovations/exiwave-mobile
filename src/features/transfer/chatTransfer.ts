import { create } from 'zustand'
import AsyncStorage from '@react-native-async-storage/async-storage'
import nacl from 'tweetnacl'
import type { Room } from 'livekit-client'
import '../../core/crypto/keystore' // secure random source for tweetnacl
import { chatTransferApi } from '../../modules/chatTransfer'
import { connectTransfer, sendFile, receiveFile, MAX_TRANSFER_BYTES } from './liveTransfer'
import { livekit } from '../../core/calls/livekitSession'
import { exportRawMessages, importRawMessages } from '../chat/persistence'
import { listLocalMedia, readLocalMedia, writeLocalMedia } from '../chat/localMedia'
import { PER_ACCOUNT_KEYS, rehydrateStores } from '../../core/auth/accounts'
import { useMessageStore } from '../chat/messageStore'
import { packChats, unpackChats, sealPackage, openPackage, transferQr, parseTransferQr, type PackageHeader } from './chatPackage'

/**
 * Transfer chats to a new phone (WhatsApp): the old phone packs chats, settings and recent media, seals
 * them with a one-time key and waits in a transfer room; the new phone (signed in to the same account)
 * scans the QR code — which carries the room code and the key — and pulls the package. Runs outside
 * React so the old phone keeps sending even if signing in on the new phone signs this one out.
 */
export const MEDIA_BUDGET = 120 * 1024 * 1024

type Phase = 'idle' | 'preparing' | 'waiting' | 'sending' | 'receiving' | 'applying' | 'done' | 'failed'
interface TransferState { role: 'send' | 'receive' | null; phase: Phase; progress: number; qr: string | null; error: string | null; summary: { messages: number; media: number } | null
  /** 30 Dec: the new phone has signed in (this phone's sign-out is held until the transfer ends). */
  movedAway?: boolean }
export const useChatTransfer = create<TransferState>(() => ({ role: null, phase: 'idle', progress: 0, qr: null, error: null, summary: null, movedAway: false }))

/**
 * 30 Dec (owner): the new phone must sign in before it can scan this phone's QR, and signing in there signs this
 * phone out. While this phone is sending (preparing, showing the QR, sending), that sign-out is held so the QR
 * stays on screen and the chats still go across; it happens when the person closes the finished (or failed or
 * cancelled) transfer, or after HOLD_MAX at the latest.
 */
export const HOLD_MAX_MS = 35 * 60_000
export function sendingNow(st: Pick<TransferState, 'role' | 'phase'>): boolean {
  return st.role === 'send' && (st.phase === 'preparing' || st.phase === 'waiting' || st.phase === 'sending' || st.phase === 'done')
}
let holdTimer: ReturnType<typeof setTimeout> | null = null
function release() {
  if (holdTimer) clearTimeout(holdTimer)
  holdTimer = null
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const session = require('../../core/auth/session') as typeof import('../../core/auth/session')
  void session.releaseHeldSignOut()
}
{
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const session = require('../../core/auth/session') as typeof import('../../core/auth/session')
  session.registerSignOutHold(() => {
    if (!sendingNow(useChatTransfer.getState())) return false
    if (!useChatTransfer.getState().movedAway) {
      useChatTransfer.setState({ movedAway: true })
      if (holdTimer) clearTimeout(holdTimer)
      holdTimer = setTimeout(release, HOLD_MAX_MS)
    }
    return true
  })
  // Released once the person closes the transfer (OK after done or failed, or Cancel → idle).
  useChatTransfer.subscribe((st) => { if (st.movedAway && st.phase === 'idle') { useChatTransfer.setState({ movedAway: false }); release() } })
}
const set = (p: Partial<TransferState>) => useChatTransfer.setState(p)

let room: Room | null = null

async function buildPackage(userId: string): Promise<{ plain: Uint8Array; messages: number; media: number }> {
  const messages = await exportRawMessages()
  const stores: Record<string, string> = {}
  for (const [k, v] of await AsyncStorage.multiGet(PER_ACCOUNT_KEYS)) if (v != null) stores[k] = v
  const picked: { name: string; size: number }[] = []
  const blobs: Uint8Array[] = []
  let budget = MEDIA_BUDGET
  for (const f of listLocalMedia()) {
    if (f.size <= 0 || f.size > budget) continue
    const b = await readLocalMedia(f.name)
    if (!b) continue
    picked.push({ name: f.name, size: b.length }); blobs.push(b); budget -= b.length
  }
  const header: PackageHeader = { v: 1, userId, createdAt: new Date().toISOString(), messages, stores, media: picked }
  return { plain: packChats(header, blobs), messages: messages.length, media: picked.length }
}

/** Old phone: prepare, open the room, show the QR, send when the new phone joins. */
export async function startSending(userId: string): Promise<void> {
  if (room) return
  set({ role: 'send', phase: 'preparing', progress: 0, qr: null, error: null, summary: null })
  try {
    const { plain, messages, media } = await buildPackage(userId)
    const key = nacl.randomBytes(32)
    const sealed = sealPackage(plain, key)
    if (sealed.length > MAX_TRANSFER_BYTES) throw new Error('too large')
    const s = await chatTransferApi.start(sealed.length)
    room = await connectTransfer(s.livekit.url, s.livekit.token)
    set({ phase: 'waiting', qr: transferQr(s.code, key), summary: { messages, media } })
    await waitForNewPhone(room)
    // Give the new phone a moment to start listening before the first frame goes out.
    await new Promise((r) => setTimeout(r, 1500))
    set({ phase: 'sending' })
    await sendFile(room, sealed, 'chats.bin', 'application/octet-stream', (p) => set({ progress: p.total ? p.done / p.total : 0 }))
    set({ phase: 'done', progress: 1 })
  } catch (e) {
    set({ phase: 'failed', error: e instanceof Error ? e.message : String(e) })
  } finally {
    try { await room?.disconnect() } catch { /* ignore */ }
    room = null
  }
}

function waitForNewPhone(r: Room): Promise<void> {
  const { client } = livekit()
  const already = [...r.remoteParticipants.values()].some((p) => p.identity.endsWith(':new'))
  if (already) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { r.off(client.RoomEvent.ParticipantConnected, on); reject(new Error('timeout')) }, 30 * 60_000)
    const on = (p: { identity: string }) => { if (p.identity.endsWith(':new')) { clearTimeout(timer); r.off(client.RoomEvent.ParticipantConnected, on); resolve() } }
    r.on(client.RoomEvent.ParticipantConnected, on)
  })
}

export async function cancelTransfer(): Promise<void> {
  try { await room?.disconnect() } catch { /* ignore */ }
  room = null
  set({ role: null, phase: 'idle', progress: 0, qr: null, error: null, summary: null })
}

/** New phone: scan → join → receive → open → import chats, settings and media. */
export async function startReceiving(qrText: string, userId: string): Promise<void> {
  const parsed = parseTransferQr(qrText)
  if (!parsed) { set({ role: 'receive', phase: 'failed', error: 'bad code' }); return }
  set({ role: 'receive', phase: 'receiving', progress: 0, error: null, summary: null })
  let r: Room | null = null
  try {
    const j = await chatTransferApi.join(parsed.code)
    r = await connectTransfer(j.livekit.url, j.livekit.token)
    const got = await receiveFile(r, (p) => set({ progress: p.total ? p.done / p.total : 0 }))
    set({ phase: 'applying' })
    const { header, media } = unpackChats(openPackage(got.bytes, parsed.key))
    if (header.userId !== userId) throw new Error('other account')
    const n = await importRawMessages(header.messages)
    const keep = Object.entries(header.stores).filter(([k]) => PER_ACCOUNT_KEYS.includes(k))
    if (keep.length) await AsyncStorage.multiSet(keep)
    for (const m of media) { try { writeLocalMedia(m.name, m.bytes) } catch { /* skip */ } }
    await rehydrateStores()
    useMessageStore.getState().reset()
    await useMessageStore.getState().hydrate()
    set({ phase: 'done', progress: 1, summary: { messages: n, media: media.length } })
  } catch (e) {
    set({ phase: 'failed', error: e instanceof Error ? e.message : String(e) })
  } finally {
    try { await r?.disconnect() } catch { /* ignore */ }
  }
}
