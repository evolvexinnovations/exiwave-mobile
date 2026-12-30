import { livekit } from '../../core/calls/livekitSession'
import type { Room } from 'livekit-client'
import { tNow } from '../../core/i18n'
import { UserFacingError } from '../../shared/errors'

/**
 * Phone-to-phone transfer over a LiveKit data room (used by "Transfer chats"; TC-301 removed the Wave file
 * sharing that also used it). Protocol (JSON control messages + raw chunks):
 *   sender → {t:'meta', name, mime, size, chunks}     then binary chunks: 1 marker byte (0x00) + 3-byte index + data
 *   receiver → {t:'hello'} until it has the meta, {t:'ready'} before chunks, {t:'ack', i} every 32 chunks
 *              (flow control), {t:'done'} at the end
 * Chunks are 14 KB (safe under LiveKit's reliable data limit). Nothing is stored server-side.
 *
 * 9 Nov fix ("file starts loading but never opens"): the sender used to send `meta` ONCE, the moment the receiver
 * appeared in the room — often before the receiver's `room.connect()` had returned and its listener existed (or before
 * its data channel was up). The meta was lost, the receiver waited 10 minutes on "Receiving…", the sender gave up
 * after 30 s. Now the receiver says `hello` (repeated) once it's listening, and the sender (re)sends `meta` on every
 * `hello` and every 1.5 s until `ready`. Control listeners are attached before anything is sent, so a fast reply
 * can't be missed either. Older apps on the other side still work (they ignore `hello`; duplicate metas are ignored).
 */
const CHUNK = 14 * 1024
const WINDOW = 32
/** Largest file either side will handle (the receiver checks too, before allocating). */
export const MAX_TRANSFER_BYTES = 200 * 1024 * 1024
/** No progress from the other phone for this long = it's gone. */
const STALL_MS = 30_000

/** Rejects as soon as the other phone leaves the room (or our connection drops). */
function whenPeerGone(room: Room): { promise: Promise<never>; cancel: () => void } {
  const { client } = livekit()
  let cancel = () => {}
  const promise = new Promise<never>((_, reject) => {
    const left = () => { if (room.remoteParticipants.size === 0) reject(new Error(tNow('xfer.err.noResponse'))) }
    const dropped = () => reject(new Error(tNow('xfer.err.noResponse')))
    room.on(client.RoomEvent.ParticipantDisconnected, left)
    room.on(client.RoomEvent.Disconnected, dropped)
    cancel = () => { room.off(client.RoomEvent.ParticipantDisconnected, left); room.off(client.RoomEvent.Disconnected, dropped) }
  })
  promise.catch(() => {})
  return { promise, cancel }
}

export type Progress = { done: number; total: number }

export async function connectTransfer(url: string, token: string): Promise<Room> {
  const { client } = livekit()
  const room = new client.Room()
  await room.connect(url, token, { autoSubscribe: true })
  return room
}

function waitFor(room: Room, pred: (msg: Record<string, unknown>) => boolean, timeoutMs: number): Promise<Record<string, unknown>> {
  const { client } = livekit()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { room.off(client.RoomEvent.DataReceived, h); reject(new Error(tNow('xfer.err.noResponse'))) }, timeoutMs)
    const h = (bytes: Uint8Array) => {
      if (bytes.length < 4 || bytes[0] !== 0x7b) return // not JSON
      try { const m = JSON.parse(new TextDecoder().decode(bytes)); if (pred(m)) { clearTimeout(timer); room.off(client.RoomEvent.DataReceived, h); resolve(m) } } catch { /* ignore */ }
    }
    room.on(client.RoomEvent.DataReceived, h)
  })
}

async function sendJson(room: Room, obj: Record<string, unknown>) {
  await room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify(obj)), { reliable: true })
}

