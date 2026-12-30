import * as Crypto from 'expo-crypto'

/**
 * Message body type + a plain base64/JSON framing codec.
 *
 * Real end-to-end encryption for chat messages now lives in `core/crypto/e2ee.ts` (X3DH + NaCl
 * secretbox, encrypted per recipient device); the message body below is what gets encrypted, and the
 * server only ever relays opaque per-device ciphertext. This `envelopeCodec` is NOT used for message
 * confidentiality anymore — it only frames non-secret, server-originated system envelopes (delivery
 * receipts), which carry ids and states, never user content. Calls are separate again: WebRTC media
 * is DTLS-SRTP encrypted peer-to-peer and never traverses the backend.
 */
export interface MessageBody {
  text?: string
  /** For attachments: the transfer session id the recipient downloads from. */
  transferId?: string
  fileName?: string
  mimeType?: string
  /** Attachment metadata for display before/without download. */
  size?: number
  width?: number
  height?: number
  /** Voice-note length in milliseconds. */
  durationMs?: number
  /** Client-generated, for optimistic UI and dedupe. */
  sentAt: string
  /** Reply/quote context — the message this one answers (clientMessageId + a short preview). */
  /** authorId = who wrote the quoted message (each phone shows "You" or its own name for them). */
  replyTo?: { id: string; text: string; author?: string; authorId?: string }
  /** True when this message was forwarded from another chat. */
  forwarded?: boolean
  /** How many times this content has been forwarded along the way (WhatsApp's "forwarded many times" at 5+). */
  forwardScore?: number
  /** Opaque id of the forwarded message's first sender, kept by the server (3 Dec). Shows nothing to recipients; it lets
   *  later forwards point to the same origin, which only super admins can look up (audited). */
  forwardOrigin?: string
  /** Group @mentions: the user ids named in `text` (as "@Name"); `mentionAll` = "@everyone". */
  mentions?: string[]
  /** The "@Name" labels as the sender typed them (same order as `mentions`), so every phone can highlight them. */
  mentionLabels?: string[]
  mentionAll?: boolean
  /** Link preview built by the sender (no third-party fetch on the receiving phone). */
  /** 22 Dec: `thumb` is a small JPEG (data: URI) made on the SENDER's phone from the page's picture, so the
   *  receiver shows it without contacting the site; `image` is that picture's address (not fetched by receivers). */
  link?: { url: string; title?: string; description?: string; site?: string; image?: string; thumb?: string }
  /** Voice-note waveform: 28 bars 0–31 sampled while recording. */
  waveform?: number[]
  /** View once: the receiver can open the photo/video/voice note a single time. */
  viewOnce?: boolean
  /** Sticker: a big emoji (text only) or an image attachment rendered without a bubble. */
  sticker?: boolean
  /** 10 Dec: official-announcement media (see official.announcement content type) - a plain, already-public
   *  URL (CloudFront), not an encrypted transfer: this account's broadcast is deliberately plaintext, same
   *  as its text. Rendered directly, no transferId/decrypt involved. */
  mediaUrl?: string
  mediaType?: 'image' | 'video'
  /** 10 Dec: this announcement's id (official_announcement row) - lets a later official.retract find and
   *  tombstone exactly this message (see messageStore.ts's official.retract handling, "delete that
   *  announcement" from App Admin). Present on official.announcement messages only. */
  announcementId?: string
  /** 11 Dec: on an unreadable placeholder only - why it couldn't be opened (E0-E4, see e2ee.diagnoseOpen). */
  failCode?: string
  /**
   * Control payload, carried on the 'reaction' | 'edit' | 'delete' content types. The backend still
   * treats the whole body as opaque transport; only the client interprets these. `target` is the
   * clientMessageId the control refers to.
   */
  target?: string
  /** A silent re-delivery of an earlier message the recipient couldn't decrypt (carries its original id). */
  resendOf?: string
  /** On a 'resend' control: which group the unreadable message belonged to (direct when absent). */
  groupId?: string
  /** Attachments: secretbox key + nonce for the encrypted bytes on the relay (base64). Absent = old plaintext upload. */
  mediaKey?: string
  mediaNonce?: string
  /** Direct messages: the recipient, so our OTHER devices can file their copy under the right chat. */
  to?: string
  emoji?: string
  remove?: boolean
  /** Disappearing messages: seconds after `sentAt` when every device deletes this message (0/absent = keep). */
  ttlSeconds?: number
  /**
   * Rich attachment kinds. Like everything else in the body these are end-to-end encrypted and
   * opaque to the server; only the clients interpret them. `text` / transfer fields stay untouched.
   */
  kind?: 'location' | 'contact' | 'poll' | 'bmenu' | 'bbuttons' | 'bproducts' | 'bcard' | 'bselect' | 'bask' | 'event' | 'system'
  /** Group/community event (contract §4). `rsvps` is a local aggregate folded in from 'rsvp' controls (never sent). */
  event?: EventBody
  /** 'rsvp' / 'event-update' controls: which event (its id inside the event message). */
  eventId?: string
  /** 'rsvp' control: this person's answer (latest per person wins). */
  response?: 'going' | 'maybe' | 'no'
  /** 'event-update' control (creator only): the fields that changed. */
  patch?: Partial<Omit<EventBody, 'id' | 'rsvps'>>
  /** 'chatprivacy' control: Advanced chat privacy turned on/off for this chat (contract §5). */
  on?: boolean
  /** 'keep' control: keep (or stop keeping) the target in a disappearing chat (contract §6). */
  kept?: boolean
  /** Video note: a round instant video, ≤60 s (contract §7). */
  videoNote?: boolean
  /** Local-only system line (never sent), e.g. "Ravi turned on Advanced chat privacy". */
  system?: { type: 'chatprivacy'; on: boolean; by: string } | { type: 'wallpaper'; on?: undefined; by: string }
  /** 21 Dec (tester row 18): a chat wallpaper shared "for both of you" (a photo travels encrypted, like an attachment). */
  wallpaper?: Record<string, unknown>
  location?: { lat: number; lng: number; accuracy?: number; label?: string
    /** Live location: shared until `until`; moved by 'liveloc' controls from the sender; `stopped` when ended early. */
    live?: false | { until: string; stopped?: boolean; updatedAt?: string; seq?: number } }
  /** 'liveloc' control: a new position (or stop) for the live-location message `target`. */
  liveloc?: { lat: number; lng: number; accuracy?: number; seq: number; at: string; stopped?: boolean }
  contact?: { name: string; phones: string[]; emails?: string[]; org?: string }
  poll?: {
    question: string
    options: string[]
    multi: boolean
    anonymous?: boolean
    /** Client-side aggregate (never sent): userId -> chosen option indexes, folded in from 'vote' controls. */
    votes?: Record<string, number[]>
  }
  /** 'vote' control: the voter's full current choice set for `target` (a poll). Empty = retract. */
  choices?: number[]
  /**
   * Business chats (ExiWave Connect). A business's assistant sends menus, buttons, product lists and product cards;
   * `text` always carries a numbered plain-text version, so older apps still work. A tap answers with a 'bselect'
   * body whose `text` is the tapped label. `token` ties a tap to the menu it came from (older menus expire).
   */
  bmenu?: { title: string; items: { id: string; label: string; description?: string }[]; token: string }
  bbuttons?: { text: string; buttons: { id: string; label: string }[]; token: string }
  bproducts?: { title: string; items: BusinessItem[]; token: string }
  bcard?: BusinessItem
  bselect?: { id: string; token?: string }
  /** "Ask about this" from a business's Shop: the product (the business looks it up again; `item` is for showing it). */
  bask?: { id: string; item?: BusinessItem }
}

