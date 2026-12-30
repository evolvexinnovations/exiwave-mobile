import { useColorScheme } from 'react-native'
import { useAppPrefs } from '../core/prefs/appPrefs'
import { BRANDS, featureColors, effectiveScheme, type Brand, type ColorStyle } from './themeModel'
export { initials } from './themeModel'
export { featureColors, effectiveScheme, type ColorStyle } from './themeModel'

/**
 * ExiWave design tokens, in two colour styles (Settings → Themes). 23 Dec 2026 (owner): "default is black
 * and purple and if they want to change it their choice like before".
 * - "neon" = Black (default): always dark — black canvas, indigo-black cards with a violet glow outline.
 * - "classic": the earlier navy/indigo colours with one violet accent; follows Light / Dark / System.
 * BRAND / FEATURE are read during render, so applyColorStyle() switches them in place.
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

const classicLight: Palette = {
  bg: '#F4F2FF', surface: '#FFFFFF', surfaceAlt: '#F8F6FF', card: '#FFFFFF', border: 'rgba(20,16,60,0.08)',
  text: '#141A33', textMuted: '#646B8A', textFaint: '#9AA0BF', primary: '#7C5CFF', primaryText: '#FFFFFF',
  danger: '#E5484D', success: '#22C55E', bubbleOut: '#7C5CFF', bubbleOutText: '#FFFFFF', bubbleIn: '#FFFFFF', bubbleInText: '#141A33',
  overlay: 'rgba(20,16,60,0.5)', bubbleMine: BRANDS.classic.gradient, bubbleTheirs: '#FFFFFF', accentGradient: BRANDS.classic.gradient,
  accentSoft: 'rgba(124,92,255,0.12)', glass: 'rgba(255,255,255,0.88)', tickRead: '#1D8CF8', glassCard: 'rgba(255,255,255,0.78)', glassBorder: 'rgba(124,92,255,0.16)'
}

const classicDark: Palette = {
  bg: '#0A0A22', surface: '#141A33', surfaceAlt: '#10152B', card: '#1A2140', border: 'rgba(255,255,255,0.07)',
  text: '#F4F6FF', textMuted: '#9AA3C7', textFaint: '#6B7399', primary: '#8B6CFF', primaryText: '#FFFFFF',
  danger: '#FF5C7A', success: '#34D399', bubbleOut: '#7C5CFF', bubbleOutText: '#FFFFFF', bubbleIn: '#1A2140', bubbleInText: '#F4F6FF',
  overlay: 'rgba(0,0,0,0.6)', bubbleMine: BRANDS.classic.gradient, bubbleTheirs: '#1A2140', accentGradient: BRANDS.classic.gradient,
  accentSoft: 'rgba(124,92,255,0.18)', glass: 'rgba(16,14,46,0.72)', tickRead: '#4DA8FF', glassCard: 'rgba(32,28,84,0.42)', glassBorder: 'rgba(167,139,250,0.24)'
}

/**
 * The ExiWave look (21 Dec, owner's reference screens — the default theme): a pure-black canvas, deep
 * indigo-black cards with a glowing violet outline, lavender secondary text, violet → purple gradients.
 */
const neonDark: Palette = {
  bg: '#000000', surface: '#0E0B1F', surfaceAlt: '#151030', card: '#100C24', border: 'rgba(139,92,246,0.16)',
  text: '#FFFFFF', textMuted: '#B3ACD6', textFaint: '#7A7399', primary: '#8B5CF6', primaryText: '#FFFFFF',
  danger: '#FF4D6D', success: '#22C55E', bubbleOut: '#7C3AED', bubbleOutText: '#FFFFFF', bubbleIn: '#161130', bubbleInText: '#FFFFFF',
  overlay: 'rgba(3,0,12,0.75)', bubbleMine: ['#6D28D9', '#9333EA'], bubbleTheirs: '#161130', accentGradient: BRANDS.neon.gradient,
  accentSoft: 'rgba(139,92,246,0.20)', glass: 'rgba(11,8,26,0.94)', tickRead: '#4DA8FF', glassCard: 'rgba(18,13,40,0.82)', glassBorder: 'rgba(139,92,246,0.42)'
}

/** Switch BRAND / FEATURE to a colour style in place, so every render-time read follows. */
export function applyColorStyle(style: ColorStyle = 'neon'): void {
  Object.assign(BRAND, BRANDS[style] ?? BRANDS.neon)
  Object.assign(FEATURE, featureColors(style))
}

const PALETTES: Record<ColorStyle, { light: Palette; dark: Palette }> = {
  // Black is always dark, whatever the light/dark setting says.
  neon: { light: neonDark, dark: neonDark },
  classic: { light: classicLight, dark: classicDark }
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

/** Effective scheme: Black is always dark; Classic follows Light / Dark / System (the phone's setting). */
export function useEffectiveScheme(): 'light' | 'dark' {
  const system = useColorScheme()
  const mode = useAppPrefs((s) => s.themeMode)
  const style = useColorStyle()
  return effectiveScheme(style, mode, system)
}

/** The chosen colour style; Black + purple unless the user picked Classic. */
export function useColorStyle(): ColorStyle {
  return useAppPrefs((s) => s.colorStyle) === 'classic' ? 'classic' : 'neon'
}

export function useTheme(): Theme {
  const style = useColorStyle()
  const isDark = useEffectiveScheme() === 'dark'
  return isDark ? (style === 'classic' ? CLASSIC_DARK : NEON) : CLASSIC_LIGHT
}

// Fixed theme objects, so screens that memo on the theme don't re-render for nothing.
const NEON: Theme = { dark: true, colors: PALETTES.neon.dark, spacing: SPACING, radius: RADIUS, font: FONT }
const CLASSIC_DARK: Theme = { dark: true, colors: PALETTES.classic.dark, spacing: SPACING, radius: RADIUS, font: FONT }
const CLASSIC_LIGHT: Theme = { dark: false, colors: PALETTES.classic.light, spacing: SPACING, radius: RADIUS, font: FONT }

/** Deterministic avatar color from an id, drawn from the brand accents. */
export function avatarColor(seed: string): string {
  const palette = [BRAND.blue, BRAND.violet, BRAND.pink, BRAND.green, BRAND.orange, '#22B8CF', '#0EA5E9', BRAND.purple]
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0
  return palette[h % palette.length]
}

// Follow the setting: on start-up (after saved prefs load) and on every change, before subscribed
// screens re-render, so BRAND / FEATURE are already switched when they read them.
const styleOf = (c: unknown): ColorStyle => (c === 'classic' ? 'classic' : 'neon')
applyColorStyle(styleOf(useAppPrefs.getState().colorStyle))
useAppPrefs.subscribe((s) => { const st = styleOf(s.colorStyle); if (BRAND.gradient[0] !== BRANDS[st].gradient[0] || FEATURE.calls !== featureColors(st).calls) applyColorStyle(st) })
