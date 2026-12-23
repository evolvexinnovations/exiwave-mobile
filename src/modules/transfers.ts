import axios from 'axios'
import { File, UploadType } from 'expo-file-system'
import { apiGet, apiPost, http, unwrap } from '../core/http/client'
import { useAuthStore } from '../core/auth/authStore'

/** Mirror of the backend TransferService.TransferView. */
export interface TransferView {
  id: string
  senderId: string
  recipientUserId: string | null
  groupId: string | null
  fileName: string
  contentType: string
  declaredSize: number
  receivedSize: number
  checksumSha256: string | null
  state: 'CREATED' | 'READY' | 'COMPLETED' | 'CANCELLED' | 'EXPIRED'
  createdAt: string
  expiresAt: string
  maxBytes: number
  /** 'chat' (message attachment) or 'status' (a status photo/video, pinned to its status on post). */
  purpose: 'chat' | 'status'
  statusId: string | null
  /** 'relay' (API) or 's3' (large status video in private storage, TC-151). Older servers: absent. */
  storage?: 'relay' | 's3'
  largeMaxBytes?: number
}

/** What the server accepts (TC-151). Older servers have no /limits: the app falls back to the relay limit. */
export interface TransferLimits { relayMaxBytes: number; statusVideoMaxBytes: number; partSize: number }
export interface PartUrl { partNumber: number; url: string; offset: number; length: number }
/** Makes the bytes of one part on demand (must be exactly `p.length` bytes). */
export type PartSource = (p: PartUrl) => Uint8Array | Promise<Uint8Array>
export interface LargeUploadPlan { transferId: string; partSize: number; parts: PartUrl[]; urlsExpireAt: string }

export interface CreateTransfer {
  recipientUserId?: string
  groupId?: string
  fileName: string
  contentType: string
  size: number
  checksumSha256?: string
  /** 'status': no recipient/group; the blob is pinned to a status on POST /status and lives as long as it. */
  purpose?: 'chat' | 'status'
}

