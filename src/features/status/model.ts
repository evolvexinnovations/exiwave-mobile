import { useEffect, useMemo, useState } from 'react'
import { statusPublishAt } from './statusSchedule'
import { currentAudience, currentAllowShare } from './statusPrivacy'
import { withAllowShare } from './r1116Model'
import { assertAudience, type StatusAudience } from './audience'
import nacl from 'tweetnacl'
import { encodeBase64, decodeBase64, decodeUTF8, encodeUTF8 } from 'tweetnacl-util'
import * as Crypto from 'expo-crypto'
import { transfersApi, UploadCancelled } from '../../modules/transfers'
import { statusApi } from '../../modules/status'
import type { OwnStatus, StatusItem } from '../../modules/types'
import { File, FileMode, Paths } from 'expo-file-system'
import { localFile, localUriIfExists, saveLocal } from '../chat/localMedia'
import { chunkCount, chunkNonce, chunkSpan, plainChunkFor, plainSizeOf, sealedSize, TAG_BYTES } from './chunkCrypto'
import { secretboxAsync, secretboxOpenAsync } from '../../core/crypto/secretboxCore'
import { archiveStatus } from './statusArchive'

/**
 * Status content model + media crypto.
 *
 * Security model (kept from the backend's StatusService): the server stores one opaque payload per
 * status and enforces WHO may read it (author's contacts, minus blocks, filtered by the audience rule;
 * deleted at the 24 h expiry). This module adds photo/video on top without changing that model:
 *
 *   • The media bytes are encrypted on-device with a fresh random XSalsa20-Poly1305 key (TweetNaCl
 *     secretbox — the same primitive chat messages use) and ONLY the ciphertext goes to the relay as an
 *     `application/octet-stream` transfer with purpose "status". The relay never sees a pixel.
 *   • The key + nonce travel inside the status payload, which the server hands out solely to the
 *     status audience and which the relay reuses to gate the media download (same audience check).
 *   • The payload itself is framed as base64(JSON) like the existing text statuses (there is no
 *     per-recipient status key infrastructure yet, so a "status payload" is confidential against other
 *     users, but not against the server — exactly as text statuses were before). Upgrading the
 *     payload framing to per-device E2E later only needs `encodeStatusBody`/`decodeStatusBody`
 *     swapped; the media encryption already assumes an untrusted relay.
 */

nacl.setPRNG((out, n) => { out.set(Crypto.getRandomBytes(n)) })

export type StatusKind = 'text' | 'image' | 'video' | 'voice'

export interface StatusBody {
  kind?: StatusKind            // absent on legacy posts = text
  text?: string                // text status body, or the caption of a media status
  bg?: string                  // text status background (hex), one of TEXT_BACKGROUNDS
  /** 17 Dec (tester TC43): text status look — font style and alignment. Older apps ignore them (bold, centred). */
  font?: StatusFont
  align?: StatusAlign
  /** Media statuses: the relay transfer holding the encrypted bytes + how to open them. */
  transferId?: string
  mimeType?: string
  size?: number
  width?: number
  height?: number
  durationMs?: number
  mediaKey?: string            // base64, 32 bytes (secretbox key)
  mediaNonce?: string          // base64, 24 bytes (secretbox nonce; the BASE nonce when `chunk` is set)
  /** Large videos: encrypted in pieces of this many plain bytes (see chunkCrypto). Absent = one piece. */
  chunk?: number
  /** Voice statuses: 28 waveform bars (0–31). */
  wave?: number[]
  /** Status mentions (contract §8): userIds, max 10. */
  mentions?: string[]
  /** The author turned "Allow sharing" off: viewers get no Share / Save (absent = allowed). */
  allowShare?: boolean
  /** 10 Dec: official-announcement media only - a plain, already-public URL (CloudFront), not an
   *  encrypted relay transfer: this account's status is deliberately plaintext, same as its text (see
   *  postAnnouncement). Rendered directly in place of the transferId+mediaKey decrypt flow below. */
  mediaUrl?: string
  sentAt: string
}

export * from './statusRules'
import { isActive, TEXT_MAX_CHARS, MAX_VIDEO_BYTES, IN_MEMORY_MAX_BYTES } from './statusRules'
import { withTrustedMedia } from '../official/officialAccount'

/** Seconds an image/text story stays on screen. */
export const STILL_SECONDS = 5

