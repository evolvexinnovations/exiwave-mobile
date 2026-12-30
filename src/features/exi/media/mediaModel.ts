/**
 * The in-chat music player for Exi (tester rows 60 / 61, 23 Nov). Pure — no React Native — so it is
 * unit-tested in test/r1123-misc.test.ts.
 *
 * YouTube: the official IFrame Player API inside a WebView (play / pause / seek / volume, and the other
 * results Exi returned as "related songs"). Some owners forbid embedding (player errors 101 / 150, and
 * 152 / 153 for a bad embed config): we skip to the next result, and when none can play we offer YouTube.
 * Spotify: the official Spotify Embed (iFrame API) — 30-second previews, full songs when the listener is
 * logged in to Spotify inside that player. Spotify gives other apps no volume control: the phone's
 * buttons are used. "Open in Spotify" is the secondary action.
 */

export type MediaKind = 'youtube' | 'spotify'
export interface MediaItem { id: string; title: string; sub: string }
export interface MediaQueue { kind: MediaKind; query: string; items: MediaItem[]; url: string; appUri: string }

export const YT_ID = /^[A-Za-z0-9_-]{6,20}$/
export const SPOTIFY_ID = /^[A-Za-z0-9]{10,40}$/
/** The page origin the embed is hosted from (YouTube refuses embeds with no referrer: error 153). */
export const EMBED_ORIGIN = 'https://www.exiwave.org'
const MAX_ITEMS = 8

const str = (v: unknown) => (typeof v === 'string' ? v : '')

/** Build the play queue from an Exi `youtube.handoff` / `spotify.handoff` result's data. Null when it isn't one. */
export function queueFromHandoff(action: string | null | undefined, data: Record<string, unknown> | null | undefined): MediaQueue | null {
  if (action !== 'youtube.handoff' && action !== 'spotify.handoff') return null
  const d = data ?? {}
  const url = str(d.url)
  if (!url) return null
  const kind: MediaKind = action === 'youtube.handoff' ? 'youtube' : 'spotify'
  const query = str(d.query).trim()
  const items: MediaItem[] = []
  const seen = new Set<string>()
  const add = (id: string, title: string, sub: string) => {
    if (!(kind === 'youtube' ? YT_ID : SPOTIFY_ID).test(id) || seen.has(id) || items.length >= MAX_ITEMS) return
    seen.add(id); items.push({ id, title: title.trim() || query, sub: sub.trim() })
  }
  if (kind === 'youtube') {
    add(str(d.videoId), str(d.title), str(d.channel))
    if (Array.isArray(d.videos)) for (const v of d.videos as Record<string, unknown>[]) if (v && typeof v === 'object') add(str(v.videoId), str(v.title), str(v.channel))
  } else {
    const fromUrl = /^https:\/\/open\.spotify\.com\/track\/([A-Za-z0-9]{10,40})/.exec(url)?.[1] ?? ''
    add(str(d.trackId) || fromUrl, str(d.title), str(d.artist))
    if (Array.isArray(d.tracks)) for (const v of d.tracks as Record<string, unknown>[]) if (v && typeof v === 'object') add(str(v.trackId), str(v.title), str(v.artist))
  }
  const appUri = str(d.uri) || (kind === 'spotify' ? `spotify:search:${encodeURIComponent(query)}` : url)
  return { kind, query, items, url, appUri }
}

/** Queue → route params for the full-screen /player (strings only). */
export function queueParam(q: MediaQueue): string {
  try { return JSON.stringify(q.items.slice(0, MAX_ITEMS)) } catch { return '[]' }
}
/** Route param → items (validated again: it came through a URL). */
export function itemsFromParam(kind: MediaKind, raw: string | null | undefined): MediaItem[] {
  if (!raw) return []
  try {
    const v = JSON.parse(raw) as unknown
    if (!Array.isArray(v)) return []
    const re = kind === 'youtube' ? YT_ID : SPOTIFY_ID
    return v.filter((x): x is MediaItem => !!x && typeof x === 'object' && typeof (x as MediaItem).id === 'string' && re.test((x as MediaItem).id))
      .map((x) => ({ id: x.id, title: typeof x.title === 'string' ? x.title : '', sub: typeof x.sub === 'string' ? x.sub : '' })).slice(0, MAX_ITEMS)
  } catch { return [] }
}

/** YouTube player errors where trying another result is the right move (embedding refused / not playable). */
export function isEmbedBlocked(code: number): boolean { return code === 101 || code === 150 || code === 152 || code === 153 }

