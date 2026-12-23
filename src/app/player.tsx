import { useEffect, useMemo, useState } from 'react'
import { View, ActivityIndicator, Linking, Pressable, ScrollView } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { WebView } from 'react-native-webview'
import * as WebBrowser from 'expo-web-browser'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Header, Row, Button } from '../ui/components'
import { useTheme, FEATURE } from '../ui/theme'
import { useT } from '../core/i18n'
import { useFixT } from '../core/i18n/extra/fixes1102'
import { playerStartUrl, spotifyAppUri, youtubeOutsideUrl, playerLoadFailed } from '../features/exi/playerUrl'
import { ExiMediaPlayer } from '../features/exi/media/ExiMediaPlayer'
import { queueFromHandoff, itemsFromParam, type MediaQueue } from '../features/exi/media/mediaModel'

/**
 * Player for Exi's "play …" requests.
 *  - YouTube: the mobile YouTube site inside the app (a video id opens that video, otherwise the results).
 *    If the site can't be reached (no internet, or a Wi-Fi that blocks YouTube) a clear screen offers
 *    Try again / open in the YouTube app — instead of the WebView's raw error page.
 *  - Spotify: Spotify blocks its web player inside other apps (the page stays black), so ExiWave hands
 *    off: the Spotify app when it's installed, otherwise the phone's browser (where the web player works).
 */
const ALLOWED = /^https:\/\/([a-z0-9-]+\.)*(youtube\.com|youtu\.be|youtube-nocookie\.com|ytimg\.com|googlevideo\.com|google\.com|gstatic\.com|googleusercontent\.com)(\/|$)/i

export default function Player() {
  const { kind, query, url, videoId, title, list } = useLocalSearchParams<{ kind: 'youtube' | 'spotify'; query: string; url?: string; videoId?: string; title?: string; list?: string }>()
  const q = (query ?? '').trim()
  const start = useMemo(() => playerStartUrl(kind, q, url, videoId), [kind, q, url, videoId])
  // 23 Nov (rows 60/61): with a known video / track, the same embedded player as the Exi chat (own
  // controls, related songs, blocked-embed fallback). Without one: the YouTube page / Spotify hand-off below.
  const queue = useMemo<MediaQueue | null>(() => {
    const k = kind === 'spotify' ? 'spotify' : 'youtube'
    const base = queueFromHandoff(`${k}.handoff`, { url: url || start, query: q, videoId: videoId ?? '', title: title ?? '' })
    if (!base) return null
    const fromList = itemsFromParam(k, list)
    return fromList.length ? { ...base, items: fromList } : base
  }, [kind, url, start, q, videoId, title, list])
  if (queue && queue.items.length > 0) return <EmbeddedPlayerScreen queue={queue} subtitle={title || q} />
  return kind === 'spotify'
    ? <SpotifyHandoff start={start} appUri={spotifyAppUri(q, url)} subtitle={title || q} />
    : <YouTubePlayer start={start} subtitle={title || q} />
}

function EmbeddedPlayerScreen({ queue, subtitle }: { queue: MediaQueue; subtitle: string }) {
  const t = useTheme()
  const router = useRouter()
  return (
    <Screen edges={['top', 'bottom']}>
      <Header title={queue.kind === 'spotify' ? 'Spotify' : 'YouTube'} subtitle={subtitle} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, paddingBottom: 40 }}>
        <ExiMediaPlayer queue={queue} large />
      </ScrollView>
    </Screen>
  )
}

async function openSpotify(appUri: string, webUrl: string): Promise<void> {
  try { await Linking.openURL(appUri); return } catch { /* no Spotify app */ }
  try { await WebBrowser.openBrowserAsync(webUrl) } catch { void Linking.openURL(webUrl).catch(() => {}) }
}

