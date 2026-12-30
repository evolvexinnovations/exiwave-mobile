import { blockedReason } from './fileSafety'
import { openInViewer } from '../files/openInViewer'
import { useMediaPrefs, mediaKindOf, autoDownloadAllowed } from './mediaPrefs'
import { currentNetwork } from './network'
import { useEffect, useMemo, useState } from 'react'
import { Buffer } from 'buffer'
import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { transfersApi } from '../../modules/transfers'
import { localUriIfExists, saveLocal, saveLocalFromFile } from './localMedia'
import { useAuthStore } from '../../core/auth/authStore'
import { openMediaBytesAsync, openFileAsync, hasNativeFileOpen } from './mediaCrypto'
import { useMessageStore } from './messageStore'
import { transferIsPrivate } from './privacyGate'
import { onConnectivityRestored } from '../../core/network/connectivity'
import { spaceOfChatNow, useSpacePrefs } from '../spaces/spacePrefs'
import { spaceAllowsAutoDownload } from '../spaces/spaceModel'
import { retryDelayMs } from './mediaRetry'

/**
 * The relay keeps an attachment until someone completes its transfer. Once the RECIPIENT of a direct
 * message has it saved on the phone, the server copy is no longer needed: complete it so it is deleted
 * now instead of lingering until expiry. Never for our own messages (the other person may not have it
 * yet) and never for groups (the server lets only the sender end those; others may still need it).
 */
export function releaseRelayCopy(transferId: string): void {
  const me = useAuthStore.getState().userId
  if (!me) return
  transfersApi.meta(transferId)
    .then(async (t) => {
      if (t.recipientUserId !== me || t.senderId === me || t.groupId || t.purpose === 'status') return
      // The server deletes its copy only once EVERY device of mine has it (V25), so this is per device.
      return transfersApi.complete(transferId)
    })
    .catch(() => { /* best effort: expiry removes it anyway */ })
}


/** Download an attachment once and keep it on the phone; returns its file:// URI. */
/** The key for an encrypted attachment, from the (end-to-end encrypted) message that carries it. */
const keyCache = new Map<string, { mediaKey: string; mediaNonce: string }>()
export function mediaKeyFor(transferId: string): { mediaKey: string; mediaNonce: string } | null {
  const hit = keyCache.get(transferId)
  if (hit) return hit
  for (const msgs of Object.values(useMessageStore.getState().byConversation)) {
    for (const m of msgs) {
      if (m.body.transferId === transferId && m.body.mediaKey && m.body.mediaNonce) {
        const k = { mediaKey: m.body.mediaKey, mediaNonce: m.body.mediaNonce }
        keyCache.set(transferId, k)
        return k
      }
    }
  }
  return null
}

export async function fetchAndKeep(transferId: string, fileName?: string, mime?: string, check?: (bytes: Uint8Array) => void): Promise<string> {
  const k = mediaKeyFor(transferId)
  // 21 Dec (file/PDF crash: out of memory): download straight to a file and open it file → file natively, so a
  // large file never sits in memory (it used to arrive as base64 text, then a byte copy, then a decrypted copy).
  if (k && hasNativeFileOpen()) {
    const cipher = new File(Paths.cache, `exi-dl-${transferId}.bin`)
    const plain = new File(Paths.cache, `exi-plain-${transferId}.bin`)
    try {
      await transfersApi.downloadToFile(transferId, cipher)
      const ok = await openFileAsync(cipher.uri, plain.uri, k.mediaKey, k.mediaNonce)
      if (ok === false) throw new Error('This file could not be decrypted.')
      if (ok === true) {
        if (check) { const h = plain.open(); try { check(h.readBytes(Math.min(plain.size ?? 0, 1024 * 1024))) } finally { h.close() } }
        const uri = await saveLocalFromFile(transferId, plain, fileName, mime) // a copy: the temp file is removed below
        releaseRelayCopy(transferId)
        return uri
      }
    } finally {
      try { if (cipher.exists) cipher.delete() } catch { /* cache */ }
      try { if (plain.exists) plain.delete() } catch { /* cache */ }
    }
  }
  const raw = new Uint8Array(await transfersApi.download(transferId))
  // Encrypted on the sender's phone (current apps): open it here. No key = an older plaintext upload.
  const bytes = k ? await openMediaBytesAsync(raw, k.mediaKey, k.mediaNonce) : raw
  if (!bytes) throw new Error('This file could not be decrypted.')
  check?.(bytes)
  const uri = saveLocal(transferId, bytes, fileName, mime)
  releaseRelayCopy(transferId)
  return uri
}

/** Open an attachment in the phone's viewer app (share sheet as fallback), local-first (fetch once, then keep forever on-device). */
export async function openStoredAttachment(transferId?: string, fileName?: string, mime?: string): Promise<void> {
  if (!transferId) return
  if (blockedReason(fileName, mime)) throw new Error(blockedReason(fileName, mime)!)
  let uri = localUriIfExists(transferId, fileName)
  if (!uri) {
    uri = await fetchAndKeep(transferId, fileName, mime, (bytes) => { const why = blockedReason(fileName, mime, bytes); if (why) throw new Error(why) })
  }
  await openInViewer(uri, mime, fileName)
}

/** Relay limit and accepted types — mirrors the backend `transfer` config. */
// The relay caps a blob at 25 MiB; encryption adds a 16-byte tag, so leave room for it.
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024 - 64
export const ALLOWED_MIME = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'video/mp4', 'video/3gpp',
  'audio/aac', 'audio/mp4', 'audio/ogg', 'audio/mpeg',
  'application/pdf', 'application/octet-stream', 'application/zip', 'text/plain'
])