/**
 * After a player error on item `index`: the next result that hasn't failed yet, or 'outside' when none is
 * left (open YouTube). Every error skips (2 bad id, 5 HTML5, 100 removed/private, 101/150 no embedding).
 */
export function afterError(index: number, count: number, failed: ReadonlySet<number>): number | 'outside' {
  for (let step = 1; step < count; step++) {
    const i = (index + step) % count
    if (!failed.has(i)) return i
  }
  return 'outside'
}

/** Next / previous song in the list (wraps), skipping ones that failed. Null when there's no other. */
export function stepItem(index: number, count: number, dir: 1 | -1, failed: ReadonlySet<number> = new Set()): number | null {
  for (let step = 1; step < count; step++) {
    const i = (index + dir * step + count * step) % count
    if (!failed.has(i)) return i
  }
  return null
}

export function clampVolume(v: number): number { return Math.max(0, Math.min(100, Math.round(Number.isFinite(v) ? v : 0))) }
export function stepVolume(v: number, delta: number): number { return clampVolume(Math.round((v + delta) / 10) * 10) }

/** Seek position (seconds) for a tap at `x` on a bar `width` wide. */
export function seekFromTap(x: number, width: number, duration: number): number {
  if (!(width > 0) || !(duration > 0)) return 0
  return Math.max(0, Math.min(duration, (x / width) * duration))
}
export function clampSeek(sec: number, duration: number): number {
  if (!(duration > 0)) return Math.max(0, sec)
  return Math.max(0, Math.min(duration - 0.5, sec))
}