function SpotifyHandoff({ start, appUri, subtitle }: { start: string; appUri: string; subtitle: string }) {
  const router = useRouter()
  const fx = useFixT()
  const [done, setDone] = useState(false)
  useEffect(() => {
    let alive = true
    void openSpotify(appUri, start).finally(() => { if (alive) setDone(true) })
    return () => { alive = false }
  }, [appUri, start])
  return (
    <Screen edges={['top', 'bottom']}>
      <Header title="Spotify" subtitle={subtitle} onBack={() => router.back()} />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 16 }}>
        <Ionicons name="musical-notes" size={56} color={FEATURE.calls} />
        {!done && <ActivityIndicator color="#fff" />}
        <Txt weight="700" size="lg" style={{ textAlign: 'center' }}>{fx('fx.player.spotifyOpening')}</Txt>
        <Txt muted style={{ textAlign: 'center' }}>{fx('fx.player.spotifyWhy')}</Txt>
        {done && (
          <View style={{ alignSelf: 'stretch', gap: 10, marginTop: 8 }}>
            <Button title={fx('fx.player.openApp').replace('{site}', 'Spotify')} variant="gradient" onPress={() => { void Linking.openURL(appUri).catch(() => { void WebBrowser.openBrowserAsync(start).catch(() => {}) }) }} />
            <Button title={fx('fx.player.openBrowser')} variant="secondary" onPress={() => { void WebBrowser.openBrowserAsync(start).catch(() => {}) }} />
          </View>
        )}
      </View>
    </Screen>
  )
}

function YouTubePlayer({ start, subtitle }: { start: string; subtitle: string }) {
  const t = useTheme()
  const tr = useT()
  const fx = useFixT()
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [slow, setSlow] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const outside = youtubeOutsideUrl(start)
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), 15_000)
    return () => clearTimeout(id)
  }, [attempt])
  const openOutside = () => { void Linking.openURL(outside).catch(() => { void WebBrowser.openBrowserAsync(outside).catch(() => {}) }) }

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title="YouTube" subtitle={subtitle} onBack={() => router.back()}
        right={<Pressable onPress={openOutside} hitSlop={8} accessibilityRole="button" accessibilityLabel={fx('fx.player.openApp').replace('{site}', 'YouTube')}><Ionicons name="open-outline" size={22} color={t.colors.textMuted} /></Pressable>} />
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        {failed ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 14 }}>
            <Ionicons name="cloud-offline-outline" size={52} color="rgba(255,255,255,0.8)" />
            <Txt weight="700" size="lg" color="#fff" style={{ textAlign: 'center' }}>{fx('fx.player.failed').replace('{site}', 'YouTube')}</Txt>
            <Txt color="rgba(255,255,255,0.75)" style={{ textAlign: 'center' }}>{fx('fx.player.failedHint').replace('{site}', 'YouTube')}</Txt>
            <View style={{ alignSelf: 'stretch', gap: 10, marginTop: 6 }}>
              <Button title={fx('fx.player.retry')} variant="gradient" onPress={() => { setFailed(false); setLoading(true); setSlow(false); setAttempt((a) => a + 1) }} />
              <Button title={fx('fx.player.openApp').replace('{site}', 'YouTube')} variant="secondary" onPress={openOutside} />
            </View>
          </View>
        ) : (
          <WebView
            key={attempt}
            source={{ uri: start }}
            style={{ flex: 1, backgroundColor: '#000' }}
            allowsFullscreenVideo
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            javaScriptEnabled
            domStorageEnabled
            sharedCookiesEnabled
            thirdPartyCookiesEnabled
            setSupportMultipleWindows={false}
            onLoadEnd={() => setLoading(false)}
            onError={(e) => { if (playerLoadFailed(e.nativeEvent)) { setFailed(true); setLoading(false) } }}
            onShouldStartLoadWithRequest={(req) => {
              // Keep playback inside; "open in app" links are swallowed; other sites (an ad's page) open outside.
              if (ALLOWED.test(req.url) || req.url.startsWith('about:') || req.url.startsWith('blob:') || req.url.startsWith('data:')) return true
              if (/^(intent|vnd\.youtube|youtube|market):/i.test(req.url)) return false
              if (req.isTopFrame === false) return true
              void Linking.openURL(req.url).catch(() => {})
              return false
            }}
          />
        )}
        {loading && !failed && (
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24 }} pointerEvents="box-none">
            <ActivityIndicator color="#fff" />
            {slow && (
              <View style={{ alignItems: 'center', gap: 10 }}>
                <Txt color="rgba(255,255,255,0.8)" style={{ textAlign: 'center' }}>{fx('fx.player.slow')}</Txt>
                <Button title={fx('fx.player.openApp').replace('{site}', 'YouTube')} variant="secondary" onPress={openOutside} />
              </View>
            )}
          </View>
        )}
      </View>
      <Row style={{ padding: 10, justifyContent: 'center' }} gap={6}>
        <Ionicons name="logo-youtube" size={14} color="#EF4444" />
        <Txt size="xs" muted>{tr('player.youtubeNote')}</Txt>
      </Row>
    </Screen>
  )
}