export const TEXT_BACKGROUNDS = ['#4F6BFF', '#7C3AED', '#0EA5E9', '#16A34A', '#F97316', '#EC4899', '#0F172A', '#B45309'] as const

export { STATUS_FONTS, STATUS_ALIGNS, nextOf, statusFontStyle, type StatusFont, type StatusAlign } from './textLook'
import type { StatusFont, StatusAlign } from './textLook'

export function encodeStatusBody(body: StatusBody): string {
  return encodeBase64(decodeUTF8(JSON.stringify(body)))
}

export function decodeStatusBody(ciphertext: string): StatusBody | null {
  try {
    const b = JSON.parse(encodeUTF8(decodeBase64(ciphertext))) as StatusBody
    if (!b || typeof b !== 'object') return null
    if (!b.kind) b.kind = b.transferId ? (b.mimeType?.startsWith('video/') ? 'video' : 'image') : 'text'
    return b
  } catch { return null }
}

export function kindOf(body: StatusBody | null): StatusKind {
  return body?.kind ?? 'text'
}

// ---- media crypto ----

export interface SealedMedia { ciphertext: Uint8Array; mediaKey: string; mediaNonce: string }

/** Encrypt media bytes with a fresh random key; the key/nonce go into the status payload. */
export function sealMedia(plain: Uint8Array): SealedMedia {
  const key = nacl.randomBytes(nacl.secretbox.keyLength)
  const nonce = nacl.randomBytes(nacl.secretbox.nonceLength)
  return { ciphertext: nacl.secretbox(plain, nonce, key), mediaKey: encodeBase64(key), mediaNonce: encodeBase64(nonce) }
}

/** sealMedia off the JS thread (native when available). */
export async function sealMediaAsync(plain: Uint8Array): Promise<SealedMedia> {
  const key = nacl.randomBytes(nacl.secretbox.keyLength)
  const nonce = nacl.randomBytes(nacl.secretbox.nonceLength)
  return { ciphertext: await secretboxAsync(plain, nonce, key), mediaKey: encodeBase64(key), mediaNonce: encodeBase64(nonce) }
}

export async function openMediaAsync(ciphertext: Uint8Array, mediaKey: string, mediaNonce: string): Promise<Uint8Array | null> {
  try { return await secretboxOpenAsync(ciphertext, decodeBase64(mediaNonce), decodeBase64(mediaKey)) } catch { return null }
}

export function openMedia(ciphertext: Uint8Array, mediaKey: string, mediaNonce: string): Uint8Array | null {
  try { return nacl.secretbox.open(ciphertext, decodeBase64(mediaNonce), decodeBase64(mediaKey)) } catch { return null }
}

/** Local store name for a status' decrypted media — distinct from chat transfers, with an extension so players open it. */
export function statusFileName(transferId: string, mime?: string): string {
  const ext = mime?.startsWith('video/') ? 'mp4' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : mime === 'image/gif' ? 'gif' : 'jpg'
  return `status_${transferId.slice(0, 8)}.${ext}`
}
const LOCAL_PREFIX = 'status_'

export function statusLocalUri(transferId: string, mime?: string): string | null {
  return localUriIfExists(LOCAL_PREFIX + transferId, statusFileName(transferId, mime))
}

export function saveStatusLocal(transferId: string, plain: Uint8Array, mime?: string): string {
  return saveLocal(LOCAL_PREFIX + transferId, plain, statusFileName(transferId, mime), mime)
}

function statusTarget(transferId: string, mime?: string): File {
  return localFile(LOCAL_PREFIX + transferId, statusFileName(transferId, mime))
}

const yieldToUi = () => new Promise<void>((r) => setTimeout(r, 0))

/**
 * Large video (body.chunk set): download the encrypted file to the cache (never into memory), then open it
 * piece by piece into the status store. Any bad piece = nothing is kept ("Could not decrypt").
 */
