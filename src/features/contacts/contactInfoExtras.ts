/** 5 Dec (Contact info mockup): what "Media, links & docs 10" counts — photos, videos, files, voice notes and links. */
export function mediaCountOf(list: readonly { deleted?: boolean; body: { transferId?: string; text?: string; kind?: string } }[] | undefined): number {
  let n = 0
  for (const m of list ?? []) {
    if (m.deleted) continue
    if (m.body.transferId) { n++; continue }
    if (m.body.text && /https?:\/\/\S+/i.test(m.body.text)) n++
  }
  return n
}
