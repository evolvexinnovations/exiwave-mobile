// Pure (no React Native imports) so tests can load it.
/** 17 Dec (tester TC43): the "Aa" button cycles these; the alignment button cycles left → centre → right. */
export type StatusFont = 'bold' | 'serif' | 'mono' | 'script' | 'light'
export const STATUS_FONTS: StatusFont[] = ['bold', 'serif', 'mono', 'script', 'light']
export type StatusAlign = 'left' | 'center' | 'right'
export const STATUS_ALIGNS: StatusAlign[] = ['center', 'left', 'right']
export function nextOf<T>(list: readonly T[], cur: T | undefined): T {
  const i = cur === undefined ? -1 : list.indexOf(cur)
  return list[(i + 1) % list.length]
}
/** How a text status looks in a font (system fonts only, so it shows the same on every Android phone). */
export function statusFontStyle(font: StatusFont | undefined): { fontFamily?: string; fontWeight: '300' | '500' | '800'; fontStyle?: 'italic' } {
  switch (font) {
    case 'serif': return { fontFamily: 'serif', fontWeight: '800' }
    case 'mono': return { fontFamily: 'monospace', fontWeight: '500' }
    case 'script': return { fontFamily: 'serif', fontWeight: '500', fontStyle: 'italic' }
    case 'light': return { fontFamily: 'sans-serif-light', fontWeight: '300' }
    default: return { fontWeight: '800' }
  }
}
