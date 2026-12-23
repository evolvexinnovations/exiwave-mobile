import nacl from 'tweetnacl'

/**
 * Chat transfer package (pure, unit-tested): one sealed blob that carries this account's chats, settings
 * and recent media from the old phone to the new one. Layout before sealing:
 *   [4-byte header length][header JSON][media file bytes, back to back]
 * Sealed with a fresh random key (XSalsa20-Poly1305 secretbox) that only travels inside the QR code the
 * new phone scans, so the relay/room in between only ever sees ciphertext.
 */
export type PackageHeader = {
  v: 1
  userId: string
  createdAt: string
  messages: string[]
  stores: Record<string, string>
  media: { name: string; size: number }[]
}

const enc = new TextEncoder()
const dec = new TextDecoder()

export function packChats(header: PackageHeader, mediaBytes: Uint8Array[]): Uint8Array {
  const h = enc.encode(JSON.stringify(header))
  const total = 4 + h.length + mediaBytes.reduce((n, b) => n + b.length, 0)
  const out = new Uint8Array(total)
  new DataView(out.buffer).setUint32(0, h.length)
  out.set(h, 4)
  let o = 4 + h.length
  for (const b of mediaBytes) { out.set(b, o); o += b.length }
  return out
}

export function unpackChats(buf: Uint8Array): { header: PackageHeader; media: { name: string; bytes: Uint8Array }[] } {
  if (buf.length < 4) throw new Error('bad package')
  const hl = new DataView(buf.buffer, buf.byteOffset, buf.byteLength).getUint32(0)
  if (hl <= 0 || 4 + hl > buf.length) throw new Error('bad package')
  const header = JSON.parse(dec.decode(buf.subarray(4, 4 + hl))) as PackageHeader
  if (header.v !== 1 || !Array.isArray(header.messages)) throw new Error('bad package')
  const media: { name: string; bytes: Uint8Array }[] = []
  let o = 4 + hl
  for (const m of header.media ?? []) {
    if (o + m.size > buf.length) throw new Error('bad package')
    media.push({ name: m.name, bytes: buf.slice(o, o + m.size) })
    o += m.size
  }
  return { header, media }
}

export function sealPackage(plain: Uint8Array, key: Uint8Array): Uint8Array {
  const nonce = nacl.randomBytes(24)
  const box = nacl.secretbox(plain, nonce, key)
  const out = new Uint8Array(24 + box.length)
  out.set(nonce, 0); out.set(box, 24)
  return out
}

export function openPackage(sealed: Uint8Array, key: Uint8Array): Uint8Array {
  if (sealed.length < 24 + 16) throw new Error('bad package')
  const plain = nacl.secretbox.open(sealed.subarray(24), sealed.subarray(0, 24), key)
  if (!plain) throw new Error('wrong key')
  return plain
}

const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0))

/** QR payload: exiwave-transfer:<6-digit code>:<key base64url>. */
export function transferQr(code: string, key: Uint8Array): string { return `exiwave-transfer:${code}:${b64u(key)}` }
export function parseTransferQr(s: string): { code: string; key: Uint8Array } | null {
  const m = /^exiwave-transfer:(\d{6}):([A-Za-z0-9_-]{43})$/.exec(s.trim())
  if (!m) return null
  try { const key = unb64u(m[2]); return key.length === 32 ? { code: m[1], key } : null } catch { return null }
}