/** 0:07, 3:45, 1:02:03. */
export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`
}

// ------------------------------------------------------------------ bridge

export type PlayerMsg =
  | { t: 'ready' }
  | { t: 'state'; s: number }
  | { t: 'time'; pos: number; dur: number; vol?: number; muted?: boolean; paused?: boolean }
  | { t: 'error'; code: number }
  | { t: 'loadFailed' }

/** Parse a message from the player page. Anything unexpected → null (the page is third-party code). */
export function parsePlayerMsg(raw: string): PlayerMsg | null {
  let v: unknown
  try { v = JSON.parse(raw) } catch { return null }
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0)
  switch (o.t) {
    case 'ready': return { t: 'ready' }
    case 'loadFailed': return { t: 'loadFailed' }
    case 'state': return { t: 'state', s: num(o.s) }
    case 'error': return { t: 'error', code: num(o.code) }
    case 'time': return {
      t: 'time', pos: Math.max(0, num(o.pos)), dur: Math.max(0, num(o.dur)),
      ...(typeof o.vol === 'number' ? { vol: clampVolume(o.vol) } : {}),
      ...(typeof o.muted === 'boolean' ? { muted: o.muted } : {}),
      ...(typeof o.paused === 'boolean' ? { paused: o.paused } : {})
    }
    default: return null
  }
}

/** YouTube IFrame player state → playing? (1 playing, 3 buffering count as playing for the button.) */
export function ytPlaying(state: number): boolean { return state === 1 || state === 3 }

export type PlayerCmd =
  | { op: 'play' } | { op: 'pause' } | { op: 'seek'; sec: number } | { op: 'vol'; v: number }
  | { op: 'mute' } | { op: 'unmute' } | { op: 'load'; id: string }

/** JavaScript to inject for a command. Ids are re-validated; numbers are clamped. */
export function commandJs(kind: MediaKind, cmd: PlayerCmd): string {
  let c: PlayerCmd = cmd
  if (cmd.op === 'load' && !(kind === 'youtube' ? YT_ID : SPOTIFY_ID).test(cmd.id)) return 'true;'
  if (cmd.op === 'seek') c = { op: 'seek', sec: Math.max(0, Number.isFinite(cmd.sec) ? cmd.sec : 0) }
  if (cmd.op === 'vol') c = { op: 'vol', v: clampVolume(cmd.v) }
  return `try{window.__exi&&window.__exi(${JSON.stringify(c)})}catch(e){};true;`
}

const HEAD = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">'
  + '<style>html,body{margin:0;padding:0;background:#000;height:100%;overflow:hidden}#p{position:absolute;top:0;left:0;width:100%;height:100%}</style></head><body>'
const SEND = 'var send=function(o){try{window.ReactNativeWebView.postMessage(JSON.stringify(o))}catch(e){}};'

/** The page that hosts the YouTube IFrame player for `videoId` (validated). */
export function youtubeEmbedHtml(videoId: string, origin = EMBED_ORIGIN): string {
  const id = YT_ID.test(videoId) ? videoId : ''
  return HEAD + '<div id="p"></div><script>' + SEND
    + 'var player=null,ready=false;'
    + 'function tick(){if(!player||!ready)return;try{send({t:"time",pos:player.getCurrentTime()||0,dur:player.getDuration()||0,vol:player.getVolume(),muted:player.isMuted()})}catch(e){}}'
    + 'window.onYouTubeIframeAPIReady=function(){player=new YT.Player("p",{width:"100%",height:"100%",videoId:' + JSON.stringify(id) + ','
    + 'playerVars:{autoplay:1,playsinline:1,controls:1,rel:0,modestbranding:1,fs:0,enablejsapi:1,origin:' + JSON.stringify(origin) + ',widget_referrer:' + JSON.stringify(origin) + '},'
    + 'events:{onReady:function(e){ready=true;send({t:"ready"});try{e.target.playVideo()}catch(x){}setInterval(tick,500)},'
    + 'onStateChange:function(e){send({t:"state",s:e.data});tick()},'
    + 'onError:function(e){send({t:"error",code:e.data})}}})};'
    + 'window.__exi=function(c){if(!player||!ready)return;switch(c.op){'
    + 'case"play":player.playVideo();break;case"pause":player.pauseVideo();break;'
    + 'case"seek":player.seekTo(c.sec,true);break;'
    + 'case"vol":player.setVolume(c.v);if(c.v>0)player.unMute();else player.mute();break;'
    + 'case"mute":player.mute();break;case"unmute":player.unMute();break;'
    + 'case"load":player.loadVideoById(c.id);break}tick()};'
    + '</script><script src="https://www.youtube.com/iframe_api" onerror="send({t:\'loadFailed\'})"></script></body></html>'
}

/** The page that hosts the Spotify Embed (iFrame API) for `trackId` (validated). */
export function spotifyEmbedHtml(trackId: string): string {
  const id = SPOTIFY_ID.test(trackId) ? trackId : ''
  return HEAD.replace('background:#000', 'background:transparent') + '<div id="p"></div><script>' + SEND
    + 'var ctl=null;'
    + 'window.onSpotifyIframeApiReady=function(API){API.createController(document.getElementById("p"),{uri:"spotify:track:' + id + '",width:"100%",height:"152"},function(c){ctl=c;'
    + 'c.addListener("ready",function(){send({t:"ready"});try{c.play()}catch(x){}});'
    + 'c.addListener("playback_update",function(e){var d=(e&&e.data)||{};send({t:"time",pos:(d.position||0)/1000,dur:(d.duration||0)/1000,paused:!!d.isPaused})})})};'
    + 'window.__exi=function(c){if(!ctl)return;switch(c.op){'
    + 'case"play":ctl.resume();break;case"pause":ctl.pause();break;'
    + 'case"seek":ctl.seek(c.sec);break;'
    + 'case"load":ctl.loadUri("spotify:track:"+c.id);try{ctl.play()}catch(x){}break}};'
    + '</script><script src="https://open.spotify.com/embed/iframe-api/v1" async onerror="send({t:\'loadFailed\'})"></script></body></html>'
}

/** Pages the player may load inside the WebView; anything else in the top frame opens outside the app. */
const INSIDE = /^https:\/\/([a-z0-9-]+\.)*(youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com|google\.com|gstatic\.com|doubleclick\.net|googleapis\.com|spotify\.com|scdn\.co|spotifycdn\.com)(\/|$)/i
export function staysInside(url: string, isTopFrame: boolean | undefined, origin = EMBED_ORIGIN): boolean {
  if (!url || url.startsWith('about:') || url.startsWith('data:') || url.startsWith('blob:')) return true
  if (url === origin || url.startsWith(`${origin}/`)) return true
  if (isTopFrame === false) return INSIDE.test(url) || /^https:\/\//i.test(url)
  return false
}

export function youtubeWatchUrl(id: string): string { return `https://www.youtube.com/watch?v=${YT_ID.test(id) ? id : ''}` }
export function youtubeSearchUrl(q: string): string { return `https://m.youtube.com/results?search_query=${encodeURIComponent(q.trim())}` }
export function spotifyTrackUrl(id: string): string { return `https://open.spotify.com/track/${SPOTIFY_ID.test(id) ? id : ''}` }
export function spotifyTrackUri(id: string): string { return `spotify:track:${SPOTIFY_ID.test(id) ? id : ''}` }
