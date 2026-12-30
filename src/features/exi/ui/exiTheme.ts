/**
 * 12 Dec (owner): Exi Assistant palette - deep navy, purple, a touch of electric blue. The Exi screen always uses
 * it (a branded space, like a dark camera), whatever the app's colour style, so text on it is always light.
 */
export const EXI = {
  bgTop: '#0B1238',
  bgMid: '#080C26',
  bgBottom: '#04050F',
  surface: 'rgba(24,30,72,0.72)',
  surfaceSolid: '#141A42',
  surfaceRaised: '#1B2257',
  input: 'rgba(16,21,56,0.96)',
  border: 'rgba(139,92,246,0.30)',
  borderStrong: 'rgba(167,139,250,0.55)',
  hairline: 'rgba(255,255,255,0.08)',
  purple: '#8B5CF6',
  violet: '#A855F7',
  blue: '#3B82F6',
  electric: '#38BDF8',
  text: '#F4F6FF',
  muted: '#AEB4DA',
  faint: '#737AA6',
  success: '#34D399',
  danger: '#FF5C7A',
  /** Primary buttons (mic, send, confirm). */
  gradient: ['#7C3AED', '#9F5BFF'] as const,
  /** Hero banner wash. */
  heroGradient: ['rgba(91,61,224,0.55)', 'rgba(52,36,140,0.45)', 'rgba(30,58,138,0.40)'] as const,
  radius: { sm: 10, md: 14, lg: 18, pill: 999 }
}
