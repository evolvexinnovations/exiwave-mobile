import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View, Pressable, ActivityIndicator, Linking, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../../ui/components'
import { useTheme, FEATURE } from '../../../ui/theme'
import { useR23MT } from '../../../core/i18n/extra/r1123Misc'
import { stopSpeaking } from '../voice'
import { tint } from '../ui/tint'
import {
  EMBED_ORIGIN, afterError, stepItem, stepVolume, seekFromTap, clampSeek, clock, parsePlayerMsg, ytPlaying, commandJs,
  youtubeEmbedHtml, spotifyEmbedHtml, staysInside, youtubeWatchUrl, youtubeSearchUrl, spotifyTrackUrl, spotifyTrackUri,
  type MediaQueue, type PlayerCmd
} from './mediaModel'

const YT_RED = '#EF4444'
const SPOTIFY_GREEN = '#1DB954'

/** Open a song outside ExiWave: the app (YouTube / Spotify) when installed, else the browser. */
export function openOutside(kind: 'youtube' | 'spotify', id: string | null, queue: MediaQueue): void {
  const web = kind === 'youtube' ? (id ? youtubeWatchUrl(id) : queue.url.replace('https://m.youtube.com/', 'https://www.youtube.com/')) : (id ? spotifyTrackUrl(id) : queue.url)
  const app = kind === 'spotify' ? (id ? spotifyTrackUri(id) : queue.appUri) : web
  Linking.openURL(app).catch(() => { void Linking.openURL(web).catch(() => {}) })
}

/**
 * The embedded player with ExiWave's own controls: previous / back 10 s / play-pause / forward 10 s /
 * next, a seek bar, volume (YouTube; Spotify gives apps no volume control) and the related songs list.
 * Used inside the Exi chat card and on the full-screen /player.
 */
