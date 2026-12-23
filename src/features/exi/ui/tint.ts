/** A soft wash of an accent colour for icon tiles and pressed states — readable on dark and light surfaces. */
export function tint(hex: string, dark: boolean, alpha?: number): string {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16)
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255
  return `rgba(${r},${g},${b},${alpha ?? (dark ? 0.2 : 0.12)})`
}