export const transfersApi = {
  create: (body: CreateTransfer) => apiPost<TransferView>('/transfers', body),
  meta: (id: string) => apiGet<TransferView>(`/transfers/${id}`),
  complete: (id: string) => apiPost<TransferView>(`/transfers/${id}/complete`),

  /** Raw octet-stream upload of the exact declared bytes. */
  async upload(id: string, bytes: Uint8Array): Promise<TransferView> {
    const res = await http.put<{ data: TransferView }>(`/transfers/${id}/content`, bytes, {
      headers: { 'Content-Type': 'application/octet-stream' },
      transformRequest: [(d) => d]
    })
    return unwrap(res.data)
  },

  /**
   * 21 Dec (file/PDF crash: out of memory): upload a file straight from disk — the native uploader streams it,
   * so the bytes never pass through JavaScript (an in-memory upload became a base64 copy a third bigger).
   */
  async uploadFile(id: string, file: File): Promise<TransferView> {
    const url = `${http.defaults.baseURL}/transfers/${id}/content`
    const attempt = async () => {
      const { token } = useAuthStore.getState()
      return file.upload(url, { httpMethod: 'PUT', uploadType: UploadType.BINARY_CONTENT, headers: { 'Content-Type': 'application/octet-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) } })
    }
    let res = await attempt()
    if (res.status === 401) {
      // An expired sign-in: any app request refreshes it (the app's HTTP client does that), then try once more.
      await transfersApi.meta(id)
      res = await attempt()
    }
    if (res.status < 200 || res.status >= 300) {
      let msg = `Upload failed (${res.status})`
      try { const j = JSON.parse(res.body) as { message?: string }; if (j?.message) msg = j.message } catch { /* not JSON */ }
      throw new Error(msg)
    }
    return (JSON.parse(res.body) as { data: TransferView }).data
  },

  /** Download the relayed bytes (recipient side). Large ones come straight from storage via a short-lived link. */
  async download(id: string): Promise<ArrayBuffer> {
    let link: string | null = null
    try { link = (await apiGet<{ url: string | null }>(`/transfers/${id}/link`)).url } catch { link = null } // older server: no /link
    if (link) {
      // A presigned storage URL: no app Authorization header (storage would refuse two kinds of auth).
      const res = await axios.get<ArrayBuffer>(link, { responseType: 'arraybuffer', timeout: 120_000 })
      return res.data
    }
    const res = await http.get<ArrayBuffer>(`/transfers/${id}/content`, { responseType: 'arraybuffer' })
    return res.data
  },

  /** A short-lived storage link for a large transfer, or null (relay transfer / older server). */
  async link(id: string): Promise<string | null> {
    try { return (await apiGet<{ url: string | null }>(`/transfers/${id}/link`)).url ?? null } catch { return null }
  },

  /**
   * Download straight into a file (never into memory) — for large status videos. Uses the storage link
   * when there is one, else the API with the app's sign-in. Returns the file; a failed download leaves none.
   */
  async downloadToFile(id: string, dest: File): Promise<File> {
    const link = await transfersApi.link(id)
    const url = link ?? `${http.defaults.baseURL}/transfers/${id}/content`
    const headers: Record<string, string> = {}
    if (!link) { const { token } = useAuthStore.getState(); if (token) headers.Authorization = `Bearer ${token}` }
    try { if (dest.exists) dest.delete() } catch { /* overwrite below */ }
    try {
      return await File.downloadFileAsync(url, dest, { headers, idempotent: true })
    } catch (e) {
      try { if (dest.exists) dest.delete() } catch { /* ignore */ }
      throw e
    }
  },

  limits: () => apiGet<TransferLimits>('/transfers/limits'),
  startParts: (id: string) => apiPost<LargeUploadPlan>(`/transfers/${id}/parts`),
  completeParts: (id: string, parts: { partNumber: number; etag: string }[]) => apiPost<TransferView>(`/transfers/${id}/parts/complete`, { parts }),
  abortParts: (id: string) => apiPost<TransferView>(`/transfers/${id}/parts/abort`),

  /**
   * Upload a large status video straight to storage in parts (TC-151): each part is PUT to its presigned
   * URL (no app credentials), retried up to 3 times on a network error; progress is reported per byte
   * sent; `signal` cancels (the parts already sent are dropped by the server). A failure part-way leaves
   * the transfer open, so Retry starts a fresh, clean upload of the same transfer.
   */
  async uploadParts(id: string, source: Uint8Array | PartSource, opts: { onProgress?: (sent: number, total: number) => void; signal?: AbortSignal } = {}): Promise<TransferView> {
    const plan = await transfersApi.startParts(id)
    const done: { partNumber: number; etag: string }[] = []
    let sent = 0
    const total = plan.parts.reduce((a, p) => a + p.length, 0)
    for (const p of plan.parts) {
      if (opts.signal?.aborted) throw new UploadCancelled()
      // A byte array is cut here; a PartSource makes each part on demand (large videos: read + encrypt one
      // piece of the file at a time, so the whole video is never in memory).
      const chunk = typeof source === 'function' ? await source(p) : source.subarray(p.offset, p.offset + p.length)
      if (chunk.length !== p.length) throw new Error('Part size mismatch')
      let etag: string | null = null
      for (let attempt = 0; attempt < 3 && !etag; attempt++) {
        if (opts.signal?.aborted) throw new UploadCancelled()
        try {
          const res = await axios.put(p.url, chunk, {
            headers: { 'Content-Type': 'application/octet-stream' },
            transformRequest: [(d) => d],
            timeout: 120_000,
            signal: opts.signal,
            onUploadProgress: (e) => opts.onProgress?.(sent + Math.min(p.length, e.loaded ?? 0), total)
          })
          etag = String(res.headers?.etag ?? res.headers?.ETag ?? '') || null
          if (!etag) throw new Error('No ETag')
        } catch (e) {
          if (opts.signal?.aborted || axios.isCancel(e)) throw new UploadCancelled()
          if (attempt === 2) throw e
          await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)))
        }
      }
      sent += p.length
      opts.onProgress?.(sent, total)
      done.push({ partNumber: p.partNumber, etag: etag! })
    }
    return transfersApi.completeParts(id, done)
  }
}

/** The person cancelled the upload. */
export class UploadCancelled extends Error { constructor() { super('UPLOAD_CANCELLED') } }
