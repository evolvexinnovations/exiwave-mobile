import { File, FileMode } from 'expo-file-system'
import { transfersApi, UploadCancelled } from '../../modules/transfers'
import { channelsApi, type ChannelStatus } from '../../modules/round5'
import type { MediaDraft, UploadOpts } from '../status/model'

/**
 * 23 Dec (tester rows 37–38): post a photo / video / text to a channel's Status. Channels are public (like channel
 * posts), so the media goes up as it is — no end-to-end encryption — as a "status" transfer the server pins to the
 * channel status (kept exactly as long as the status). Big videos go to storage in parts, with progress and Cancel.
 */
export async function postChannelMedia(channelId: string, kind: 'image' | 'video', draft: MediaDraft, opts: UploadOpts = {}, hours?: number): Promise<ChannelStatus> {
  const size = draft.file ? draft.file.size : draft.bytes.length
  if (opts.signal?.aborted) throw new UploadCancelled()
  const created = await transfersApi.create({ purpose: 'status', fileName: kind === 'video' ? 'status.mp4' : 'status.jpg', contentType: draft.mimeType, size })
  try {
    if (created.storage === 's3') {
      if (draft.file) {
        const handle = new File(draft.file.uri).open(FileMode.ReadOnly)
        try {
          await transfersApi.uploadParts(created.id, (p) => { handle.offset = p.offset; return handle.readBytes(p.length) },
            { signal: opts.signal, onProgress: (a, b) => opts.onProgress?.(b ? a / b : 0) })
        } finally { try { handle.close() } catch { /* ignore */ } }
      } else {
        await transfersApi.uploadParts(created.id, draft.bytes, { signal: opts.signal, onProgress: (a, b) => opts.onProgress?.(b ? a / b : 0) })
      }
    } else {
      opts.onProgress?.(0)
      if (draft.file) await transfersApi.uploadFile(created.id, new File(draft.file.uri))
      else await transfersApi.upload(created.id, draft.bytes)
      opts.onProgress?.(1)
    }
  } catch (e) {
    if (e instanceof UploadCancelled) void transfersApi.abortParts(created.id).catch(() => {})
    throw e
  }
  if (opts.signal?.aborted) { void transfersApi.complete(created.id).catch(() => {}); throw new UploadCancelled() }
  return channelsApi.postStatus(channelId, {
    kind, mediaTransferId: created.id, mimeType: draft.mimeType, width: draft.width, height: draft.height, durationMs: draft.durationMs,
    text: draft.caption?.trim() || undefined, hours
  })
}

export function postChannelText(channelId: string, text: string, bg: string, hours?: number): Promise<ChannelStatus> {
  return channelsApi.postStatus(channelId, { kind: 'text', text: text.trim(), bg: /^#[0-9A-Fa-f]{6}$/.test(bg) ? bg : undefined, hours })
}

export { viewsLabel } from './channelStatusModel'
