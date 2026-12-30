import './setup'
import assert from 'node:assert'
import nacl from 'tweetnacl'
import { plainChunkFor, chunkCount, sealedSize, plainSizeOf, chunkNonce, sealChunk, openChunk, chunkSpan, TAG_BYTES } from '../src/features/status/chunkCrypto'
import { rejoinRefused, shareAfterRejoin } from '../src/features/calls/recoveryModel'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// ── Large status videos: piece-by-piece encryption ────────────────────────────────────────────────
assert.strictEqual(TAG_BYTES, 16)
assert.strictEqual(plainChunkFor(8 * 1024 * 1024), 8 * 1024 * 1024 - 16)
assert.throws(() => plainChunkFor(16))
assert.strictEqual(chunkCount(0, 100), 1)
assert.strictEqual(chunkCount(100, 100), 1)
assert.strictEqual(chunkCount(101, 100), 2)
assert.strictEqual(sealedSize(250, 100), 250 + 3 * 16)
for (const size of [0, 1, 99, 100, 101, 250, 1000, 1007]) {
  assert.strictEqual(plainSizeOf(sealedSize(size, 100), 100), size, 'size ' + size)
}
assert.strictEqual(plainSizeOf(116 + 5, 100), null, 'a tail shorter than a tag is not a real file')
assert.strictEqual(plainSizeOf(0, 100), null, 'nothing downloaded')
ok('sizes: pieces, tags and the way back')

const base = nacl.randomBytes(24)
const seen = new Set<string>()
for (let i = 0; i < 300; i++) for (const last of [false, true]) seen.add(Buffer.from(chunkNonce(base, i, last)).toString('hex'))
assert.strictEqual(seen.size, 600, 'every piece (and last/not-last) has its own nonce')
assert.deepStrictEqual(chunkNonce(base, 0, false), base, 'piece 0 uses the base nonce')
assert.notDeepStrictEqual(chunkNonce(base, 2 ** 40, false), base, 'large indexes reach the high bytes')
assert.throws(() => chunkNonce(base.slice(0, 23), 0, false))
assert.throws(() => chunkNonce(base, -1, false))
ok('nonces never repeat inside a video')

/** The server's part plan, exactly as TransferService.startLarge cuts the declared size. */
function serverPlan(declared: number, part: number) {
  const parts: { partNumber: number; offset: number; length: number }[] = []
  for (let off = 0, i = 1; off < declared || i === 1; off += part, i++) parts.push({ partNumber: i, offset: off, length: Math.min(part, declared - off) })
  return parts
}

/** Upload side as postLargeVideo does it: each part made from one plain piece. */
function upload(plain: Uint8Array, key: Uint8Array, nonce: Uint8Array, partSize: number) {
  const pc = plainChunkFor(partSize)
  const declared = sealedSize(plain.length, pc)
  const out = new Uint8Array(declared)
  let peak = 0
  for (const p of serverPlan(declared, partSize)) {
    const i = Math.round(p.offset / partSize)
    const span = chunkSpan(i, plain.length, pc)
    assert.strictEqual(span.sealedOffset, p.offset)
    assert.strictEqual(span.sealedLength, p.length, 'one sealed piece = one storage part')
    const piece = plain.slice(span.plainOffset, span.plainOffset + span.plainLength)
    const sealed = sealChunk(piece, key, nonce, i, span.last)
    peak = Math.max(peak, piece.length + sealed.length)
    out.set(sealed, p.offset)
  }
  return { sealed: out, plainChunk: pc, peak }
}

/** Viewer side as resolveChunked does it. */
function download(sealed: Uint8Array, key: Uint8Array, nonce: Uint8Array, plainChunk: number): Uint8Array | null {
  const size = plainSizeOf(sealed.length, plainChunk)
  if (size === null) return null
  const out = new Uint8Array(size)
  for (let i = 0; i < chunkCount(size, plainChunk); i++) {
    const s = chunkSpan(i, size, plainChunk)
    const piece = sealed.slice(s.sealedOffset, s.sealedOffset + s.sealedLength)
    const p = piece.length === s.sealedLength ? openChunk(piece, key, nonce, i, s.last) : null
    if (!p) return null
    out.set(p, s.plainOffset)
  }
  return out
}

const key = nacl.randomBytes(32)
const PART = 1024
for (const size of [1, 500, PART - 16, PART - 15, PART, 5 * PART + 7, 20 * (PART - 16)]) {
  const plain = nacl.randomBytes(size)
  const { sealed, plainChunk, peak } = upload(plain, key, base, PART)
  assert.strictEqual(sealed.length, sealedSize(size, plainChunk))
  assert.ok(peak <= 2 * PART, 'memory: at most one plain + one sealed piece at a time')
  assert.deepStrictEqual(download(sealed, key, base, plainChunk), plain, 'round trip ' + size)
}
ok('upload → download gives back the same video, any size, in bounded memory')

{
  const plain = nacl.randomBytes(5 * PART)
  const { sealed, plainChunk } = upload(plain, key, base, PART)
  const flipped = sealed.slice(); flipped[PART + 3] ^= 1
  assert.strictEqual(download(flipped, key, base, plainChunk), null, 'a changed byte is refused')
  const cut = sealed.slice(0, 3 * PART)
  assert.strictEqual(download(cut, key, base, plainChunk), null, 'a video cut short is refused (last-piece flag)')
  const swapped = sealed.slice(); swapped.set(sealed.slice(0, PART), PART); swapped.set(sealed.slice(PART, 2 * PART), 0)
  assert.strictEqual(download(swapped, key, base, plainChunk), null, 'swapped pieces are refused')
  assert.strictEqual(download(sealed, nacl.randomBytes(32), base, plainChunk), null, 'wrong key')
  assert.strictEqual(download(sealed, key, nacl.randomBytes(24), plainChunk), null, 'wrong nonce')
  // A whole-file (old style) open of a chunked upload fails cleanly rather than showing garbage.
  assert.strictEqual(nacl.secretbox.open(sealed, base, key), null)
}
ok('tampered, cut, re-ordered or wrongly keyed videos never open')

// ── Calls: recovery for group / link calls ────────────────────────────────────────────────────────
for (const s of [400, 403, 404, 409, 410]) assert.strictEqual(rejoinRefused(s), true, String(s))
for (const s of [null, undefined, 0, 401, 429, 500, 502, 503, 504]) assert.strictEqual(rejoinRefused(s as number | null | undefined), false, String(s))
ok('rejoin stops at once when the call is over (409 "call has ended"), keeps trying on network/server errors')

assert.deepStrictEqual(shareAfterRejoin(true, true, true), { screenSharing: true, recovery: 'none' }, 'capture survived → sharing resumes, no prompt')
assert.deepStrictEqual(shareAfterRejoin(true, false, true), { screenSharing: false, recovery: 'shareAgain' })
assert.deepStrictEqual(shareAfterRejoin(false, false, true), { screenSharing: false, recovery: 'shareAgain' }, 'Android ended the capture → Share again')
assert.deepStrictEqual(shareAfterRejoin(false, false, false), { screenSharing: false, recovery: 'none' })
ok('screen share after a rejoin: resumes by itself when the capture survived, else "Share again"')

console.log(`r1130-limits: ${n} groups passed`)
