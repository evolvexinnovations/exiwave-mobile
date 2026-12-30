// Pure helpers for push taps (no React Native imports, so tests can run them).

/** Only ExiWave's own console is opened from a push (never an address a push could make up). */
export function consoleLink(url: string | undefined): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && (u.hostname === 'www.exiwave.org' || u.hostname === 'exiwave.org') && u.pathname.startsWith('/console/') && !u.username && !u.password ? url : null
  } catch { return null }
}