export type RsvpResponse = 'going' | 'maybe' | 'no'
export interface EventBody {
  id: string
  title: string
  description?: string
  startsAt: string
  endsAt?: string
  location?: string
  callLink?: string
  canceled?: boolean
  rsvps?: Record<string, RsvpResponse>
}

/** A catalog item as a business sends it (prices are decimal strings, e.g. "1499.00"). */
export interface BusinessItem {
  id: string
  name: string
  description?: string
  category?: string
  type?: string
  availability?: 'AVAILABLE' | 'LIMITED' | 'OUT_OF_STOCK' | 'UNAVAILABLE'
  price?: string
  currency?: string
  imageUrl?: string
  url?: string
}

const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** Pure-JS base64 of a UTF-8 string, so the codec has no runtime (Buffer/atob) dependency. */
function toBase64(input: string): string {
  const bytes = utf8Bytes(input)
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2]
    out += CHARS[b0 >> 2]
    out += CHARS[((b0 & 3) << 4) | ((b1 ?? 0) >> 4)]
    out += i + 1 < bytes.length ? CHARS[((b1 & 15) << 2) | ((b2 ?? 0) >> 6)] : '='
    out += i + 2 < bytes.length ? CHARS[b2 & 63] : '='
  }
  return out
}

function fromBase64(b64: string): string {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '')
  const bytes: number[] = []
  for (let i = 0; i < clean.length; i += 4) {
    const n = (CHARS.indexOf(clean[i]) << 18) | (CHARS.indexOf(clean[i + 1]) << 12) |
      ((CHARS.indexOf(clean[i + 2]) & 63) << 6) | (CHARS.indexOf(clean[i + 3]) & 63)
    bytes.push((n >> 16) & 255)
    if (clean[i + 2] && clean[i + 2] !== '=') bytes.push((n >> 8) & 255)
    if (clean[i + 3] && clean[i + 3] !== '=') bytes.push(n & 255)
  }
  return utf8Decode(bytes)
}

function utf8Bytes(str: string): number[] {
  const out: number[] = []
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i)
    if (c < 0x80) out.push(c)
    else if (c < 0x800) { out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f)) }
    else if (c >= 0xd800 && c <= 0xdbff) {
      c = 0x10000 + ((c & 0x3ff) << 10) + (str.charCodeAt(++i) & 0x3ff)
      out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f))
    } else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f))
  }
  return out
}

function utf8Decode(bytes: number[]): string {
  let out = '', i = 0
  while (i < bytes.length) {
    const b = bytes[i++]
    if (b < 0x80) out += String.fromCharCode(b)
    else if (b < 0xe0) out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i++] & 0x3f))
    else if (b < 0xf0) out += String.fromCharCode(((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f))
    else {
      const cp = ((b & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f)
      const c = cp - 0x10000
      out += String.fromCharCode(0xd800 + (c >> 10), 0xdc00 + (c & 0x3ff))
    }
  }
  return out
}

export const envelopeCodec = {
  encode(body: MessageBody): string {
    return toBase64(JSON.stringify(body))
  },
  decode(ciphertext: string): MessageBody | null {
    try {
      return JSON.parse(fromBase64(ciphertext)) as MessageBody
    } catch {
      return null
    }
  }
}

/** A stable, collision-resistant client message id for idempotent sends. */
export function newClientMessageId(): string {
  return Crypto.randomUUID()
}
