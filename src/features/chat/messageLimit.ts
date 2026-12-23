/**
 * Pure: is a text message too big to send? The server accepts at most 64 KiB of sealed message per device
 * (exiwave.messaging.max-envelope-bytes = 65536). Sealing JSON-encodes the body and base64-encodes the
 * ciphertext inside a JSON header (×4/3), so the text — as it appears inside JSON (newlines and quotes take
 * 2 bytes), in UTF-8 — may use up to 46,000 bytes (measured: 45,000 → 60.7 KB sealed with a reply attached).
 * That's about 45,000 English characters, a third of that in Telugu, Tamil or Hindi (3 bytes per letter).
 */
export const MAX_TEXT_BYTES = 46_000

export function utf8Length(s: string): number {
  let n = 0
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 0x80) n += 1
    else if (c < 0x800) n += 2
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) { n += 4; i++ }   // surrogate pair (emoji)
    else n += 3
  }
  return n
}

export function messageTooLong(text: string, max = MAX_TEXT_BYTES): boolean {
  return utf8Length(JSON.stringify(text)) - 2 > max
}

/** Text → UTF-8 bytes, for sending an over-long message as a .txt file instead. */
export function utf8Bytes(s: string): Uint8Array {
  const out = new Uint8Array(utf8Length(s))
  let o = 0
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i)
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) { c = 0x10000 + ((c - 0xd800) << 10) + (s.charCodeAt(++i) - 0xdc00) }
    if (c < 0x80) out[o++] = c
    else if (c < 0x800) { out[o++] = 0xc0 | (c >> 6); out[o++] = 0x80 | (c & 63) }
    else if (c < 0x10000) { out[o++] = 0xe0 | (c >> 12); out[o++] = 0x80 | ((c >> 6) & 63); out[o++] = 0x80 | (c & 63) }
    else { out[o++] = 0xf0 | (c >> 18); out[o++] = 0x80 | ((c >> 12) & 63); out[o++] = 0x80 | ((c >> 6) & 63); out[o++] = 0x80 | (c & 63) }
  }
  return out
}
