import { useEffect, useMemo, useState } from 'react'
import { View, Pressable, TextInput, FlatList, ActivityIndicator, Image, ScrollView } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { useQuery } from '@tanstack/react-query'
import { useAudioPlayer, useAudioPlayerStatus, setAudioModeAsync } from 'expo-audio'
import { Txt } from '../../ui/components'
import { musicApi, type MusicTrack } from '../../modules/music'
import { useStatusVoice1215T } from '../../core/i18n/extra/statusVoice1215'
import { clock } from './voicePreviewModel'

/** Covers without artwork get a colour from the title (stable). */
const COVER_COLORS: [string, string][] = [['#8B5CF6', '#EC4899'], ['#3B82F6', '#06B6D4'], ['#F59E0B', '#EF4444'], ['#10B981', '#3B82F6'], ['#6366F1', '#A855F7']]
export function coverColors(title: string): [string, string] {
  let h = 0
  for (const ch of title) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return COVER_COLORS[h % COVER_COLORS.length]!
}

/**
 * 15 Dec (tester TC8): "Choose a song" opens this — royalty-free songs with cover, name, artist and length, a search
 * box, category chips and a play-preview on each row. Tapping a row picks it (the sheet then lets you choose which
 * 30 seconds to share, as before). A small link still allows a song from the phone.
 */
