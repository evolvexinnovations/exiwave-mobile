import { useEffect, useMemo, useRef, useState } from 'react'
import { View, Pressable, Image, ActivityIndicator, Share, Alert, StatusBar } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { VideoView, useVideoPlayer } from 'expo-video'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Txt, Row } from '../ui/components'
import { channelsApi, type ChannelStatus } from '../modules/round5'
import { useT7 } from '../core/i18n/extra/tester1223'
import { useParT } from '../core/i18n/extra/parity'
import { useT } from '../core/i18n'
import { useTransferMedia } from '../features/chat/attachments'
import { channelLink } from '../features/spaces/spaceModel'
import { APP_CONFIG } from '../core/config'
import { errorMessage } from '../shared/errors'
import { ChannelBadge } from './channels'
import { statusWhen } from './channel-info'

const STILL_MS = 5000

/**
 * 23 Dec (tester rows 39–41 + owner mockup "Posted Status View"): a channel's statuses, full screen, one after the
 * other (bars on top). Followers' views are counted; the channel's admins see "N views" (tap = who viewed) and Share.
 */
export default function ChannelStatusViewer() {
  const t7 = useT7()
  const par = useParT()
  const tr = useT()
  const router = useRouter()
  const qc = useQueryClient()
  const { id, start } = useLocalSearchParams<{ id: string; start?: string }>()
  const ch = useQuery({ queryKey: ['channel', id], queryFn: () => channelsApi.get(id!), enabled: !!id })
  const q = useQuery({ queryKey: ['channel', id, 'status'], queryFn: () => channelsApi.statuses(id!), enabled: !!id })
  // Oldest → newest, like a story; start at the chosen one, else the first I haven't seen.
  const items = useMemo(() => [...(q.data ?? [])].reverse(), [q.data])
  const [index, setIndex] = useState<number | null>(null)
  if (index === null && items.length > 0) {
    const i = start ? items.findIndex((s) => s.id === start) : items.findIndex((s) => !s.viewed)
    setIndex(i >= 0 ? i : 0)
  }
  const cur: ChannelStatus | undefined = index !== null ? items[index] : undefined
  const isAdmin = !!ch.data?.myRole

  const close = () => { void qc.invalidateQueries({ queryKey: ['channels', 'statusFeed'] }); router.back() }
  const go = (d: 1 | -1) => setIndex((i) => {
    if (i === null) return i
    const n = i + d
    if (n >= items.length) { close(); return i }
    return Math.max(0, n)
  })

  // a follower opening it = one view
  const viewed = useRef(new Set<string>())
  useEffect(() => {
    if (!cur || isAdmin || viewed.current.has(cur.id)) return
    viewed.current.add(cur.id)
    void channelsApi.viewStatus(id!, cur.id).catch(() => {})
  }, [cur, isAdmin, id])

  // media
  const { uri, loading, needsTap, download } = useTransferMedia(cur && cur.kind !== 'text' ? cur.mediaTransferId ?? undefined : undefined, cur?.mimeType ?? undefined)
  const player = useVideoPlayer(cur?.kind === 'video' && uri ? { uri } : null, (p) => { p.loop = false; p.play() })
  useEffect(() => {
    const sub = player.addListener('playToEnd', () => go(1))
    return () => sub.remove()
  }, [player]) // eslint-disable-line react-hooks/exhaustive-deps

  // clock for photos / text
  const [progress, setProgress] = useState(0)
  const [paused, setPaused] = useState(false)
  useEffect(() => {
    setProgress(0)
    if (!cur || cur.kind === 'video' || paused) return
    if (cur.kind === 'image' && !uri) return
    const began = Date.now()
    const tick = setInterval(() => {
      const p = (Date.now() - began) / STILL_MS
      if (p >= 1) { clearInterval(tick); go(1) } else setProgress(p)
    }, 80)
    return () => clearInterval(tick)
  }, [cur?.id, uri, paused]) // eslint-disable-line react-hooks/exhaustive-deps

  if (q.isLoading || ch.isLoading) return <View style={{ flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color="#fff" /></View>
  if (!cur || !ch.data) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', gap: 16 }}>
        <Txt color="#fff">{q.error ? errorMessage(q.error) : t7('t7.st.gone')}</Txt>
        <Pressable onPress={close} accessibilityRole="button"><Txt weight="800" color="#C4B5FD">{tr('common.back')}</Txt></Pressable>
      </SafeAreaView>
    )
  }
  const c = ch.data
  const views = cur.viewCount ?? 0
  const share = () => void Share.share({ message: par('par.ch.shareText', { name: c.name, url: channelLink(APP_CONFIG.inviteUrl, c.id, c.followPolicy === 'INVITE' ? c.inviteCode : null) }) })

  return (
    <View style={{ flex: 1, backgroundColor: cur.kind === 'text' ? (cur.bg ?? '#7C3AED') : '#000' }}>
      <StatusBar barStyle="light-content" />
      {/* content */}
      <View style={{ ...absFill, alignItems: 'center', justifyContent: 'center' }}>
        {cur.kind === 'text' ? <Txt size="xxl" weight="800" color="#fff" style={{ textAlign: 'center', paddingHorizontal: 28 }}>{cur.text}</Txt>
          : !uri ? (needsTap
            ? <Pressable onPress={download} accessibilityRole="button" style={{ padding: 16, borderRadius: 30, backgroundColor: 'rgba(255,255,255,0.15)' }}><Row gap={8}><Ionicons name="download-outline" size={22} color="#fff" /><Txt color="#fff" weight="700">{t7('t7.st.tapToLoad')}</Txt></Row></Pressable>
            : loading ? <ActivityIndicator color="#fff" size="large" /> : <Txt color="#fff">{t7('t7.st.gone')}</Txt>)
          : cur.kind === 'video' ? <VideoView player={player} style={{ width: '100%', height: '100%' }} contentFit="contain" nativeControls={false} />
          : <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="contain" />}
      </View>
      {/* tap zones: left = back, right = next; hold = pause */}
      <View style={{ ...absFill, flexDirection: 'row' }}>
        <Pressable style={{ flex: 1 }} onPress={() => go(-1)} onLongPress={() => setPaused(true)} onPressOut={() => setPaused(false)} accessibilityLabel="previous" />
        <Pressable style={{ flex: 2 }} onPress={() => go(1)} onLongPress={() => setPaused(true)} onPressOut={() => setPaused(false)} accessibilityLabel="next" />
      </View>
      <SafeAreaView pointerEvents="box-none" style={{ ...absFill, justifyContent: 'space-between' }}>
        <View pointerEvents="box-none" style={{ paddingHorizontal: 10, paddingTop: 6, gap: 10 }}>
          <Row gap={4}>
            {items.map((s, i) => (
              <View key={s.id} style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)', overflow: 'hidden' }}>
                <View style={{ height: 3, width: `${i < index! ? 100 : i === index ? Math.round((cur.kind === 'video' ? 0 : progress) * 100) : 0}%`, backgroundColor: '#fff' }} />
              </View>
            ))}
          </Row>
          <Row gap={10}>
            <Pressable onPress={close} hitSlop={10} accessibilityRole="button" accessibilityLabel={tr('common.back')}><Ionicons name="chevron-back" size={26} color="#fff" /></Pressable>
            <ChannelBadge size={36} name={c.name} id={c.id} avatarUpdatedAt={c.avatarUpdatedAt} />
            <View style={{ flex: 1 }}>
              <Row gap={4}><Txt weight="800" color="#fff" numberOfLines={1} style={{ flexShrink: 1 }}>{c.name}</Txt>{c.verified && <Ionicons name="checkmark-circle" size={16} color="#3B82F6" />}</Row>
              <Txt size="xs" color="rgba(255,255,255,0.8)">{statusWhen(cur.createdAt)}</Txt>
            </View>
            {isAdmin && (
              <Pressable onPress={() => {
                setPaused(true)
                Alert.alert(t7('t7.st.list'), undefined, [
                  { text: t7('t7.st.viewers', { n: views }), onPress: () => router.push({ pathname: '/channel-status-viewers', params: { id: id!, statusId: cur.id } } as never) },
                  { text: t7('t7.st.delete'), style: 'destructive', onPress: () => void channelsApi.deleteStatus(id!, cur.id).then(() => { void q.refetch(); go(1) }).catch((e) => Alert.alert(t7('t7.st.delete'), errorMessage(e))) },
                  { text: tr('common.cancel'), style: 'cancel', onPress: () => setPaused(false) }
                ])
              }} hitSlop={10} accessibilityRole="button" accessibilityLabel="⋮"><Ionicons name="ellipsis-vertical" size={22} color="#fff" /></Pressable>
            )}
          </Row>
        </View>
        <View pointerEvents="box-none" style={{ paddingHorizontal: 16, paddingBottom: 16, gap: 10 }}>
          {cur.kind !== 'text' && !!cur.text && <Txt color="#fff" style={{ textAlign: 'center', textShadowColor: '#000', textShadowRadius: 6 }}>{cur.text}</Txt>}
          {isAdmin && (
            <Row>
              <Pressable onPress={() => router.push({ pathname: '/channel-status-viewers', params: { id: id!, statusId: cur.id } } as never)} accessibilityRole="button" style={{ flex: 1 }}>
                <Row gap={6}><Ionicons name="eye-outline" size={20} color="#fff" /><Txt weight="800" color="#fff">{views === 1 ? t7('t7.st.view1') : t7('t7.st.views', { n: views.toLocaleString('en-IN') })}</Txt></Row>
              </Pressable>
              <Pressable onPress={share} hitSlop={10} accessibilityRole="button" accessibilityLabel={t7('t7.cs.share')}><Ionicons name="share-social-outline" size={22} color="#fff" /></Pressable>
            </Row>
          )}
        </View>
      </SafeAreaView>
    </View>
  )
}

const absFill = { position: 'absolute' as const, left: 0, right: 0, top: 0, bottom: 0 }