async function resolveChunked(body: StatusBody): Promise<string> {
  const tid = body.transferId!
  const key = decodeBase64(body.mediaKey!)
  const base = decodeBase64(body.mediaNonce!)
  const plainChunk = body.chunk!
  const enc = new File(Paths.cache, `status_${tid}.enc`)
  const tmp = new File(Paths.cache, `status_${tid}.part`)
  try {
    await transfersApi.downloadToFile(tid, enc)
    const plainSize = plainSizeOf(enc.size, plainChunk)
    if (plainSize === null) throw new Error('Could not decrypt')
    try { if (tmp.exists) tmp.delete() } catch { /* ignore */ }
    tmp.create()
    const rd = enc.open(FileMode.ReadOnly)
    const wr = tmp.open(FileMode.WriteOnly)
    try {
      const n = chunkCount(plainSize, plainChunk)
      for (let i = 0; i < n; i++) {
        const span = chunkSpan(i, plainSize, plainChunk)
        rd.offset = span.sealedOffset
        const sealed = rd.readBytes(span.sealedLength)
        const plain = sealed.length === span.sealedLength ? await secretboxOpenAsync(sealed, chunkNonce(base, i, span.last), key) : null
        if (!plain) throw new Error('Could not decrypt')
        wr.writeBytes(plain)
        if (i % 2 === 1) await yieldToUi() // keep the screen responsive on long videos
      }
    } finally { try { rd.close() } catch { /* ignore */ } try { wr.close() } catch { /* ignore */ } }
    const dest = statusTarget(tid, body.mimeType)
    try { if (dest.exists) dest.delete() } catch { /* ignore */ }
    tmp.move(dest)
    return dest.uri
  } finally {
    try { if (enc.exists) enc.delete() } catch { /* ignore */ }
    try { if (tmp.exists) tmp.delete() } catch { /* ignore */ }
  }
}

/** Download + decrypt a status' media once, then serve the on-device copy. */
export async function resolveStatusMedia(body: StatusBody): Promise<string> {
  if (!body.transferId || !body.mediaKey || !body.mediaNonce) throw new Error('No media')
  const existing = statusLocalUri(body.transferId, body.mimeType)
  if (existing) return existing
  if (body.chunk) return resolveChunked(body)
  const ab = await transfersApi.download(body.transferId)
  const plain = await openMediaAsync(new Uint8Array(ab), body.mediaKey, body.mediaNonce)
  if (!plain) throw new Error('Could not decrypt')
  return saveStatusLocal(body.transferId, plain, body.mimeType)
}

export function useStatusMedia(body: StatusBody | null, retry = 0): { uri: string | null; loading: boolean; error: boolean } {
  // 10 Dec: official announcement media - already a plain public URL, nothing to fetch or decrypt. Every
  // hook below still runs unconditionally (body/kind changes between stories in the same viewer, so an
  // early return here would violate the Rules of Hooks) but is a no-op whenever mediaUrl is set.
  const officialUrl = body?.mediaUrl ?? null
  const tid = officialUrl ? undefined : body?.transferId
  const mime = body?.mimeType
  const key = tid ? `${tid}:${retry}` : null
  // What a download produced, kept with the story it belongs to (so the next story never shows the last one).
  const [loaded, setLoaded] = useState<{ key: string; uri: string | null; error: boolean } | null>(null)
  // Already on this phone? (checked once per story/retry and after each download, not on every render)
  const have = useMemo(() => (tid ? statusLocalUri(tid, mime) : null), [tid, mime, retry, loaded])
  useEffect(() => {
    if (!tid || !body?.transferId || !key || statusLocalUri(body.transferId, body.mimeType)) return
    let alive = true
    resolveStatusMedia(body).then((u) => { if (alive) setLoaded({ key, uri: u, error: false }) }).catch(() => { if (alive) setLoaded({ key, uri: null, error: true }) })
    return () => { alive = false }
  }, [tid, retry])
  if (officialUrl) return { uri: officialUrl, loading: false, error: false }
  const mine = loaded && loaded.key === key ? loaded : null
  const uri = have ?? mine?.uri ?? null
  const error = !uri && !!mine?.error
  return { uri, loading: !!tid && !uri && !error, error }
}

// ---- posting ----

/**
 * `bytes` = the media in memory. For a video larger than IN_MEMORY_MAX_BYTES `bytes` is empty and `file`
 * points at it instead: it is then read, encrypted and uploaded one piece at a time.
 */
export interface MediaDraft { bytes: Uint8Array; file?: { uri: string; size: number }; mimeType: string; width?: number; height?: number; durationMs?: number; caption?: string; wave?: number[]; bg?: string; mentions?: string[] }