export function SongLibrary({ onPick, onFromPhone, busyId }: { onPick: (t: MusicTrack) => void; onFromPhone: () => void; busyId: string | null }) {
  const v = useStatusVoice1215T()
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  useEffect(() => { const id = setTimeout(() => setDebounced(q.trim()), 300); return () => clearTimeout(id) }, [q])
  const lib = useQuery({ queryKey: ['music', category ?? '', debounced], queryFn: () => musicApi.library({ category, q: debounced }), staleTime: 5 * 60_000 })
  // Category chips come from the unfiltered list so they don't disappear while searching.
  const all = useQuery({ queryKey: ['music', '', ''], queryFn: () => musicApi.library({}), staleTime: 5 * 60_000 })
  const categories = all.data?.categories ?? lib.data?.categories ?? []

  const [previewing, setPreviewing] = useState<MusicTrack | null>(null)
  const player = useAudioPlayer(previewing?.audioUrl ?? null)
  const st = useAudioPlayerStatus(player)
  useEffect(() => {
    if (!previewing) return
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {}).finally(() => { try { player.play() } catch { /* loading */ } })
  }, [previewing, player])
  useEffect(() => () => { try { player.pause() } catch { /* released */ } }, [player])
  const togglePreview = (t: MusicTrack) => {
    if (previewing?.id === t.id) { try { player.pause() } catch { /* none */ } setPreviewing(null); return }
    setPreviewing(t)
  }
  const pick = (t: MusicTrack) => { try { player.pause() } catch { /* none */ } setPreviewing(null); onPick(t) }

  const tracks = useMemo(() => lib.data?.tracks ?? [], [lib.data])
  const chip = (key: string | null, label: string) => {
    const on = category === key
    return (
      <Pressable key={key ?? '__all'} onPress={() => setCategory(key)} accessibilityRole="button" accessibilityState={{ selected: on }}
        style={{ paddingHorizontal: 14, height: 34, borderRadius: 17, justifyContent: 'center', backgroundColor: on ? '#8B5CF6' : 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: on ? '#8B5CF6' : 'rgba(255,255,255,0.16)' }}>
        <Txt size="sm" weight="700" color="#fff">{label}</Txt>
      </Pressable>
    )
  }

  return (
    <View style={{ flex: 1, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.1)' }}>
        <Ionicons name="search" size={18} color="rgba(255,255,255,0.6)" />
        <TextInput value={q} onChangeText={setQ} placeholder={v('sl15.search')} placeholderTextColor="rgba(255,255,255,0.5)" autoCorrect={false}
          style={{ flex: 1, color: '#fff', fontSize: 15 }} accessibilityLabel={v('sl15.search')} returnKeyType="search" />
        {q.length > 0 && <Pressable onPress={() => setQ('')} hitSlop={8} accessibilityRole="button"><Ionicons name="close-circle" size={18} color="rgba(255,255,255,0.6)" /></Pressable>}
      </View>
      {categories.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled">
          {chip(null, v('sl15.all'))}
          {categories.map((c) => chip(c.name, c.name))}
        </ScrollView>
      )}
      <View style={{ flex: 1 }}>
        {lib.isLoading ? (
          <View style={{ paddingTop: 30 }}><ActivityIndicator color="#fff" /></View>
        ) : lib.isError ? (
          <View style={{ alignItems: 'center', gap: 10, paddingTop: 24 }}>
            <Txt color="rgba(255,255,255,0.8)" style={{ textAlign: 'center' }}>{v('sl15.failed')}</Txt>
            <Pressable onPress={() => void lib.refetch()} accessibilityRole="button" style={{ paddingHorizontal: 16, height: 36, borderRadius: 18, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' }}>
              <Txt weight="700" color="#fff">{v('sl15.retry')}</Txt>
            </Pressable>
          </View>
        ) : (
          <FlatList
            data={tracks}
            keyExtractor={(t) => t.id}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={<Txt color="rgba(255,255,255,0.7)" style={{ textAlign: 'center', paddingTop: 24 }}>{debounced ? v('sl15.noMatch', { q: debounced }) : v('sl15.empty')}</Txt>}
            ItemSeparatorComponent={() => <View style={{ height: 1, marginLeft: 64, backgroundColor: 'rgba(255,255,255,0.08)' }} />}
            renderItem={({ item }) => {
              const playing = previewing?.id === item.id
              const loading = playing && !st.playing && !st.isLoaded
              return (
                <Pressable onPress={() => pick(item)} disabled={!!busyId} accessibilityRole="button" accessibilityLabel={`${item.title}, ${item.artist}, ${clock(item.durationMs / 1000)}`}
                  style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9 }, pressed && { opacity: 0.75 }]}>
                  {item.coverUrl
                    ? <Image source={{ uri: item.coverUrl }} style={{ width: 52, height: 52, borderRadius: 10 }} />
                    : <LinearGradient colors={coverColors(item.title)} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 52, height: 52, borderRadius: 10, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="musical-notes" size={22} color="#fff" /></LinearGradient>}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Txt weight="800" color="#fff" numberOfLines={1}>{item.title}</Txt>
                    <Txt size="sm" color="rgba(255,255,255,0.7)" numberOfLines={1}>{item.artist} · {clock(item.durationMs / 1000)}</Txt>
                    {!!item.attribution && <Txt size="xs" color="rgba(255,255,255,0.45)" numberOfLines={1}>{item.attribution}</Txt>}
                  </View>
                  {busyId === item.id
                    ? <View style={{ width: 40, alignItems: 'center' }}><ActivityIndicator color="#fff" /></View>
                    : (
                      <Pressable onPress={() => togglePreview(item)} hitSlop={8} accessibilityRole="button" accessibilityLabel={playing ? v('sl15.stop') : v('sl15.preview', { name: item.title })}
                        style={({ pressed }) => [{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: playing ? '#8B5CF6' : 'rgba(255,255,255,0.12)' }, pressed && { opacity: 0.7 }]}>
                        {loading ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name={playing ? 'stop' : 'play'} size={18} color="#fff" style={playing ? undefined : { marginLeft: 2 }} />}
                      </Pressable>
                    )}
                </Pressable>
              )
            }}
          />
        )}
      </View>
      <Txt size="xs" color="rgba(255,255,255,0.5)" style={{ textAlign: 'center' }}>{v('sl15.free')}</Txt>
      <Pressable onPress={() => { try { player.pause() } catch { /* none */ } setPreviewing(null); onFromPhone() }} accessibilityRole="button" style={{ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 }}>
        <Ionicons name="phone-portrait-outline" size={15} color="rgba(255,255,255,0.75)" />
        <Txt size="sm" weight="700" color="rgba(255,255,255,0.75)" style={{ textDecorationLine: 'underline' }}>{v('sl15.fromPhone')}</Txt>
      </Pressable>
    </View>
  )
}
