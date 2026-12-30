import { apiGet, apiPost, http, unwrap } from '../../core/http/client'
import { messagingApi } from '../../modules/messaging'
import { getIdentity } from '../../core/crypto/keystore'
import { parseBundle, sealFor } from '../../core/crypto/e2ee'
import { useAuthStore } from '../../core/auth/authStore'
import { useMessageStore } from './messageStore'
import { keyEnvelope, pickHistory, sealBundle, type HistoryMessage } from './historyBundle'

/**
 * After linking ExiWave Web, hand it the recent chat history so it isn't empty (like WhatsApp does when you link a
 * computer). Runs in the background: waits for the new device to publish its keys, encrypts the history with a fresh
 * key, seals that key to the new device only, uploads the encrypted parts and tells the device it can import them.
 * The server stores only ciphertext and deletes it after import (24 h at most). Failures are silent: the web device
 * simply starts with new messages only, as before.
 */
let running: string | null = null

async function waitForKeys(myId: string, deviceId: string, ms = 120_000) {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    try {
      const d = (await messagingApi.keys(myId)).devices.find((x) => x.deviceId === deviceId)
      if (d?.identityKey && d.signedPrekey) return d
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 2500))
  }
  return null
}

export async function startHistorySync(targetDeviceId: string): Promise<{ sent: number } | null> {
  if (running === targetDeviceId) return null
  running = targetDeviceId
  try {
    const myId = useAuthStore.getState().userId
    if (!myId) return null
    const identity = await getIdentity(myId)
    if (!identity) return null
    const device = await waitForKeys(myId, targetDeviceId)
    if (!device) return null
    const messages = pickHistory(useMessageStore.getState().byConversation as unknown as Record<string, HistoryMessage[]>)
    if (!messages.length) return { sent: 0 }
    const { key, parts, totalBytes } = sealBundle(messages)
    const sealedKey = sealFor(identity, parseBundle(device), keyEnvelope(key))
    const sync = await apiPost<{ id: string }>('/history-sync', { toDeviceId: targetDeviceId, sealedKey, totalChunks: parts.length, totalBytes })
    for (let i = 0; i < parts.length; i++) {
      const res = await http.put(`/history-sync/${sync.id}/chunks/${i}`, parts[i], { headers: { 'Content-Type': 'application/octet-stream' }, transformRequest: [(d) => d] })
      unwrap(res.data)
    }
    await apiPost(`/history-sync/${sync.id}/complete`)
    return { sent: messages.length }
  } catch {
    return null
  } finally {
    running = null
  }
}

/** Unused on the phone itself; exported for the Linked devices screen to show a pending hand-over if needed. */
export const historySyncApi = { incoming: () => apiGet<unknown[]>('/history-sync/incoming') }

/**
 * 24 Dec (tester row 2): ExiWave Web can ask for the history again ("Get chats from phone"). The server sends this
 * frame only to the account's own phones, naming the asking device; the phone checks that device is one of its own
 * linked devices (startHistorySync seals the key to that device's published keys only).
 */
export function handleHistoryRequest(frame: { type: string; data?: Record<string, unknown> }): boolean {
  if (frame.type !== 'history-sync.request') return false
  const id = typeof frame.data?.deviceId === 'string' ? frame.data.deviceId : null
  if (id && /^[0-9a-f-]{36}$/i.test(id)) void startHistorySync(id)
  return true
}
