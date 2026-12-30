/** Where the WebView starts. Pure, so it is unit-tested. */
export function playerStartUrl(kind: string | undefined, query: string, url?: string, videoId?: string): string {
  const q = encodeURIComponent(query.trim())
  if (kind === 'spotify') return url && /^https:\/\/open\.spotify\.com\//.test(url) ? url : `https://open.spotify.com/search/${q}`
  if (videoId && /^[A-Za-z0-9_-]{6,20}$/.test(videoId)) return `https://m.youtube.com/watch?v=${videoId}&autoplay=1`
  if (url && /^https:\/\/(m|www)\.youtube\.com\//.test(url)) return url.replace('https://www.youtube.com/', 'https://m.youtube.com/')
  return `https://m.youtube.com/results?search_query=${q}`
}

/** The Spotify app link for the "open in app" hand-off: the exact track when Exi found one, else the search. */
export function spotifyAppUri(query: string, url?: string): string {
  const m = url ? /^https:\/\/open\.spotify\.com\/track\/([A-Za-z0-9]{10,40})/.exec(url) : null
  return m ? `spotify:track:${m[1]}` : `spotify:search:${encodeURIComponent(query.trim())}`
}

/** The YouTube app / browser link for the same video or search (www, not the mobile site). */
export function youtubeOutsideUrl(start: string): string {
  return start.replace('https://m.youtube.com/', 'https://www.youtube.com/').replace('&autoplay=1', '')
}

/**
 * What a load failure means for the person: the site couldn't be reached at all (network / blocked
 * Wi-Fi) or the page itself failed. Both get the same friendly screen with Retry and "open outside".
 */
export function playerLoadFailed(e: { code?: number; description?: string } | null | undefined): boolean {
  if (!e) return false
  return (typeof e.code === 'number' && e.code < 0) || /ERR_|net::/i.test(e.description ?? '')
}