export function ExiMediaPlayer({ queue, autoStart = true, large = false }: { queue: MediaQueue; autoStart?: boolean; large?: boolean }) {
  const t = useTheme()
  const m = useR23MT()
  const yt = queue.kind === 'youtube'
  const accent = yt ? YT_RED : SPOTIFY_GREEN
  const items = queue.items
  const web = useRef<WebView>(null)
  const [index, setIndex] = useState(0)
  const [pageId, setPageId] = useState(items[0]?.id ?? '')
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState<Set<number>>(() => new Set())
  const [ready, setReady] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [pos, setPos] = useState(0)
  const [dur, setDur] = useState(0)
  const [vol, setVol] = useState(100)
  const [muted, setMuted] = useState(false)
  const [notice, setNotice] = useState<'skipped' | 'allBlocked' | 'failed' | null>(null)
  const [drag, setDrag] = useState<number | null>(null)
  // Narrow cards (a 360 dp phone's chat bubble is ~230 dp wide): smaller transport buttons so all five fit.
  const [narrow, setNarrow] = useState(false)
  const barW = useRef(0)
  const spokeStopped = useRef(false)
  const endedFor = useRef<string | null>(null)
  const indexRef = useRef(0)
  const failedRef = useRef(failed)
  useEffect(() => { indexRef.current = index; failedRef.current = failed }, [index, failed])

  // The page is built once per (re)try; changing songs is a command, so the player isn't reloaded.
  const html = useMemo(() => (yt ? youtubeEmbedHtml(pageId) : spotifyEmbedHtml(pageId)), [yt, pageId])

  const send = useCallback((cmd: PlayerCmd) => { web.current?.injectJavaScript(commandJs(queue.kind, cmd)) }, [queue.kind])

  const go = useCallback((i: number) => {
    const it = items[i]
    if (!it) return
    setIndex(i); setPos(0); setDur(0); endedFor.current = null
    send({ op: 'load', id: it.id })
  }, [items, send])

  function onMessage(e: WebViewMessageEvent) {
    const msg = parsePlayerMsg(e.nativeEvent.data)
    if (!msg) return
    switch (msg.t) {
      case 'ready':
        setReady(true); setNotice((n) => (n === 'failed' ? null : n))
        if (!autoStart) send({ op: 'pause' })
        return
      case 'loadFailed':
        setNotice('failed'); return
      case 'state': {
        const p = ytPlaying(msg.s)
        setPlaying(p)
        if (p && !spokeStopped.current) { spokeStopped.current = true; stopSpeaking() }
        if (msg.s === 1) setNotice((n) => (n === 'skipped' ? null : n))
        if (msg.s === 0) { const n = stepItem(indexRef.current, items.length, 1, failedRef.current); if (n != null && n > indexRef.current) go(n) }
        return
      }
      case 'time':
        if (drag == null) setPos(msg.pos)
        setDur(msg.dur)
        if (typeof msg.vol === 'number') setVol(msg.vol)
        if (typeof msg.muted === 'boolean') setMuted(msg.muted)
        if (typeof msg.paused === 'boolean') {
          // Spotify reports play state with the time.
          setPlaying(!msg.paused)
          if (!msg.paused && !spokeStopped.current) { spokeStopped.current = true; stopSpeaking() }
          const id = items[indexRef.current]?.id ?? ''
          if (msg.paused && msg.dur > 0 && msg.pos >= msg.dur - 0.6 && endedFor.current !== id) {
            endedFor.current = id
            const n = stepItem(indexRef.current, items.length, 1, failedRef.current)
            if (n != null && n > indexRef.current) go(n)
          }
        }
        return
      case 'error': {
        const nextFailed = new Set(failedRef.current); nextFailed.add(indexRef.current)
        setFailed(nextFailed)
        const n = afterError(indexRef.current, items.length, nextFailed)
        if (n === 'outside') { setNotice('allBlocked'); setPlaying(false); return }
        setNotice('skipped')
        // Before the page's player is ready commands are ignored: rebuild the page on the next song instead.
        if (ready) go(n)
        else { setReady(false); setIndex(n); setPos(0); setDur(0); setPageId(items[n]?.id ?? '') }
        return
      }
    }
  }

  function retry() {
    setNotice(null); setReady(false); setFailed(new Set())
    setPageId(items[index]?.id ?? ''); setAttempt((a) => a + 1)
  }

  const shownPos = drag ?? pos
  const frac = dur > 0 ? Math.max(0, Math.min(1, shownPos / dur)) : 0
  const seekAt = (e: GestureResponderEvent) => seekFromTap(e.nativeEvent.locationX, barW.current, dur)
  const current = items[index]
  const canStep = items.length > 1

  return (
    <View style={{ gap: 10 }} onLayout={(e) => setNarrow(e.nativeEvent.layout.width < 260)}>
      <View style={{ borderRadius: 12, overflow: 'hidden', backgroundColor: yt ? '#000' : 'transparent', ...(yt ? { width: '100%', aspectRatio: 16 / 9 } : { height: 152 }) }}>
        {notice === 'failed' ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 14, gap: 8, backgroundColor: t.colors.surface }}>
            <Ionicons name="cloud-offline-outline" size={28} color={t.colors.textMuted} />
            <Txt size="sm" muted style={{ textAlign: 'center' }}>{m('r23m.media.failed')}</Txt>
            <Pressable onPress={retry} accessibilityRole="button" hitSlop={6} style={({ pressed }) => [{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, backgroundColor: tint(accent, t.dark) }, pressed && { opacity: 0.7 }]}>
              <Txt size="sm" weight="700" color={accent}>{m('r23m.media.retry')}</Txt>
            </Pressable>
          </View>
        ) : (
          <WebView
            key={`${pageId}:${attempt}`}
            ref={web}
            source={{ html, baseUrl: EMBED_ORIGIN }}
            originWhitelist={['*']}
            style={{ flex: 1, backgroundColor: yt ? '#000' : 'transparent' }}
            containerStyle={{ backgroundColor: 'transparent' }}
            javaScriptEnabled
            domStorageEnabled
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            allowsFullscreenVideo={false}
            sharedCookiesEnabled
            thirdPartyCookiesEnabled
            setSupportMultipleWindows={false}
            scrollEnabled={false}
            bounces={false}
            onMessage={onMessage}
            onError={() => setNotice('failed')}
            onHttpError={(e) => { if (e.nativeEvent.url?.startsWith(EMBED_ORIGIN) && e.nativeEvent.statusCode >= 500) setNotice('failed') }}
            onShouldStartLoadWithRequest={(req) => {
              if (staysInside(req.url, req.isTopFrame)) return true
              // "Watch on YouTube" / "Open Spotify" links and ads: outside the app, never inside the card.
              if (/^(intent|vnd\.youtube|youtube|spotify|market):/i.test(req.url)) { void Linking.openURL(req.url).catch(() => {}); return false }
              if (/^https?:\/\//i.test(req.url)) void Linking.openURL(req.url).catch(() => {})
              return false
            }}
          />
        )}
        {!ready && notice !== 'failed' && (
          <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <ActivityIndicator color={yt ? '#fff' : accent} />
            {yt && <Txt size="xs" color="rgba(255,255,255,0.8)">{m('r23m.media.loading')}</Txt>}
          </View>
        )}
      </View>

      {notice === 'skipped' && <Txt size="xs" muted>{m('r23m.media.skipped')}</Txt>}
      {notice === 'allBlocked' && (
        <View style={{ gap: 6 }}>
          <Txt size="sm" color={t.colors.danger}>{m('r23m.media.allBlocked')}</Txt>
          <SmallBtn icon="logo-youtube" label={m('r23m.media.openYouTube')} color={YT_RED} onPress={() => openOutside('youtube', null, { ...queue, url: youtubeSearchUrl(queue.query) })} />
        </View>
      )}

      {/* Seek bar */}
      <View style={{ gap: 2 }}>
        <View
          onLayout={(e: LayoutChangeEvent) => { barW.current = e.nativeEvent.layout.width }}
          onStartShouldSetResponder={() => dur > 0}
          onMoveShouldSetResponder={() => dur > 0}
          onResponderTerminationRequest={() => false}
          onResponderGrant={(e) => setDrag(seekAt(e))}
          onResponderMove={(e) => setDrag(seekAt(e))}
          onResponderRelease={(e) => { const s = clampSeek(seekAt(e), dur); setDrag(null); setPos(s); send({ op: 'seek', sec: s }) }}
          onResponderTerminate={() => setDrag(null)}
          accessible accessibilityRole="adjustable" accessibilityLabel={m('r23m.media.seek')} accessibilityValue={{ min: 0, max: Math.round(dur), now: Math.round(shownPos), text: `${clock(shownPos)} / ${clock(dur)}` }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => { const s = clampSeek(pos + (e.nativeEvent.actionName === 'increment' ? 10 : -10), dur); setPos(s); send({ op: 'seek', sec: s }) }}
          style={{ height: 24, justifyContent: 'center' }}>
          <View style={{ height: 4, borderRadius: 2, backgroundColor: t.colors.border, overflow: 'hidden' }}>
            <View style={{ width: `${frac * 100}%`, height: 4, backgroundColor: accent }} />
          </View>
          <View pointerEvents="none" style={{ position: 'absolute', left: `${frac * 100}%`, marginLeft: -7, width: 14, height: 14, borderRadius: 7, backgroundColor: accent, opacity: dur > 0 ? 1 : 0.4 }} />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Txt size="xs" faint>{clock(shownPos)}</Txt>
          <Txt size="xs" faint>{dur > 0 ? clock(dur) : '--:--'}</Txt>
        </View>
      </View>

      {/* Transport */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: large ? 12 : 0 }}>
        <RoundBtn small={narrow} icon="play-skip-back" label={m('r23m.media.prev')} disabled={!canStep} onPress={() => { const n = stepItem(index, items.length, -1, failed); if (n != null) go(n) }} />
        <RoundBtn small={narrow} icon="play-back" label={m('r23m.media.back10')} disabled={!ready} onPress={() => { const s = clampSeek(pos - 10, dur); setPos(s); send({ op: 'seek', sec: s }) }} />
        <Pressable onPress={() => send({ op: playing ? 'pause' : 'play' })} disabled={!ready} accessibilityRole="button" accessibilityLabel={m(playing ? 'r23m.media.pause' : 'r23m.media.play')}
          style={({ pressed }) => [{ width: narrow ? 46 : 54, height: narrow ? 46 : 54, borderRadius: 27, backgroundColor: accent, alignItems: 'center', justifyContent: 'center', opacity: ready ? 1 : 0.5 }, pressed && { transform: [{ scale: 0.95 }] }]}>
          <Ionicons name={playing ? 'pause' : 'play'} size={26} color="#fff" style={playing ? undefined : { marginLeft: 3 }} />
        </Pressable>
        <RoundBtn small={narrow} icon="play-forward" label={m('r23m.media.fwd10')} disabled={!ready} onPress={() => { const s = clampSeek(pos + 10, dur); setPos(s); send({ op: 'seek', sec: s }) }} />
        <RoundBtn small={narrow} icon="play-skip-forward" label={m('r23m.media.next')} disabled={!canStep} onPress={() => { const n = stepItem(index, items.length, 1, failed); if (n != null) go(n) }} />
      </View>

      {/* Volume */}
      {yt ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <RoundBtn small icon={muted || vol === 0 ? 'volume-mute' : vol < 50 ? 'volume-low' : 'volume-high'} label={m(muted ? 'r23m.media.unmute' : 'r23m.media.mute')} disabled={!ready} onPress={() => send({ op: muted ? 'unmute' : 'mute' })} />
          <RoundBtn small icon="remove" label={m('r23m.media.volDown')} disabled={!ready} onPress={() => { const v = stepVolume(vol, -10); setVol(v); send({ op: 'vol', v }) }} />
          <View accessible accessibilityRole="adjustable" accessibilityLabel={m('r23m.media.volume')} accessibilityValue={{ min: 0, max: 100, now: muted ? 0 : vol }}
            style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: t.colors.border, overflow: 'hidden' }}>
            <View style={{ width: `${muted ? 0 : vol}%`, height: 6, backgroundColor: accent }} />
          </View>
          <RoundBtn small icon="add" label={m('r23m.media.volUp')} disabled={!ready} onPress={() => { const v = stepVolume(vol, 10); setVol(v); send({ op: 'vol', v }) }} />
          <Txt size="xs" faint style={{ width: 34, textAlign: 'right' }}>{muted ? 0 : vol}%</Txt>
        </View>
      ) : (
        <Txt size="xs" faint>{m('r23m.media.spotifyVolume')}</Txt>
      )}

      {/* Related songs (the other results Exi found) */}
      {items.length > 1 && (
        <View style={{ gap: 2 }}>
          <Txt size="xs" weight="700" muted style={{ marginBottom: 2 }}>{m('r23m.media.related').toUpperCase()}</Txt>
          {items.map((it, i) => {
            const now = i === index
            const bad = failed.has(i)
            return (
              <Pressable key={it.id} onPress={() => { if (!now) { setFailed((f) => { const n = new Set(f); n.delete(i); return n }); go(i) } }} disabled={now}
                accessibilityRole="button" accessibilityLabel={`${it.title}${it.sub ? `, ${it.sub}` : ''}`} accessibilityState={{ selected: now }}
                style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 10, backgroundColor: now ? tint(accent, t.dark) : 'transparent', opacity: bad ? 0.5 : 1 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                <Ionicons name={now ? 'musical-notes' : 'play-circle-outline'} size={18} color={now ? accent : t.colors.textMuted} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt size="sm" weight={now ? '700' : '500'} numberOfLines={1}>{it.title}</Txt>
                  {!!(now || it.sub) && <Txt size="xs" faint numberOfLines={1}>{now ? m('r23m.media.nowPlaying') + (it.sub ? ` · ${it.sub}` : '') : it.sub}</Txt>}
                </View>
              </Pressable>
            )
          })}
        </View>
      )}

      {!yt && <Txt size="xs" faint>{m('r23m.media.spotifyNote')}</Txt>}
      <SmallBtn icon={yt ? 'logo-youtube' : 'musical-notes'} label={m(yt ? 'r23m.media.openYouTube' : 'r23m.media.openSpotify')} color={yt ? YT_RED : FEATURE.calls}
        onPress={() => openOutside(queue.kind, current?.id ?? null, queue)} />
    </View>
  )
}

function RoundBtn({ icon, label, onPress, disabled, small }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; disabled?: boolean; small?: boolean }) {
  const t = useTheme()
  const s = small ? 36 : 44
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} hitSlop={4}
      style={({ pressed }) => [{ width: s, height: s, borderRadius: s / 2, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.35 : 1 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Ionicons name={icon} size={small ? 18 : 22} color={t.colors.text} />
    </Pressable>
  )
}

export function SmallBtn({ icon, label, color, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; color: string; onPress: () => void }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={4}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 12, borderRadius: 10, alignSelf: 'flex-start' }, pressed && { backgroundColor: tint(color, t.dark) }]}>
      <Ionicons name={icon} size={15} color={color} />
      <Txt size="sm" weight="700" color={color}>{label}</Txt>
    </Pressable>
  )
}
