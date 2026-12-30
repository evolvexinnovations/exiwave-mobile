/**
 * 5 Dec (owner): a YouTube link sent in a chat should play inside ExiWave (the same player Exi uses), not leave
 * the app. The video id from the usual link shapes; null for anything else (channels, playlists only, other sites).
 */
const HOSTS = /^(www\.|m\.|music\.)?(youtube\.com|youtube-nocookie\.com)$/i
const ID = /^[A-Za-z0-9_-]{11}$/

export function youtubeVideoId(raw: string): string | null {
  let u: URL
  try { u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : 'https://' + raw.trim()) } catch { return null }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
  const host = u.hostname.toLowerCase()
  let id: string | null = null
  if (host === 'youtu.be' || host === 'www.youtu.be') id = u.pathname.split('/')[1] ?? null
  else if (HOSTS.test(host)) {
    const parts = u.pathname.split('/').filter(Boolean)
    if (parts[0] === 'watch') id = u.searchParams.get('v')
    else if (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live' || parts[0] === 'v') id = parts[1] ?? null
  }
  return id && ID.test(id) ? id : null
}