/**
 * How big a status video may be (TC-151): the server's status-video limit when it stores large videos
 * directly (50 MiB by default), otherwise the relay limit as before. Asked once per app run.
 * Minus the 16-byte encryption tag (the limit applies to the encrypted upload).
 */
let limitsCache: Promise<{ relay: number; statusVideo: number; partSize: number }> | null = null
export function statusUploadLimits(): Promise<{ relay: number; statusVideo: number; partSize: number }> {
  if (!limitsCache) {
    limitsCache = transfersApi.limits()
      .then((l) => ({ relay: l.relayMaxBytes, statusVideo: Math.max(l.statusVideoMaxBytes, l.relayMaxBytes), partSize: l.partSize }))
      .catch(() => { limitsCache = null; return { relay: MAX_VIDEO_BYTES + 64, statusVideo: MAX_VIDEO_BYTES + 64, partSize: 0 } })
  }
  return limitsCache
}
/**
 * Largest plain video. Videos kept in memory pay one 16-byte tag; pieces pay 16 bytes each, so the
 * margin grows with the number of pieces.
 */
export async function statusVideoMaxPlainBytes(): Promise<number> {
  const l = await statusUploadLimits()
  if (l.statusVideo <= IN_MEMORY_MAX_BYTES || l.partSize <= TAG_BYTES) return Math.min(l.statusVideo, IN_MEMORY_MAX_BYTES) - 64
  const pieces = Math.ceil(l.statusVideo / l.partSize) + 1
  return l.statusVideo - pieces * TAG_BYTES - 64
}

/** The video for posting: in memory when small, by file when large (never both). */
export async function videoPayload(uri: string, knownSize?: number): Promise<{ bytes: Uint8Array; file?: { uri: string; size: number } }> {
  const f = new File(uri)
  const size = knownSize && knownSize > 0 ? knownSize : (() => { try { return f.size } catch { return 0 } })()
  if (size > IN_MEMORY_MAX_BYTES) return { bytes: new Uint8Array(0), file: { uri, size } }
  return { bytes: await f.bytes() }
}

/** Large video: read → encrypt → upload one storage part at a time (bounded memory, same encryption). */
async function postLargeVideo(draft: MediaDraft, opts: UploadOpts): Promise<{ transferId: string; mediaKey: string; mediaNonce: string; chunk: number; size: number }> {
  const src = draft.file!
  const { partSize } = await statusUploadLimits()
  if (partSize <= TAG_BYTES) throw new Error('Large videos are not available right now')
  const plainChunk = plainChunkFor(partSize)
  const key = nacl.randomBytes(nacl.secretbox.keyLength)
  const base = nacl.randomBytes(nacl.secretbox.nonceLength)
  const handle = new File(src.uri).open(FileMode.ReadOnly)
  try {
    if (opts.signal?.aborted) throw new UploadCancelled()
    const created = await transfersApi.create({ purpose: 'status', fileName: 'status.bin', contentType: 'application/octet-stream', size: sealedSize(src.size, plainChunk) })
    if (created.storage !== 's3') { void transfersApi.complete(created.id).catch(() => {}); throw new Error('Large videos are not available right now') }
    try {
      await transfersApi.uploadParts(created.id, async (p) => {
        const i = Math.round(p.offset / partSize)
        const span = chunkSpan(i, src.size, plainChunk)
        if (span.sealedOffset !== p.offset || span.sealedLength !== p.length) throw new Error('Part size mismatch')
        handle.offset = span.plainOffset
        const plain = handle.readBytes(span.plainLength)
        if (plain.length !== span.plainLength) throw new Error('The video changed while posting')
        return secretboxAsync(plain, chunkNonce(base, i, span.last), key)
      }, { signal: opts.signal, onProgress: (a, b) => opts.onProgress?.(b ? a / b : 0) })
    } catch (e) {
      if (e instanceof UploadCancelled) void transfersApi.abortParts(created.id).catch(() => {})
      throw e
    }
    return { transferId: created.id, mediaKey: encodeBase64(key), mediaNonce: encodeBase64(base), chunk: plainChunk, size: src.size }
  } finally { try { handle.close() } catch { /* ignore */ } }
}

export interface UploadOpts { onProgress?: (fraction: number) => void; signal?: AbortSignal }

