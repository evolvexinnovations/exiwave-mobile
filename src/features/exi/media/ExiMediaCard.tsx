import { useEffect, useMemo, useState } from 'react'
import { View, Pressable, Linking, useWindowDimensions } from 'react-native'
import { WebView } from 'react-native-webview'
import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { Txt } from '../../../ui/components'
import { useTheme, FEATURE } from '../../../ui/theme'
import { useR23MT } from '../../../core/i18n/extra/r1123Misc'
import { tint } from '../ui/tint'
import { ExiMediaPlayer, SmallBtn, openOutside } from './ExiMediaPlayer'
import { useActivePlayer, setActivePlayer, closePlayerIfActive, takeAutoplay } from './activePlayer'
import { queueFromHandoff, queueParam, youtubeSearchUrl, type MediaQueue } from './mediaModel'

const YT_RED = '#EF4444'
const BROWSE_OK = /^https:\/\/([a-z0-9-]+\.)*(youtube\.com|youtu\.be|youtube-nocookie\.com|ytimg\.com|googlevideo\.com|google\.com|gstatic\.com|googleusercontent\.com)(\/|$)/i

/**
 * The "play …" card in an Exi chat bubble (tester rows 60/61, 23 Nov). Tap → the song plays right here
 * in the chat (embedded player + controls + related songs); only one card plays at a time. A fresh
 * result the person just asked for starts by itself. Long-press still hands off to the YouTube / Spotify app.
 */
export function ExiMediaCard({ result }: { result: { action?: string | null; data?: Record<string, unknown> | null } }) {
  const queue = useMemo(() => queueFromHandoff(result.action, result.data ?? null), [result.action, result.data])
  if (!queue) return null
  return <MediaCardBody queue={queue} result={result} />
}

let seq = 0

function MediaCardBody({ queue, result }: { queue: MediaQueue; result: object }) {
  const t = useTheme()
  const m = useR23MT()
  const router = useRouter()
  const [key] = useState(() => `exi-media-${++seq}`)
  const active = useActivePlayer() === key
  const yt = queue.kind === 'youtube'
  const color = yt ? YT_RED : FEATURE.calls
  const first = queue.items[0]
  // The Exi bubble shrink-wraps its content, so the card claims the bubble's full width (screen − list
  // padding − Exi's avatar − the bubble's right gap and padding); otherwise the video would be tiny.
  const { width: winW } = useWindowDimensions()
  const cardW = Math.max(200, Math.min(560, Math.floor((winW - 32) * 0.92 - 36 - 34)))

  // Read once: a fresh "play …" result starts by itself.
  const [auto] = useState(() => takeAutoplay(result))
  useEffect(() => {
    if (auto) setActivePlayer(key)
    return () => closePlayerIfActive(key)
  }, [key, auto])

  function fullScreen() {
    setActivePlayer(null)
    router.push({ pathname: '/player', params: { kind: queue.kind, query: queue.query, url: queue.url, videoId: yt ? (first?.id ?? '') : '', title: first?.title ?? '', list: queueParam(queue) } })
  }

  return (
    <View style={{ width: cardW, borderRadius: 14, borderWidth: 0.5, borderColor: active ? color : t.colors.border, backgroundColor: t.colors.surfaceAlt, padding: 12, gap: 10 }}>
      <Pressable onPress={() => setActivePlayer(active ? null : key)} onLongPress={() => openOutside(queue.kind, first?.id ?? null, queue)}
        accessibilityRole="button" accessibilityLabel={`${first?.title || queue.query}. ${active ? m('r23m.media.close') : m('r23m.media.tapToPlay')}`}
        style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12 }, pressed && { opacity: 0.75 }]}>
        <View style={{ width: 36, height: 36, borderRadius: 11, backgroundColor: tint(color, t.dark), alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={yt ? 'logo-youtube' : 'musical-notes'} size={18} color={color} />
        </View>
        <View style={{ flexShrink: 1, flexGrow: 1, minWidth: 0 }}>
          <Txt weight="700" numberOfLines={1}>{first?.title || queue.query}</Txt>
          <Txt size="xs" muted numberOfLines={1}>{yt ? 'YouTube' : 'Spotify'}{first?.sub ? ` · ${first.sub}` : ''}{active ? '' : ` · ${m('r23m.media.tapToPlay')}`}</Txt>
        </View>
        <Ionicons name={active ? 'close-circle' : 'play-circle'} size={28} color={active ? t.colors.textMuted : color} />
      </Pressable>

      {active && (queue.items.length > 0 ? (
        <>
          <ExiMediaPlayer queue={queue} />
          <SmallBtn icon="expand" label={m('r23m.media.fullScreen')} color={t.colors.textMuted} onPress={fullScreen} />
        </>
      ) : yt ? (
        <YouTubeBrowse query={queue.query} onFullScreen={fullScreen} onOutside={() => openOutside('youtube', null, queue)} />
      ) : (
        <View style={{ gap: 6 }}>
          <Txt size="sm" muted>{m('r23m.media.spotifyNoTrack')}</Txt>
          <SmallBtn icon="musical-notes" label={m('r23m.media.openSpotify')} color={FEATURE.calls} onPress={() => openOutside('spotify', null, queue)} />
        </View>
      ))}
    </View>
  )
}

/**
 * No video id (the server has no YouTube key): YouTube's mobile results page inside the card. Tapping a
 * result plays it right here; nothing leaves the chat unless the person asks.
 */
function YouTubeBrowse({ query, onFullScreen, onOutside }: { query: string; onFullScreen: () => void; onOutside: () => void }) {
  const t = useTheme()
  const m = useR23MT()
  return (
    <View style={{ gap: 8 }}>
      <Txt size="xs" muted>{m('r23m.media.browseHere')}</Txt>
      <View style={{ height: 420, borderRadius: 12, overflow: 'hidden', backgroundColor: '#000' }}>
        <WebView
          source={{ uri: youtubeSearchUrl(query) }}
          style={{ flex: 1, backgroundColor: '#000' }}
          nestedScrollEnabled
          javaScriptEnabled
          domStorageEnabled
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          allowsFullscreenVideo
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          setSupportMultipleWindows={false}
          onShouldStartLoadWithRequest={(req) => {
            if (BROWSE_OK.test(req.url) || req.url.startsWith('about:') || req.url.startsWith('blob:') || req.url.startsWith('data:')) return true
            if (/^(intent|vnd\.youtube|youtube|market):/i.test(req.url)) return false
            if (req.isTopFrame === false) return true
            void Linking.openURL(req.url).catch(() => {})
            return false
          }}
        />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
        <SmallBtn icon="expand" label={m('r23m.media.fullScreen')} color={t.colors.textMuted} onPress={onFullScreen} />
        <SmallBtn icon="logo-youtube" label={m('r23m.media.openYouTube')} color={YT_RED} onPress={onOutside} />
      </View>
    </View>
  )
}
