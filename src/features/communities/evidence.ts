import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { verificationApi } from '../../modules/circles'
import type { EvidenceView } from '../../modules/types'

/** Open a verification document (managers of that community or reviewers only — the server checks). */
export async function openEvidence(requestId: string, ev: EvidenceView): Promise<void> {
  const bytes = new Uint8Array(await verificationApi.evidence(requestId, ev.id))
  const ext = ev.contentType === 'application/pdf' ? '.pdf' : ev.contentType === 'image/png' ? '.png' : '.jpg'
  const f = new File(Paths.cache, `verification-${ev.id}${ext}`)
  try { if (f.exists) f.delete() } catch { /* ignore */ }
  f.create()
  f.write(bytes)
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(f.uri, { mimeType: ev.contentType })
}

export function humanBytes(n: number): string {
  return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`
}