export async function sendFile(room: Room, bytes: Uint8Array, name: string, mime: string, onProgress: (p: Progress) => void): Promise<void> {
  const { client } = livekit()
  const total = Math.ceil(bytes.length / CHUNK)
  // Listen for the receiver's control messages from the very start, so none can slip past us.
  let acked = -1
  let lastAckAt = Date.now()
  let ready = false
  let done = false
  let peerLeft = false
  let wake: () => void = () => {}
  const meta = { t: 'meta', name, mime, size: bytes.length, chunks: total }
  const ctl = (b: Uint8Array) => {
    if (b.length < 4 || b[0] !== 0x7b) return
    try {
      const m = JSON.parse(new TextDecoder().decode(b))
      if (m.t === 'ack') { acked = Math.max(acked, Number(m.i)); lastAckAt = Date.now() }
      else if (m.t === 'hello' && !ready) void sendJson(room, meta).catch(() => {})
      else if (m.t === 'ready') { ready = true; wake() }
      else if (m.t === 'done') { done = true; wake() }
    } catch { /* ignore */ }
  }
  room.on(client.RoomEvent.DataReceived, ctl)
  const until = (cond: () => boolean, timeoutMs: number, onTick?: () => void) => new Promise<void>((resolve, reject) => {
    const started = Date.now()
    const check = () => {
      if (cond()) { clearInterval(iv); resolve(); return true }
      if (peerLeft) { clearInterval(iv); reject(new UserFacingError(tNow('xfer.err.noResponse'))); return true }
      if (Date.now() - started > timeoutMs) { clearInterval(iv); reject(new UserFacingError(tNow('xfer.err.noResponse'))); return true }
      return false
    }
    const iv = setInterval(() => { if (!check()) onTick?.() }, 1500)
    wake = () => { check() }
    check()
  })
  let gone: ReturnType<typeof whenPeerGone> | null = null
  try {
    if (room.remoteParticipants.size === 0) {
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error(tNow('xfer.err.nobodyJoined'))), 10 * 60 * 1000)
        room.once(client.RoomEvent.ParticipantConnected, () => { clearTimeout(t); resolve() })
      })
    }
    gone = whenPeerGone(room)
    gone.promise.catch(() => { peerLeft = true; wake() })
    await sendJson(room, meta)
    // Resend the meta until the receiver says it's ready (it may not have been listening the first time).
    await until(() => ready, 45_000, () => { void sendJson(room, meta).catch(() => {}) })
    lastAckAt = Date.now()
    for (let i = 0; i < total; i++) {
      // Flow control: wait for acks, but never forever — the receiver may have closed the app.
      while (i - acked > WINDOW * 2) {
        if (peerLeft || Date.now() - lastAckAt > STALL_MS) throw new UserFacingError(tNow('xfer.err.noResponse'))
        await new Promise((r) => setTimeout(r, 20))
      }
      if (peerLeft) throw new UserFacingError(tNow('xfer.err.noResponse'))
      const slice = bytes.subarray(i * CHUNK, Math.min(bytes.length, (i + 1) * CHUNK))
      const frame = new Uint8Array(4 + slice.length)
      frame[0] = 0x00; frame[1] = (i >> 16) & 0xff; frame[2] = (i >> 8) & 0xff; frame[3] = i & 0xff
      frame.set(slice, 4)
      await room.localParticipant.publishData(frame, { reliable: true })
      onProgress({ done: i + 1, total })
    }
    // The receiver leaving right after its 'done' is normal; only a missing 'done' is an error.
    await until(() => done, 60_000)
  } finally { room.off(client.RoomEvent.DataReceived, ctl); gone?.cancel() }
}

/** `onMeta` gets the original file name + type as soon as the sender's meta arrives (for a friendly "Receiving …"). */
export async function receiveFile(room: Room, onProgress: (p: Progress) => void, onMeta?: (m: { name: string; mime: string; size: number }) => void): Promise<{ bytes: Uint8Array; name: string; mime: string }> {
  const { client } = livekit()
  // Ask for the meta until it arrives: the sender's first one may have gone out before we were listening.
  const metaP = waitFor(room, (m) => m.t === 'meta', 10 * 60 * 1000)
  const hello = () => { void sendJson(room, { t: 'hello' }).catch(() => {}) }
  hello()
  const helloTimer = setInterval(hello, 2000)
  let meta: Record<string, unknown>
  try { meta = await metaP } finally { clearInterval(helloTimer) }
  const total = Number(meta.chunks); const size = Number(meta.size)
  try { onMeta?.({ name: String(meta.name ?? 'file'), mime: String(meta.mime ?? 'application/octet-stream'), size }) } catch { /* display only */ }
  // Never trust the other side's numbers for an allocation.
  if (!Number.isFinite(size) || size < 0 || size > MAX_TRANSFER_BYTES || total !== Math.ceil(size / CHUNK)) throw new UserFacingError(tNow('common.tooLarge'))
  const buf = new Uint8Array(size)
  const seen = new Uint8Array(total)
  let received = 0
  const gone = whenPeerGone(room)
  const done = new Promise<void>((resolve, reject) => {
    let lastAt = Date.now()
    const t = setTimeout(() => finish(new Error(tNow('xfer.err.timeout'))), 30 * 60 * 1000)
    const stall = setInterval(() => { if (Date.now() - lastAt > STALL_MS) finish(new Error(tNow('xfer.err.noResponse'))) }, 5000)
    const finish = (err?: Error) => { clearTimeout(t); clearInterval(stall); gone.cancel(); room.off(client.RoomEvent.DataReceived, h); if (err) reject(err); else resolve() }
    gone.promise.catch((e: Error) => { if (received < total) finish(e) })
    const h = (b: Uint8Array) => {
      if (b.length < 4 || b[0] !== 0x00) return
      const i = (b[1] << 16) | (b[2] << 8) | b[3]
      if (i >= total || seen[i]) return
      const part = b.subarray(4)
      if (i * CHUNK + part.length > size) return
      buf.set(part, i * CHUNK)
      seen[i] = 1
      lastAt = Date.now()
      received++
      onProgress({ done: received, total })
      if (received % WINDOW === 0) void sendJson(room, { t: 'ack', i })
      if (received >= total) finish()
    }
    room.on(client.RoomEvent.DataReceived, h)
    if (total === 0) finish() // empty file: nothing to wait for
  })
  await sendJson(room, { t: 'ready' })
  await done
  await sendJson(room, { t: 'done' })
  return { bytes: buf, name: String(meta.name ?? 'file'), mime: String(meta.mime ?? 'application/octet-stream') }
}
