import { backupsApi, type BackupInfo } from '../../modules/backups'

/**
 * Where an encrypted backup lives. Everything handed to a target is already encrypted (see
 * crypto.ts), so a target is just dumb byte storage: one manifest blob plus named media blobs.
 */
export interface BackupTarget {
  readonly kind: 'exiwave' | 'drive'
  info(): Promise<BackupInfo>
  uploadManifest(bytes: Uint8Array): Promise<void>
  downloadManifest(): Promise<Uint8Array>
  remove(): Promise<void>
  mediaIds(): Promise<string[]>
  uploadMedia(id: string, bytes: Uint8Array): Promise<void>
  downloadMedia(id: string): Promise<Uint8Array>
}

/** ExiWave's own storage (default): no third-party account needed. */
export const exiwaveTarget: BackupTarget = {
  kind: 'exiwave',
  info: () => backupsApi.info(),
  uploadManifest: async (b) => { await backupsApi.uploadManifest(b) },
  downloadManifest: () => backupsApi.downloadManifest(),
  remove: () => backupsApi.remove(),
  mediaIds: () => backupsApi.mediaIds(),
  uploadMedia: (id, b) => backupsApi.uploadMedia(id, b),
  downloadMedia: (id) => backupsApi.downloadMedia(id)
}
