import { BRANDS, featureColors, type Brand, type ColorStyle } from './themeModel'
export { initials } from './themeModel'
export { featureColors, effectiveScheme, type ColorStyle } from './themeModel'

/**
 * ExiWave design tokens. 21 Dec 2026 (owner): one look only — black canvas, indigo-black cards with a
 * violet glow outline, purple gradients. No light mode, no system mode, no Classic colours. Saved
 * "Appearance" choices from older builds are ignored.
 */
export const BRAND: Brand = { ...BRANDS.neon }

export const FEATURE = {
  chats: BRAND.purple,
  calls: BRAND.purple,
  circles: BRAND.purple,
  games: BRAND.purple,
  share: BRAND.purple,
  exi: BRAND.purple
}

interface Palette {
  bg: string
  surface: string
  surfaceAlt: string
  card: string
  border: string
  text: string
  textMuted: string
  textFaint: string
  primary: string
  primaryText: string
  danger: string
  success: string
  bubbleOut: string
  bubbleOutText: string
  bubbleIn: string
  bubbleInText: string
  overlay: string
  /** Own-message bubble gradient (left → right). `bubbleOut` is the flat fallback / mid colour. */
  bubbleMine: readonly [string, string]
  /** Incoming bubble surface (a card on the canvas). */
  bubbleTheirs: string
  /** The violet accent as a gradient, for pills, rings and round action buttons. */
  accentGradient: readonly [string, string]
  /** Soft tint of the accent for selected rows, icon tiles and the active tab halo. */
  accentSoft: string
  /** Translucent "glass" surface for bars that float over content (tab bar, composer, header). */
  glass: string
  /** Read-receipt tick colour (cyan on violet). */
  tickRead: string
  /** Frosted card that lets the glowing backdrop show through (main screens). */
  glassCard: string
  /** Soft violet outline for glass cards, pills and buttons. */
  glassBorder: string
}

/**
 * The ExiWave look (21 Dec, owner's reference screens — the only theme): a pure-black canvas, deep
 * indigo-black cards with a glowing violet outline, lavender secondary text, violet → purple gradients.
 */
const neonDark: Palette = {
  bg: '#000000', surface: '#0E0B1F', surfaceAlt: '#151030', card: '#100C24', border: 'rgba(139,92,246,0.16)',
  text: '#FFFFFF', textMuted: '#B3ACD6', textFaint: '#7A7399', primary: '#8B5CF6', primaryText: '#FFFFFF',
  danger: '#FF4D6D', success: '#22C55E', bubbleOut: '#7C3AED', bubbleOutText: '#FFFFFF', bubbleIn: '#161130', bubbleInText: '#FFFFFF',
  overlay: 'rgba(3,0,12,0.75)', bubbleMine: ['#6D28D9', '#9333EA'], bubbleTheirs: '#161130', accentGradient: BRANDS.neon.gradient,
  accentSoft: 'rgba(139,92,246,0.20)', glass: 'rgba(11,8,26,0.94)', tickRead: '#38BDF8', glassCard: 'rgba(18,13,40,0.82)', glassBorder: 'rgba(139,92,246,0.42)'
}

/** Switch BRAND / FEATURE to a colour style in place, so every render-time read follows. */
export function applyColorStyle(_style?: ColorStyle): void {
  Object.assign(BRAND, BRANDS.neon)
  Object.assign(FEATURE, featureColors('neon'))
}



export const SPACING = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 }
export const RADIUS = { sm: 8, md: 12, lg: 16, xl: 24, pill: 999 }
export const FONT = { xs: 12, sm: 13, md: 15, lg: 17, xl: 20, xxl: 26, display: 32 }

export interface Theme {
  dark: boolean
  colors: Palette
  spacing: typeof SPACING
  radius: typeof RADIUS
  font: typeof FONT
}

/** Always dark (21 Dec, owner: no light mode, no system mode — just the ExiWave look). */
export function useEffectiveScheme(): 'light' | 'dark' {
  return 'dark'
}

/** Always the black + purple style; an old saved "classic" is ignored. */
export function useColorStyle(): ColorStyle {
  return 'neon'
}

export function useTheme(): Theme {
  return THEME
}

const THEME: Theme = { dark: true, colors: neonDark, spacing: SPACING, radius: RADIUS, font: FONT }

/** Deterministic avatar color from an id, drawn from the brand accents. */
export function avatarColor(seed: string): string {
  const palette = [BRAND.blue, BRAND.violet, BRAND.pink, BRAND.green, BRAND.orange, '#22B8CF', '#0EA5E9', BRAND.purple]
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0
  return palette[h % palette.length]
}

// One look only (21 Dec): set once at start-up.
applyColorStyle('neon')
