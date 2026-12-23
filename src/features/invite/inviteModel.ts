/**
 * Invite a friend (4 Dec, owner): one link and one QR code that point at the ExiWave download page. Pure —
 * tested in test/owner-1204.test.ts.
 */
export function inviteLink(base: string): string {
  const b = (base || 'https://exiwave.org').trim().replace(/\/+$/, '')
  return /^https:\/\//i.test(b) ? b : 'https://exiwave.org'
}

export function inviteMessage(template: string, link: string): string {
  return template.split('{url}').join(link)
}

/** A data URL from react-native-svg's toDataURL → the base64 PNG part (it may come with or without the prefix). */
export function pngBase64(dataUrl: string | null | undefined): string | null {
  if (!dataUrl) return null
  const b = dataUrl.replace(/^data:image\/png;base64,/, '').trim()
  return /^[A-Za-z0-9+/=\s]+$/.test(b) && b.length > 100 ? b.replace(/\s+/g, '') : null
}