export function isImageMime(mime?: string): boolean {
  return !!mime && mime.startsWith('image/')
}

export function base64ToBytes(b64: string): Uint8Array {
  return new Uint8Array(Buffer.from(b64, 'base64'))
}

export function dataUri(mime: string, b64: string): string {
  return `data:${mime};base64,${b64}`
}

export function humanSize(bytes?: number): string {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/**
 * Resolves an attachment to a displayable file:// URI, local-first. Order: the sender's own fresh
 * `localUri` → the permanent on-device copy → a one-time download from the relay, which is then
 * written to the permanent store so it never has to be fetched again. Works for images and video
 * (expo-image / expo-video both accept a file:// URI).
 */
/** `chatKey` (23 Dec): the chat it's in, so Group / Circle settings → Media Auto-Download applies. */
export function useTransferMedia(transferId: string | undefined, mimeType: string | undefined, localUri?: string, fileName?: string, chatKey?: string) {
  // 30 Dec (owner: a channel status opened a second time stayed on a spinner): the screen keeps this hook while it
  // moves from one status to the next, and the hook used to remember only the first one - a later status whose file was
  // already on the phone (seen before) never got shown. Everything is now kept per transfer, and the on-phone copy is
  // looked up for whichever transfer is current.
  const local = useMemo(() => localUri ?? (transferId ? localUriIfExists(transferId, fileName) : null), [localUri, transferId, fileName])
  const [fetched, setFetched] = useState<{ id: string; uri: string } | null>(null)
  const uri = local ?? (fetched && fetched.id === transferId ? fetched.uri : null)
  const [errorFor, setErrorFor] = useState<string | null>(null)
  const error = !!transferId && errorFor === transferId
  // Media auto-download (Settings → Storage and data): when the rule says no, wait for a tap.
  const [manualFor, setManualFor] = useState<string | null>(null)
  const manual = !!transferId && manualFor === transferId
  const [forcedFor, setForcedFor] = useState<string | null>(null)
  const forced = !!transferId && forcedFor === transferId
  const loading = !uri && !error && !!transferId && !manual
  // 5 Dec (owner): a photo that failed while offline stayed blank after the internet came back. Failed
  // downloads now try again when the connection returns, and a few times on their own (short, then longer).
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!transferId) return
    if (localUri || localUriIfExists(transferId, fileName)) return // already have a usable copy
    let alive = true
    void (async () => {
      if (!forced) {
        const rules = useMediaPrefs.getState()
        // Advanced chat privacy: photos, videos and files in that chat wait for a tap instead of downloading by themselves.
        const network = await currentNetwork()
        const space = spaceOfChatNow(chatKey)
        const spaceOk = !space || spaceAllowsAutoDownload(useSpacePrefs.getState()[space].autoDl, network)
        if (transferIsPrivate(transferId) || !spaceOk || !autoDownloadAllowed(mediaKindOf(mimeType), network, rules)) { if (alive) setManualFor(transferId); return }
      }
      try { const u = await fetchAndKeep(transferId, fileName, mimeType); if (alive) { setFetched({ id: transferId, uri: u }); setManualFor(null); setErrorFor(null) } }
      catch { if (alive) setErrorFor(transferId) }
    })()
    return () => { alive = false }
  }, [transferId, fileName, localUri, forced, attempt]) // eslint-disable-line react-hooks/exhaustive-deps

  useRetryWhileFailed(error && !uri, attempt, () => { setErrorFor(null); setAttempt((n) => n + 1) })

  const download = () => { setManualFor(null); setErrorFor(null); setForcedFor(transferId ?? null); setAttempt((n) => n + 1) }
  return { uri, loading, error, needsTap: manual && !uri, download }
}

/** Same local-first resolution, for audio/voice playback (which needs a real file path). */
export function useTransferFile(transferId: string | undefined, fileName: string | undefined, localUri?: string) {
  // 30 Dec: kept per transfer, like useTransferMedia (a reused player showed the previous file / stayed empty).
  const local = useMemo(() => localUri ?? (transferId ? localUriIfExists(transferId, fileName) : null), [localUri, transferId, fileName])
  const [fetched, setFetched] = useState<{ id: string; uri: string } | null>(null)
  const uri = local ?? (fetched && fetched.id === transferId ? fetched.uri : null)
  const [errorFor, setErrorFor] = useState<string | null>(null)
  const error = !!transferId && errorFor === transferId

  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!transferId) return
    if (localUri || localUriIfExists(transferId, fileName)) return
    let alive = true
    fetchAndKeep(transferId, fileName, undefined)
      .then((u) => { if (alive) { setFetched({ id: transferId, uri: u }); setErrorFor(null) } })
      .catch(() => { if (alive) setErrorFor(transferId) })
    return () => { alive = false }
  }, [transferId, fileName, localUri, attempt])
  useRetryWhileFailed(error && !uri, attempt, () => { setErrorFor(null); setAttempt((n) => n + 1) })

  return { uri, error }
}

export function formatDuration(ms?: number): string {
  if (!ms || ms < 0) return '0:00'
  const total = Math.round(ms / 1000)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/**
 * While a download has failed: try again as soon as the connection comes back, and on a timer a few times
 * (see mediaRetry). Stops when it works or the view goes away.
 */
function useRetryWhileFailed(failed: boolean, attempt: number, retry: () => void) {
  useEffect(() => {
    if (!failed) return
    const off = onConnectivityRestored(retry)
    const wait = retryDelayMs(attempt)
    const timer = wait === null ? null : setTimeout(retry, wait)
    return () => { off(); if (timer) clearTimeout(timer) }
  }, [failed, attempt]) // eslint-disable-line react-hooks/exhaustive-deps
}
