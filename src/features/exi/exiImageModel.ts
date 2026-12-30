/**
 * Exi image results (pure; tested in test/exi-images.test.ts). The server sends a created image once, as base64,
 * in data.imageBase64. The app writes it to its own folder straight away and keeps only the file path in the
 * Exi conversation (so the saved chat history stays small and the picture survives restarts).
 */
import type { AssistantResult } from '../../modules/types'

export const EXI_IMAGE_ACTION = 'image.generate'

export function hasNewImage(r: AssistantResult | null | undefined): boolean {
  const d = (r?.data ?? {}) as Record<string, unknown>
  return !!r && r.action === EXI_IMAGE_ACTION && typeof d.imageBase64 === 'string' && d.imageBase64.length > 0
}

export function imageExt(mime: unknown): 'png' | 'jpg' | 'webp' {
  return mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : 'png'
}

/** The result as kept in the conversation: base64 replaced by the saved file (or dropped if saving failed). */
export function withImageFile(r: AssistantResult, uri: string | null): AssistantResult {
  const d = { ...((r.data ?? {}) as Record<string, unknown>) }
  delete d.imageBase64
  if (uri) d.imageUri = uri
  else d.imageMissing = true
  return { ...r, data: d } as AssistantResult
}

/** "7 of 10 images left" numbers, when the server sent them. */
export function imageAllowance(r: AssistantResult): { left: number; limit: number } | null {
  const d = (r.data ?? {}) as Record<string, unknown>
  return typeof d.remaining === 'number' && typeof d.limit === 'number' ? { left: d.remaining, limit: d.limit } : null
}
