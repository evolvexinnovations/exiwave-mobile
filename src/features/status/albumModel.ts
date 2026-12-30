/**
 * 5 Dec (owner): the phone's albums, chosen inside ExiWave (Camera, Screenshots, WhatsApp Images…). Empty albums
 * are left out; the usual ones come first, then the rest by size.
 */
export type AlbumRow = { id: string; title: string; count: number }
const FIRST = ['camera', 'screenshots', 'downloads', 'download', 'exiwave', 'whatsapp images', 'pictures']
export function sortAlbums(list: readonly AlbumRow[]): AlbumRow[] {
  const rank = (a: AlbumRow) => { const i = FIRST.indexOf(a.title.trim().toLowerCase()); return i < 0 ? FIRST.length : i }
  return list.filter((a) => a.count > 0 && a.id && a.title?.trim())
    .slice()
    .sort((a, b) => rank(a) - rank(b) || b.count - a.count || a.title.localeCompare(b.title))
}