/** Encrypt → upload (purpose status) → post the status referencing the transfer. Keeps a local plaintext copy for the author. */
export async function postMediaStatus(kind: 'image' | 'video' | 'voice', draft: MediaDraft, who: { audience: StatusAudience; audienceUserIds?: string[] } = currentAudience(), opts: UploadOpts = {}): Promise<OwnStatus> {
  assertAudience(who)
  if (draft.file && draft.file.size > IN_MEMORY_MAX_BYTES) return postLargeStatus(kind, draft, who, opts)
  const sealed = await sealMediaAsync(draft.bytes)
  if (opts.signal?.aborted) throw new UploadCancelled()
  const created = await transfersApi.create({ purpose: 'status', fileName: 'status.bin', contentType: 'application/octet-stream', size: sealed.ciphertext.length })
  if (created.storage === 's3') {
    // Above the relay limit: straight to private storage in parts, with progress, retries and cancel (TC-151).
    try {
      await transfersApi.uploadParts(created.id, sealed.ciphertext, { signal: opts.signal, onProgress: (a, b) => opts.onProgress?.(b ? a / b : 0) })
    } catch (e) {
      if (e instanceof UploadCancelled) void transfersApi.abortParts(created.id).catch(() => {})
      throw e
    }
  } else {
    opts.onProgress?.(0)
    await transfersApi.upload(created.id, sealed.ciphertext)
    opts.onProgress?.(1)
  }
  if (opts.signal?.aborted) { void transfersApi.complete(created.id).catch(() => {}); throw new UploadCancelled() }
  let localUri: string | undefined
  try { localUri = saveStatusLocal(created.id, draft.bytes, draft.mimeType) } catch { /* viewer can re-download */ }
  const body: StatusBody = withAllowShare({
    kind, text: draft.caption?.trim() || undefined, transferId: created.id, mimeType: draft.mimeType, size: draft.bytes.length,
    width: draft.width, height: draft.height, durationMs: draft.durationMs, mediaKey: sealed.mediaKey, mediaNonce: sealed.mediaNonce,
    ...(draft.wave?.length ? { wave: draft.wave } : {}), ...(draft.bg ? { bg: draft.bg } : {}),
    ...(draft.mentions?.length ? { mentions: draft.mentions.slice(0, 10) } : {}),
    sentAt: new Date().toISOString()
  }, currentAllowShare())
  const own = await statusApi.create({ contentType: kind, ciphertext: encodeStatusBody(body), audience: who.audience, audienceUserIds: who.audienceUserIds, allowShare: currentAllowShare(), publishAt: statusPublishAt(), mediaTransferId: created.id })
  archiveStatus({ id: own.id, body: { ...body, mediaKey: undefined, mediaNonce: undefined }, uri: localUri, createdAt: body.sentAt })
  return own
}

async function postLargeStatus(kind: 'image' | 'video' | 'voice', draft: MediaDraft, who: { audience: StatusAudience; audienceUserIds?: string[] }, opts: UploadOpts): Promise<OwnStatus> {
  const up = await postLargeVideo(draft, opts)
  if (opts.signal?.aborted) throw new UploadCancelled()
  // The author's own copy: copy the file (not through memory).
  let localUri: string | undefined
  try {
    const dest = statusTarget(up.transferId, draft.mimeType)
    if (!dest.exists) await new File(draft.file!.uri).copy(dest)
    localUri = dest.uri
  } catch { /* viewer can re-download */ }
  const body: StatusBody = withAllowShare({
    kind, text: draft.caption?.trim() || undefined, transferId: up.transferId, mimeType: draft.mimeType, size: up.size,
    width: draft.width, height: draft.height, durationMs: draft.durationMs, mediaKey: up.mediaKey, mediaNonce: up.mediaNonce, chunk: up.chunk,
    ...(draft.mentions?.length ? { mentions: draft.mentions.slice(0, 10) } : {}),
    sentAt: new Date().toISOString()
  }, currentAllowShare())
  const own = await statusApi.create({ contentType: kind, ciphertext: encodeStatusBody(body), audience: who.audience, audienceUserIds: who.audienceUserIds, allowShare: currentAllowShare(), publishAt: statusPublishAt(), mediaTransferId: up.transferId })
  archiveStatus({ id: own.id, body: { ...body, mediaKey: undefined, mediaNonce: undefined }, uri: localUri, createdAt: body.sentAt })
  return own
}

