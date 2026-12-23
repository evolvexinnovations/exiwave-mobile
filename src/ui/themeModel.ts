/** Pure colour-style data and rules (no React Native imports, so it can be unit-tested). */
export type ColorStyle = 'neon' | 'classic'

export type Brand = {
  gradient: readonly [string, string]; orb: readonly [string, string, string]
  cyan: string; blue: string; violet: string; purple: string; green: string; orange: string; pink: string
  /** "r,g,b" of the accent and the secondary glow, for tints: `rgba(${BRAND.accentRgb},0.3)`. */
  accentRgb: string; blueRgb: string
}

export const BRANDS: Record<ColorStyle, Brand> = {
  neon: { gradient: ['#7C3AED', '#A855F7'], orb: ['#6D28D9', '#8B5CF6', '#A855F7'], cyan: '#67E8F9', blue: '#6366F1', violet: '#8B5CF6', purple: '#A855F7', green: '#22C55E', orange: '#F97316', pink: '#C084FC', accentRgb: '168,85,247', blueRgb: '139,92,246' },
  classic: { gradient: ['#7C5CFF', '#A66CFF'], orb: ['#5B8CFF', '#7C5CFF', '#A66CFF'], cyan: '#67E8F9', blue: '#5B8CFF', violet: '#7C5CFF', purple: '#A66CFF', green: '#22C55E', orange: '#F97316', pink: '#E879F9', accentRgb: '124,92,255', blueRgb: '91,140,255' }
}

/** Icon colours per feature. Black: every icon purple. Classic: the earlier mixed accents. */
export function featureColors(style: ColorStyle): FeatureColors {
  const b = BRANDS[style] ?? BRANDS.neon
  if (style === 'classic') return { chats: b.violet, calls: b.green, circles: b.purple, games: b.violet, share: b.purple, exi: b.pink }
  return { chats: b.purple, calls: b.purple, circles: b.purple, games: b.purple, share: b.purple, exi: b.purple }
}

/**
 * Pure: the scheme actually used. 21 Dec (owner): ExiWave has ONE look — the black + purple glow theme.
 * No light mode, no "follow the phone", no Classic style; old saved choices are ignored.
 */
export function effectiveScheme(_style?: ColorStyle | null, _mode?: 'system' | 'light' | 'dark' | null, _system?: string | null): 'dark' {
  return 'dark'
}

/** 21 Dec: the only colour style. Anything saved earlier ("classic") reads as this. */
export function lockedColorStyle(_saved?: ColorStyle | null): ColorStyle {
  return 'neon'
}

export type FeatureColors = { chats: string; calls: string; circles: string; games: string; share: string; exi: string }

export function initials(name: string | null | undefined): string {
  // Contacts without a display name (server sends null) must not crash every list that shows avatars.
  // "(You)", "(Business)" and leading symbols are not part of a name: "gowthami (You)" showed "G(" (phone, 1 Dec).
  const parts = (name ?? '').replace(/\([^)]*\)/g, ' ').trim().split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+/u, '')).filter(Boolean)
  if (parts.length === 0) return '?'
  const first = (w: string) => Array.from(w)[0] ?? ''
  if (parts.length === 1) return Array.from(parts[0]).slice(0, 2).join('').toUpperCase()
  return (first(parts[0]) + first(parts[parts.length - 1])).toUpperCase()
}
