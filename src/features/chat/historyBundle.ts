/**
 * Pure helpers for handing chat history to a newly linked device (ExiWave Web): pick what goes in, encrypt it with a fresh
 * key and cut it into parts. No React Native imports, so it can be unit-tested. The phone → server → web plumbing is in
 * historySync.ts; the key is sealed to the new device's own public keys, so the server never sees the history.
 */
import nacl from 'tweetnacl'
import { decodeUTF8, encodeBase64 } from 'tweetnacl-util'

export interface HistoryMessage {
  id: string; envelopeId: string | null; conversationKey: string; fromMe: boolean; senderId: string
  body: Record<string, unknown> & { sentAt: string; viewOnce?: boolean }
  sentAt: string; state: string; reactions?: Record<string, string>; pinnedAt?: string; edited?: boolean; deleted?: boolean
  undecryptable?: boolean; localUri?: string; receipts?: Record<string, unknown>
}

export const HISTORY_DAYS = 90
export const PER_CHAT = 500
export const MAX_MESSAGES = 20000
export const CHUNK_BYTES = 768 * 1024

/**
 * What goes to the new device: the latest messages of every chat from the last 90 days (WhatsApp similarly sends
 * "recent" history). Never: view-once media, messages this phone couldn't decrypt, local file paths.
 */
export function pickHistory(byConversation: Record<string, HistoryMessage[]>, now = Date.now()): HistoryMessage[] {
  const since = new Date(now - HISTORY_DAYS * 86_400_000).toISOString()
  const out: HistoryMessage[] = []
  for (const list of Object.values(byConversation)) {
    const keep = list.filter((m) => !m.undecryptable && !m.body?.viewOnce && m.sentAt >= since && m.state !== 'sending' && m.state !== 'failed')
      .sort((a, b) => a.sentAt.localeCompare(b.sentAt)).slice(-PER_CHAT)
    for (const m of keep) {
      const { localUri: _l, receipts, undecryptable: _u, ...rest } = m
      void _l; void _u
      out.push({ ...rest, ...(receipts ? { memberReceipts: receipts } : {}) } as HistoryMessage)
    }
  }
  out.sort((a, b) => a.sentAt.localeCompare(b.sentAt))
  return out.slice(-MAX_MESSAGES)
}

/** Encrypt the bundle with a fresh 32-byte key (secretbox: nonce || ciphertext) and split it into upload parts. */
export function sealBundle(messages: HistoryMessage[], createdAt = new Date().toISOString()): { key: Uint8Array; parts: Uint8Array[]; totalBytes: number } {
  const key = nacl.randomBytes(32)
  const nonce = nacl.randomBytes(24)
  const plain = decodeUTF8(JSON.stringify({ v: 1, createdAt, messages }))
  const box = nacl.secretbox(plain, nonce, key)
  const all = new Uint8Array(nonce.length + box.length)
  all.set(nonce, 0); all.set(box, nonce.length)
  const parts: Uint8Array[] = []
  for (let i = 0; i < all.length; i += CHUNK_BYTES) parts.push(all.slice(i, i + CHUNK_BYTES))
  return { key, parts, totalBytes: all.length }
}

/** What is sealed to the new device: the bundle key (and a format version). */
export function keyEnvelope(key: Uint8Array): string { return JSON.stringify({ v: 1, kind: 'history-key', key: encodeBase64(key) }) }
