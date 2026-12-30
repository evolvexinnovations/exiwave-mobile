import { useCallback, useEffect, useRef, useState } from 'react'
import { View, FlatList, Pressable, Image, ActivityIndicator, Linking, useWindowDimensions, Platform, ScrollView, AppState, Modal } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
// SDK 57: the asset/permission helpers used here live in the legacy entry (the main one throws at runtime).
import * as MediaLibrary from 'expo-media-library/legacy'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../ui/components'
import { useRStatusT } from '../../core/i18n/extra/r1116Status'
import { useREditorT } from '../../core/i18n/extra/r1123Editor'
import { mergeGalleryPages, type GalleryAsset } from './r1116Model'
import { galleryDuration, recentsTile } from './statusAddModel'
import { useSxT } from '../../core/i18n/extra/status1130'
import { galleryPermission } from '../media/galleryPermission'
import { withTimeout, galleryAccess, startLoad, finishLoad, type GalleryAccess, type PageState } from './statusMediaRules'
import { useR5T } from '../../core/i18n/extra/r1205'
import { sortAlbums, type AlbumRow } from './albumModel'
import { galleryQuery, screenshotsAlbum, toggleSelected, galleryCacheKey, MAX_STATUS_PICK, type GalleryFilter } from './galleryFilterModel'

// 5 Dec (owner: "the gallery should open immediately, without a loading screen"): what was shown last time is shown
// again at once (and refreshed behind it); the last known access is reused so no spinner appears while it is checked.
const firstPages = new Map<string, GalleryAsset[]>()
let lastAccess: GalleryAccess | null = null

const PAGE = 60
const COLUMNS = 3
const GAP = 4
const PAD = 4
const RADIUS = 10

/** A status tool on top of the picker. `colors`: its icon's gradient; `dimmed`: shown but not usable here yet. */
export type PickerTool = { key: string; icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; colors?: readonly [string, string]; dimmed?: boolean }
type Tile = { kind: 'camera' } | { kind: 'asset'; a: GalleryAsset }

type Perm = { granted: boolean; canAskAgain: boolean; accessPrivileges?: string }
/**
 * Asks for photos + videos only (never music & audio — TC-384, seen on a phone 1 Dec); limited access on 14+ counts.
 * Never hangs.
 */
async function readPermission(ask: boolean, mode: 'image' | 'video'): Promise<Perm> {
  return withTimeout(galleryPermission(mode === 'video' ? ['video'] : ['photo', 'video'], ask), ask ? 120_000 : 8000)
}

/**
 * The Add Status screen's body (TC-299; camera icon, rows 18 + 70): status creation tools on top (Text, Music,
 * Layout, Voice, AI Images), then "Recents" — a three-column grid of the newest photos and videos with a Camera tile
 * first and the length on every video. Thumbnails are decoded at tile size (never full resolution) and pages of 60
 * are loaded as you scroll, so the whole gallery is never held in memory. Photo mode lists photos and videos; Video
 * mode only videos. Every gallery call has a time limit and an error state, so it never shows an endless spinner;
 * "All photos" (Android's photo picker, no permission needed) always works as a fallback — also when access was
 * refused. Coming back to the app re-checks access, so a permission granted or revoked in Settings is followed.
 */
