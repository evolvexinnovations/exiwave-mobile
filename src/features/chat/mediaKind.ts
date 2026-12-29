/** 28 Dec (tester row 9): a sticker (emoji, picture or GIF sticker) or a GIF, for list previews; null otherwise. Pure. */
export function mediaKindOf(body: { sticker?: boolean; transferId?: string; mimeType?: string; gif?: unknown } | undefined | null): 'sticker' | 'gif' | null {
  if (!body) return null
  if (body.sticker) return 'sticker'
  if (body.gif || (body.transferId && body.mimeType === 'image/gif')) return 'gif'
  return null
}

export type PreviewKind = 'sticker' | 'gif' | 'photo' | 'video' | 'voice' | 'document'
/**
 * 28 Dec (owner's chat-list mockup): what kind of attachment a message is, for the icon + word in the Chats / Groups
 * lists ("Sticker", "GIF", "Photo", "Video", "Voice message", "Document") instead of "Attachment". Pure.
 */
export function previewKindOf(body: { sticker?: boolean; transferId?: string; mimeType?: string; gif?: unknown; voice?: unknown; kind?: string } | undefined | null): PreviewKind | null {
  const m = mediaKindOf(body)
  if (m || !body) return m
  if (!body.transferId) return null
  const mime = body.mimeType ?? ''
  if (mime.startsWith('image/')) return 'photo'
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/') || body.voice) return 'voice'
  return 'document'
}