export async function postTextStatus(text: string, bg: string, who: { audience: StatusAudience; audienceUserIds?: string[] } = currentAudience(), mentions: string[] = [], look: { font?: StatusFont; align?: StatusAlign } = {}): Promise<OwnStatus> {
  assertAudience(who)
  const style = { ...(look.font && look.font !== 'bold' ? { font: look.font } : {}), ...(look.align && look.align !== 'center' ? { align: look.align } : {}) }
  const body: StatusBody = withAllowShare({ kind: 'text' as const, text: text.trim().slice(0, TEXT_MAX_CHARS), bg, ...style, ...(mentions.length ? { mentions: mentions.slice(0, 10) } : {}), sentAt: new Date().toISOString() }, currentAllowShare())
  const own = await statusApi.create({ contentType: 'text', ciphertext: encodeStatusBody(body), audience: who.audience, audienceUserIds: who.audienceUserIds, allowShare: currentAllowShare(), publishAt: statusPublishAt() })
  archiveStatus({ id: own.id, body, createdAt: body.sentAt })
  return own
}

// ---- grouping for the feed / viewer ----

export interface StoryItem {
  id: string
  authorId: string
  own: boolean
  body: StatusBody | null
  createdAt: string
  expiresAt: string
  viewed: boolean
  viewCount?: number
  /** TC-253: may this be reshared (the ORIGINAL author's setting, from the server). Unknown on old servers. */
  allowShare?: boolean
  /** Set when this story is someone's reshare: the content is the original's, shown with its author. */
  reshare?: { originalId: string; originalAuthorId: string; originalCreatedAt: string | null } | null
}

function reshareOf(s: { reshareOf?: string | null; originalAuthorId?: string | null; originalCreatedAt?: string | null }): StoryItem['reshare'] {
  return s.reshareOf && s.originalAuthorId ? { originalId: s.reshareOf, originalAuthorId: s.originalAuthorId, originalCreatedAt: s.originalCreatedAt ?? null } : null
}

export interface AuthorStories { authorId: string; own: boolean; items: StoryItem[]; unseen: number; latestAt: string }

export function fromFeed(items: StatusItem[], now = Date.now()): StoryItem[] {
  return items.filter((s) => isActive(s.expiresAt, now)).map((s) => ({ id: s.id, authorId: s.authorId, own: false, body: withTrustedMedia(decodeStatusBody(s.ciphertext), s.authorId), createdAt: s.createdAt, expiresAt: s.expiresAt, viewed: s.viewed, allowShare: s.allowShare, reshare: reshareOf(s) }))
}

export function fromMine(items: OwnStatus[], myId: string, now = Date.now()): StoryItem[] {
  return items.filter((s) => isActive(s.expiresAt, now)).map((s) => ({ id: s.id, authorId: myId, own: true, body: withTrustedMedia(decodeStatusBody(s.ciphertext), myId), createdAt: s.createdAt, expiresAt: s.expiresAt, viewed: true, viewCount: s.viewCount, allowShare: s.allowShare, reshare: reshareOf(s) }))
}

/** Group a flat feed by author, oldest-first inside an author, authors with unseen stories first then most recent. */
export function groupByAuthor(items: StoryItem[]): AuthorStories[] {
  const map = new Map<string, StoryItem[]>()
  for (const it of items) { const l = map.get(it.authorId) ?? []; l.push(it); map.set(it.authorId, l) }
  const out: AuthorStories[] = []
  for (const [authorId, list] of map) {
    const sorted = [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    out.push({ authorId, own: sorted[0].own, items: sorted, unseen: sorted.filter((x) => !x.viewed).length, latestAt: sorted[sorted.length - 1].createdAt })
  }
  return out.sort((a, b) => (b.unseen > 0 ? 1 : 0) - (a.unseen > 0 ? 1 : 0) || b.latestAt.localeCompare(a.latestAt))
}

/** Index of the first unseen story (or 0 when all seen) — where the viewer opens. */
export function firstUnseen(items: StoryItem[]): number {
  const i = items.findIndex((x) => !x.viewed)
  return i < 0 ? 0 : i
}

export function previewText(body: StatusBody | null, labels: { photo: string; video: string }): string {
  if (!body) return ''
  if (body.kind === 'image') return body.text ? `📷 ${body.text}` : `📷 ${labels.photo}`
  if (body.kind === 'video') return body.text ? `🎬 ${body.text}` : `🎬 ${labels.video}`
  return body.text ?? ''
}
