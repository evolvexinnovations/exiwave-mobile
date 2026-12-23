import nacl from 'tweetnacl'

/**
 * Chunked media encryption for large status videos (raises the in-memory size cap, 30 Nov).
 *
 * The video is NOT loaded into memory whole. It is read in pieces; each piece is sealed with the same
 * XSalsa20-Poly1305 secretbox (fresh random key per status, as before) under its OWN nonce, and the
 * sealed pieces are uploaded one per storage part. The viewer does the same in reverse, writing each
 * opened piece straight to a file. At most one plain piece and one sealed piece are in memory at a time.
 *
 * Nonce for piece k = the random base nonce with
 *   - its last 8 bytes XOR k (little-endian), so no two pieces share a nonce and pieces can't be swapped;
 *   - byte 15 XOR 1 on the LAST piece only, so a file cut short (last pieces dropped) fails to open.
 * The relay only ever sees ciphertext, exactly as for whole-file statuses.
 *
 * Pure (tweetnacl only) so it is unit-tested in node.
 */

export const TAG_BYTES = nacl.secretbox.overheadLength // 16

/** Plain bytes per piece so that one sealed piece is exactly one storage part. */
export function plainChunkFor(partSize: number): number {
  if (!Number.isFinite(partSize) || partSize <= TAG_BYTES) throw new Error('Bad part size')
  return partSize - TAG_BYTES
}

/** How many pieces a file of `plainSize` bytes makes (an empty file is still one piece). */
export function chunkCount(plainSize: number, plainChunk: number): number {
  return Math.max(1, Math.ceil(plainSize / plainChunk))
}

/** Size of the whole encrypted upload. */
export function sealedSize(plainSize: number, plainChunk: number): number {
  return plainSize + chunkCount(plainSize, plainChunk) * TAG_BYTES
}

/** Plain size from the encrypted size (viewer side), or null when the numbers can't belong together. */
export function plainSizeOf(sealed: number, plainChunk: number): number | null {
  const sealedChunk = plainChunk + TAG_BYTES
  const full = Math.floor(sealed / sealedChunk)
  const rest = sealed - full * sealedChunk
  if (rest === 0) return full > 0 ? full * plainChunk : null
  if (rest < TAG_BYTES) return null
  return full * plainChunk + rest - TAG_BYTES
}

export function chunkNonce(base: Uint8Array, index: number, last: boolean): Uint8Array {
  if (base.length !== nacl.secretbox.nonceLength) throw new Error('Bad nonce')
  if (!Number.isInteger(index) || index < 0) throw new Error('Bad index')
  const n = base.slice()
  let k = index
  for (let i = 0; i < 8; i++) { n[16 + i] ^= k & 0xff; k = Math.floor(k / 256) }
  if (last) n[15] ^= 1
  return n
}

export function sealChunk(plain: Uint8Array, key: Uint8Array, base: Uint8Array, index: number, last: boolean): Uint8Array {
  return nacl.secretbox(plain, chunkNonce(base, index, last), key)
}

export function openChunk(sealed: Uint8Array, key: Uint8Array, base: Uint8Array, index: number, last: boolean): Uint8Array | null {
  try { return nacl.secretbox.open(sealed, chunkNonce(base, index, last), key) } catch { return null }
}

/** Where piece k sits: in the plain file and in the encrypted upload. */
export function chunkSpan(index: number, plainSize: number, plainChunk: number): { plainOffset: number; plainLength: number; sealedOffset: number; sealedLength: number; last: boolean } {
  const count = chunkCount(plainSize, plainChunk)
  const plainOffset = index * plainChunk
  const plainLength = Math.max(0, Math.min(plainChunk, plainSize - plainOffset))
  return { plainOffset, plainLength, sealedOffset: index * (plainChunk + TAG_BYTES), sealedLength: plainLength + TAG_BYTES, last: index === count - 1 }
}
