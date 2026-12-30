import { apiGet, apiDelete, http, unwrap } from '../core/http/client'

/** Server-side status of this account's encrypted backup (the server never sees inside it). */
export interface BackupInfo { exists: boolean; updatedAt: string | null; sizeBytes: number; mediaCount: number; mediaBytes: number }

const RAW = { headers: { 'Content-Type': 'application/octet-stream' }, transformRequest: [(d: unknown) => d], timeout: 180_000 }

export const backupsApi = {
  info: () => apiGet<BackupInfo>('/backups/me/info'),

  uploadManifest: async (bytes: Uint8Array): Promise<BackupInfo> => {
    const res = await http.put<{ data: BackupInfo }>('/backups/me', bytes, RAW)
    return unwrap(res.data)
  },
  downloadManifest: async (): Promise<Uint8Array> => {
    const res = await http.get<ArrayBuffer>('/backups/me', { responseType: 'arraybuffer', timeout: 180_000 })
    return new Uint8Array(res.data)
  },
  remove: () => apiDelete<void>('/backups/me'),

  mediaIds: () => apiGet<string[]>('/backups/me/media'),
  uploadMedia: async (id: string, bytes: Uint8Array): Promise<void> => {
    await http.put(`/backups/me/media/${encodeURIComponent(id)}`, bytes, RAW)
  },
  downloadMedia: async (id: string): Promise<Uint8Array> => {
    const res = await http.get<ArrayBuffer>(`/backups/me/media/${encodeURIComponent(id)}`, { responseType: 'arraybuffer', timeout: 180_000 })
    return new Uint8Array(res.data)
  }
}