export function StatusMediaPicker({ mode, tools, onPick, onPickMany, onCamera, onBrowse }: {
  mode: 'image' | 'video'
  tools: PickerTool[]
  onPick: (a: GalleryAsset) => void
  /** Several ticked, then Next (one → onPick: the editor). */
  onPickMany?: (a: GalleryAsset[]) => void
  onCamera: () => void
  onBrowse: () => void
}) {
  const rs = useRStatusT()
  const tr = useREditorT()
  const { width } = useWindowDimensions()
  const sx = useSxT()
  const size = recentsTile(width, COLUMNS, GAP, PAD)
  const [access, setAccessState] = useState<GalleryAccess>(lastAccess ?? 'unknown')
  const setAccess = (a: GalleryAccess) => { lastAccess = a; setAccessState(a) }
  const [filter, setFilter] = useState<GalleryFilter>('all')
  const [shotsAlbum, setShotsAlbum] = useState<string | null | undefined>(undefined)
  const [selected, setSelected] = useState<GalleryAsset[]>([])
  const [items, setItems] = useState<GalleryAsset[]>(() => firstPages.get(galleryCacheKey(mode, 'all', null)) ?? [])
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const page = useRef<PageState>({ token: 0, more: true, loading: false })
  // 5 Dec (owner): "All photos" stays inside ExiWave — the phone's albums, chosen here (not Google Photos).
  const r5 = useR5T()
  const [album, setAlbum] = useState<AlbumRow | null>(null)
  const [albums, setAlbums] = useState<AlbumRow[] | null>(null)
  const [albumsOpen, setAlbumsOpen] = useState(false)
  async function openAlbums() {
    setAlbumsOpen(true)
    if (albums) return
    try {
      const list = await withTimeout(MediaLibrary.getAlbumsAsync({ includeSmartAlbums: true }), 15_000)
      if (alive.current) setAlbums(sortAlbums(list.map((a) => ({ id: a.id, title: a.title, count: a.assetCount ?? 0 }))))
    } catch { if (alive.current) setAlbums([]) }
  }
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  // Read through a ref: switching Photo ↔ Video must not ask again (the "ask once" effect below stays stable).
  const modeRef = useRef(mode)
  useEffect(() => { modeRef.current = mode }, [mode])
  const refreshPermission = useCallback(async (ask: boolean) => {
    try {
      const p = await readPermission(ask, modeRef.current)
      if (alive.current) setAccess(galleryAccess(p))
    } catch { if (alive.current) setAccess('error') }
  }, [])

  // Check once; ask once if never asked (the system dialog explains why).
  useEffect(() => {
    void (async () => {
      try {
        const p = await readPermission(false, modeRef.current)
        const a = galleryAccess(p)
        if (a === 'denied') await refreshPermission(true)
        else if (alive.current) setAccess(a)
      } catch { if (alive.current) setAccess('error') }
    })()
  }, [refreshPermission])

  const load = useCallback(async (reset: boolean) => {
    const next = startLoad(page.current, reset)
    if (!next) return
    page.current = next
    const token = next.token
    setLoading(true)
    if (reset) setFailed(false)
    try {
      let shots = shotsAlbum ?? null
      if (filter === 'screenshots' && shotsAlbum === undefined) {
        try { shots = screenshotsAlbum(await withTimeout(MediaLibrary.getAlbumsAsync({ includeSmartAlbums: true }), 15_000)) } catch { shots = null }
        if (alive.current) setShotsAlbum(shots)
      }
      const q = galleryQuery(mode, filter, Date.now(), shots, album?.id ?? null)
      if (!q) {
        const done = finishLoad(page.current, token, { assets: [], hasNextPage: false, endCursor: '', totalCount: 0 } as unknown as Parameters<typeof finishLoad>[2])
        if (done) page.current = done
        if (alive.current) { setItems([]); setLoading(false) }
        return
      }
      const r = await withTimeout(MediaLibrary.getAssetsAsync({
        first: PAGE,
        after: next.after,
        ...(q.album ? { album: q.album } : {}),
        ...(q.createdAfter ? { createdAfter: q.createdAfter } : {}),
        // Photo shows photos, Video shows videos (5 Dec: never both).
        mediaType: [q.mediaType === 'video' ? MediaLibrary.MediaType.video : MediaLibrary.MediaType.photo],
        sortBy: [[MediaLibrary.SortBy.creationTime, false]]
      }), 15_000)
      const done = finishLoad(page.current, token, r)
      if (!done || !alive.current) return
      page.current = done
      const got: GalleryAsset[] = r.assets.map((a) => ({ id: a.id, uri: a.uri, mediaType: a.mediaType, width: a.width, height: a.height, duration: a.duration, filename: a.filename, creationTime: a.creationTime }))
      if (reset) firstPages.set(galleryCacheKey(mode, filter, album?.id ?? null), got)
      setItems((prev) => (reset ? got : mergeGalleryPages(prev, got)))
      setLoading(false)
    } catch {
      const done = finishLoad(page.current, token, null)
      if (!done || !alive.current) return
      page.current = done
      if (reset) { setItems([]); setFailed(true) }
      setLoading(false)
    }
  }, [mode, album, filter, shotsAlbum])

  // Switching Photo ↔ Video, a chip or an album: show what was there last time at once, clear the ticks.
  const viewKey = galleryCacheKey(mode, filter, album?.id ?? null)
  const [shownKey, setShownKey] = useState(viewKey)
  if (shownKey !== viewKey) { setShownKey(viewKey); setItems(firstPages.get(viewKey) ?? []); setSelected([]) }
  const granted = access === 'all' || access === 'limited'
  // (Started after the effect, not inside it: the first page loads as soon as access is known.)
  useEffect(() => { if (granted) void Promise.resolve().then(() => load(true)) }, [granted, load])
  // Access changed in Settings while away (granted, limited to some photos, or revoked): follow it on return.
  const accessRef = useRef(access)
  useEffect(() => { accessRef.current = access }, [access])
  useEffect(() => {
    const onResume = async () => {
      try {
        const next = galleryAccess(await readPermission(false, modeRef.current))
        if (!alive.current) return
        // Same access as before: reload (photos may have been added, deleted, or the limited selection changed).
        if (next === accessRef.current) { if (next === 'all' || next === 'limited') void load(true) } else setAccess(next)
      } catch { /* keep what is shown */ }
    }
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void onResume() })
    return () => sub.remove()
  }, [load])

  const data: Tile[] = [{ kind: 'camera' }, ...items.map((a) => ({ kind: 'asset' as const, a }))]

  const toolsRow = (
    // flexGrow 0 + alignItems flex-start: a horizontal ScrollView grows by default — next to the "allow access"
    // message it took half the screen and the 5 tool buttons were ~1000 px tall touch areas (phone, 1 Dec).
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0 }}
      contentContainerStyle={{ paddingHorizontal: 8, paddingTop: 10, paddingBottom: 16, gap: 4, minWidth: '100%', justifyContent: 'space-around', alignItems: 'flex-start' }}>
      {tools.map((x) => (
        <Pressable key={x.key} onPress={x.onPress} accessibilityRole="button" accessibilityLabel={x.label} accessibilityHint={x.dimmed ? sx('sx.ai.title') : undefined} hitSlop={4}
          style={({ pressed }) => [{ alignItems: 'center', gap: 7, width: 70, opacity: x.dimmed ? 0.55 : 1 }, pressed && { transform: [{ scale: 0.94 }] }]}>
          <LinearGradient colors={x.colors ?? ['#6D4AFF', '#3B82F6']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
            style={{ width: 56, height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={x.icon} size={25} color="#fff" />
          </LinearGradient>
          <Txt size="xs" weight="700" color="#fff" numberOfLines={1}>{x.label}</Txt>
        </Pressable>
      ))}
    </ScrollView>
  )

  if (!granted) {
    return (
      <View style={{ flex: 1 }}>
        {toolsRow}
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 28 }}>
          {access === 'unknown' ? <ActivityIndicator color="#fff" /> : (
            <>
              <Ionicons name="images-outline" size={56} color="rgba(255,255,255,0.75)" />
              <Txt color="#fff" weight="700" style={{ textAlign: 'center' }}>{access === 'error' ? tr('red.gallery.failed') : rs('rstatus.gallery.allow')}</Txt>
              {access !== 'error' && (
                <Pressable onPress={() => { if (access === 'blocked') void Linking.openSettings(); else void refreshPermission(true) }} accessibilityRole="button"
                  style={{ paddingHorizontal: 20, paddingVertical: 12, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.18)' }}>
                  <Txt color="#fff" weight="700">{access === 'blocked' ? rs('rstatus.gallery.openSettings') : rs('rstatus.gallery.allowBtn')}</Txt>
                </Pressable>
              )}
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <CameraTile size={Math.min(size, 120)} label={rs('rstatus.gallery.camera')} onPress={onCamera} />
                <BrowseTile size={Math.min(size, 120)} label={rs('rstatus.gallery.browse')} onPress={onBrowse} />
              </View>
            </>
          )}
        </View>
      </View>
    )
  }

  const albumSheet = (
    <Modal visible={albumsOpen} transparent animationType="slide" onRequestClose={() => setAlbumsOpen(false)}>
      <Pressable onPress={() => setAlbumsOpen(false)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ maxHeight: '75%', backgroundColor: '#15122B', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingVertical: 10 }}>
          <Txt weight="800" size="lg" color="#fff" style={{ paddingHorizontal: 18, paddingVertical: 8 }}>{r5('r5.gal.albums')}</Txt>
          {albums === null ? <ActivityIndicator color="#fff" style={{ margin: 24 }} /> : (
            <FlatList
              data={[{ id: '', title: mode === 'video' ? rs('rstatus.gallery.videos') : sx('sx.add.recents'), count: -1 }, ...albums]}
              keyExtractor={(a) => a.id || 'recents'}
              renderItem={({ item: a }) => {
                const on = (album?.id ?? '') === a.id
                return (
                  <Pressable onPress={() => { setAlbumsOpen(false); setAlbum(a.id ? a : null) }} accessibilityRole="button" accessibilityState={{ selected: on }}
                    style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 13 }, (pressed || on) && { backgroundColor: 'rgba(255,255,255,0.08)' }]}>
                    <Ionicons name={a.id ? 'folder-outline' : 'time-outline'} size={20} color="#fff" />
                    <Txt color="#fff" weight={on ? '800' : '600'} style={{ flex: 1 }} numberOfLines={1}>{a.title}</Txt>
                    {a.count >= 0 && <Txt size="sm" color="rgba(255,255,255,0.6)">{a.count}</Txt>}
                  </Pressable>
                )
              }}
              ListEmptyComponent={<Txt color="rgba(255,255,255,0.7)" style={{ padding: 18 }}>{r5('r5.gal.none')}</Txt>}
            />
          )}
        </Pressable>
      </Pressable>
    </Modal>
  )

  function next() {
    if (selected.length === 0) return
    if (selected.length === 1 || !onPickMany) onPick(selected[0])
    else onPickMany(selected)
    setSelected([])
  }

  return (
    <View style={{ flex: 1 }}>
    {albumSheet}
    <FlatList
      data={data}
      key={`grid-${COLUMNS}`}
      numColumns={COLUMNS}
      keyExtractor={(x) => (x.kind === 'camera' ? 'camera' : x.a.id)}
      columnWrapperStyle={{ gap: GAP }}
      contentContainerStyle={{ paddingHorizontal: PAD, gap: GAP, paddingBottom: 12 }}
      ListHeaderComponent={
        <View collapsable={false}>
          {toolsRow}
          {/* All · Recent · Screenshots · Albums (5 Dec mockup) */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 10, gap: 8 }}>
            {([['all', r5('r5.gal.all')], ['recent', r5('r5.gal.recent')], ['screenshots', r5('r5.gal.screenshots')]] as const).map(([k, label]) => {
              const on = !album && filter === k
              return (
                <Pressable key={k} onPress={() => { setAlbum(null); setFilter(k) }} accessibilityRole="tab" accessibilityState={{ selected: on }}
                  style={{ paddingHorizontal: 16, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? '#B9A4FF' : 'rgba(255,255,255,0.10)' }}>
                  <Txt size="sm" weight="700" color={on ? '#1A1038' : '#fff'}>{label}</Txt>
                </Pressable>
              )
            })}
            <Pressable onPress={() => { void openAlbums() }} accessibilityRole="tab" accessibilityState={{ selected: !!album }}
              style={{ paddingHorizontal: 16, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 4, backgroundColor: album ? '#B9A4FF' : 'rgba(255,255,255,0.10)' }}>
              <Txt size="sm" weight="700" color={album ? '#1A1038' : '#fff'} numberOfLines={1}>{album ? album.title : r5('r5.gal.albums')}</Txt>
              <Ionicons name="caret-down" size={12} color={album ? '#1A1038' : '#fff'} />
            </Pressable>
          </ScrollView>
          {access === 'limited' && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 8, marginBottom: 8, padding: 10, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.08)' }}>
              <Txt size="xs" color="rgba(255,255,255,0.85)" style={{ flex: 1 }}>{tr('red.gallery.limited')}</Txt>
              <Pressable onPress={() => { void MediaLibrary.presentPermissionsPickerAsync().catch(() => {}).then(() => load(true)) }} accessibilityRole="button" hitSlop={8}>
                <Txt size="sm" weight="800" color="#fff">{tr('red.gallery.manage')}</Txt>
              </Pressable>
            </View>
          )}
        </View>
      }
      renderItem={({ item }) => item.kind === 'camera'
        ? <CameraTile size={size} label={rs('rstatus.gallery.camera')} onPress={onCamera} />
        : <AssetTile a={item.a} size={size} videoLabel={sx('sx.video')} picked={selected.findIndex((x) => x.id === item.a.id)}
            onPress={() => setSelected((sel) => toggleSelected(sel, item.a, MAX_STATUS_PICK))} />}
      onEndReached={() => { void load(false) }}
      onEndReachedThreshold={0.6}
      ListFooterComponent={loading ? <ActivityIndicator color="#fff" style={{ marginVertical: 16 }} />
        : failed ? (
          <View style={{ alignItems: 'center', gap: 10, marginTop: 20, paddingHorizontal: 24 }}>
            <Txt color="rgba(255,255,255,0.75)" style={{ textAlign: 'center' }}>{tr('red.gallery.failed')}</Txt>
            <Pressable onPress={() => { void load(true) }} accessibilityRole="button" style={{ paddingHorizontal: 16, paddingVertical: 8, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.16)' }}><Txt weight="700" color="#fff">{tr('red.retry')}</Txt></Pressable>
          </View>
        ) : items.length === 0 ? <Txt color="rgba(255,255,255,0.7)" style={{ textAlign: 'center', marginTop: 24 }}>{rs('rstatus.gallery.empty')}</Txt> : null}
      removeClippedSubviews={false} // 11 Dec: Fabric addViewAt crash on Android, see scripts/patch-native-deps.cjs
      initialNumToRender={18}
      windowSize={7}
    />
    {/* "N selected · Next" (5 Dec mockup) */}
    <View style={{ flexDirection: 'row', alignItems: 'center', marginHorizontal: 10, marginTop: 4, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.08)' }}>
      <Txt weight="700" color="#fff" style={{ flex: 1 }}>{r5('r5.gal.selected', { n: selected.length })}</Txt>
      <Pressable onPress={next} disabled={selected.length === 0} accessibilityRole="button" accessibilityState={{ disabled: selected.length === 0 }}
        style={({ pressed }) => [{ paddingHorizontal: 22, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#B9A4FF', opacity: selected.length === 0 ? 0.5 : 1 }, pressed && { opacity: 0.7 }]}>
        <Txt weight="800" color="#1A1038">{r5('r5.gal.next')}</Txt>
      </Pressable>
    </View>
    </View>
  )
}

function CameraTile({ size, label, onPress }: { size: number; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [{ width: size, height: size, borderRadius: RADIUS, overflow: 'hidden' }, pressed && { opacity: 0.75 }]}>
      <LinearGradient colors={['#6D4AFF', '#3B82F6']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        <Ionicons name="camera" size={34} color="#fff" />
        <Txt size="sm" weight="800" color="#fff">{label}</Txt>
      </LinearGradient>
    </Pressable>
  )
}

function BrowseTile({ size, label, onPress }: { size: number; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [{ width: size, height: size, borderRadius: RADIUS, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center', gap: 6 }, pressed && { opacity: 0.7 }]}>
      <Ionicons name="images" size={30} color="#fff" />
      <Txt size="sm" weight="700" color="#fff" numberOfLines={1}>{label}</Txt>
    </Pressable>
  )
}

/**
 * One recent photo or video. Decoded at tile size (`resizeMethod="resize"` on Android, so a 12 MP photo is never
 * loaded whole); a file deleted meanwhile shows a placeholder instead of a broken image. Videos carry their length
 * ("00:15") in the bottom-right corner and a camera mark, so they are told apart from photos at a glance.
 */
function AssetTile({ a, size, videoLabel, picked, onPress }: { a: GalleryAsset; size: number; videoLabel: string; picked: number; onPress: () => void }) {
  const video = a.mediaType === 'video'
  const [broken, setBroken] = useState(false)
  const length = galleryDuration(a.duration)
  return (
    <Pressable onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: picked >= 0 }} accessibilityLabel={video ? `${videoLabel} ${length}` : (a.filename ?? 'photo')}
      style={({ pressed }) => [{ width: size, height: size, borderRadius: RADIUS, overflow: 'hidden', backgroundColor: '#1F2433' }, pressed && { opacity: 0.75 }]}>
      {broken
        ? <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={video ? 'videocam-off-outline' : 'image-outline'} size={26} color="rgba(255,255,255,0.45)" /></View>
        : <Image source={{ uri: a.uri, width: size, height: size }} style={{ width: '100%', height: '100%' }} resizeMode="cover" resizeMethod="resize" fadeDuration={120} onError={() => setBroken(true)} />}
      {/* Tick box (top right): its number is the order they will be posted in. */}
      <View pointerEvents="none" style={{ position: 'absolute', right: 6, top: 6, width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: '#fff', alignItems: 'center', justifyContent: 'center', backgroundColor: picked >= 0 ? '#8B5CF6' : 'rgba(0,0,0,0.25)' }}>
        {picked >= 0 && <Txt size="xs" weight="800" color="#fff">{picked + 1}</Txt>}
      </View>
      {picked >= 0 && <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderWidth: 3, borderColor: '#8B5CF6', borderRadius: RADIUS }} />}
      {video && (
        <>
          <View pointerEvents="none" style={{ position: 'absolute', left: 6, top: 6, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="videocam" size={12} color="#fff" />
          </View>
          <View pointerEvents="none" style={{ position: 'absolute', right: 6, bottom: 6, flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.6)' }}>
            <Ionicons name="play" size={10} color="#fff" />
            <Txt size="xs" weight="800" color="#fff" style={{ fontVariant: ['tabular-nums'] }}>{length}</Txt>
          </View>
        </>
      )}
    </Pressable>
  )
}
