import { messagingApi } from '../../modules/messaging'
import { transfersApi } from '../../modules/transfers'
import { newClientMessageId } from '../../core/crypto/envelope'
import { useAuthStore } from '../../core/auth/authStore'
import { sealForUsers, forgetDevices, E2EE_MARKER } from './secureSend'
import { listLocalMedia, readLocalMedia } from './localMedia'
import { sealMediaAsync, SEALED_NAME, SEALED_TYPE } from './mediaCrypto'
import { MAX_HANDOFF_BYTES, MEDIA_REPLY, mayServe, storedNameFor, type MediaReplyItem, type MediaRequestItem } from './mediaHandoffModel'

/**
 * 30 Dec: my ExiWave Web asked for files the relay no longer has (it keeps them only until every device has them, 72 h
 * at most). This phone keeps every attachment for good (localMedia.ts), so it uploads a fresh copy of each — sealed
 * with a NEW key, addressed to myself only — and tells my other devices where it is and how to open it. Nothing is
 * served to anyone but my own devices: the request must come from my own account (checked by the caller) and the
 * reply is sealed only for my devices.
 */
const servedAt = new Map<string, number>()
let pending: Promise<void> = Promise.resolve()

export function serveMediaRequest(items: readonly MediaRequestItem[]): Promise<void> {
  if (!items.length) return pending
  pending = pending.then(() => serve(items)).catch(() => {})
  return pending
}

/** Background sync waits for this so Android doesn't suspend the app mid-upload. */
export function mediaHandoffIdle(): Promise<void> { return pending }

async function serve(items: readonly MediaRequestItem[]): Promise<void> {
  const { userId: myId, deviceId } = useAuthStore.getState()
  if (!myId) return
  const names = listLocalMedia().map((f) => f.name)
  const replies: MediaReplyItem[] = []
  for (const it of items) {
    const now = Date.now()
    if (!mayServe(servedAt.get(it.transferId), now)) continue
    servedAt.set(it.transferId, now)
    const name = storedNameFor(names, it.transferId)
    const bytes = name ? await readLocalMedia(name) : null
    if (!bytes || bytes.length === 0 || bytes.length > MAX_HANDOFF_BYTES) { replies.push({ of: it.transferId, missing: true }); continue }
    try {
      const sealed = await sealMediaAsync(bytes)
      const created = await transfersApi.create({ recipientUserId: myId, fileName: SEALED_NAME, contentType: SEALED_TYPE, size: sealed.cipher.length })
      await transfersApi.upload(created.id, sealed.cipher)
      // This phone already has the file: say so, so the relay drops its copy as soon as my web has it too.
      await transfersApi.complete(created.id).catch(() => {})
      replies.push({ of: it.transferId, transferId: created.id, mediaKey: sealed.mediaKey, mediaNonce: sealed.mediaNonce, size: bytes.length })
    } catch {
      servedAt.delete(it.transferId) // try again on the next request
    }
  }
  if (!replies.length) return
  forgetDevices(myId)
  const body = { mediaReply: replies, to: myId, sentAt: new Date().toISOString() }
  const deviceCiphertexts = await sealForUsers([myId], JSON.stringify(body))
  delete deviceCiphertexts[deviceId ?? '']
  if (!Object.keys(deviceCiphertexts).length) return
  await messagingApi.sendDirect({ recipientUserId: myId, clientMessageId: newClientMessageId(), contentType: MEDIA_REPLY, ciphertext: E2EE_MARKER, deviceCiphertexts })
}
