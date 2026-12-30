import { useCallback, useEffect, useRef, useState } from 'react'
import { View, Modal, Pressable, FlatList, Image, ActivityIndicator, Linking, Platform, StyleSheet, AppState, useWindowDimensions } from 'react-native'
import * as ImagePicker from 'expo-image-picker'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import * as MediaLibrary from 'expo-media-library/legacy'
import { Txt, Button } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useRsetT } from '../../core/i18n/extra/r1116Settings'
import { withSystemDialog } from '../security/systemDialogs'
import { galleryAccess } from '../status/statusMediaRules'
import { galleryPermission } from '../media/galleryPermission'

const PAGE = 90
const COLS = 3
type Perm = 'checking' | 'granted' | 'limited' | 'denied' | 'ask'

/**
 * ExiWave's own photo grid for choosing a wallpaper: reads the phone's photos directly (newest first).
 * Tapping a photo hands back a URI the app can read; the caller copies it into ExiWave's own storage at once
 * (preparePhoto), so the wallpaper never depends on keeping access to the original.
 *
 * TC-312 root cause of "Allow ExiWave to see your photos…" staying after access was granted:
 * - only `granted` was checked — Android 14's "Allow limited access" (selected photos) reports limited access,
 *   not `granted`, so it was treated as refused and the request could not be shown again;
 * - access granted in Settings was never re-read when coming back to the app.
 * Now limited access shows the allowed photos (with "Allow more photos"), access is re-read on return, and
 * Android's own photo picker ("Choose from all photos", no permission needed) is always offered — so a refused
 * permission never blocks choosing a wallpaper and nothing is requested twice.
 */
export function InAppGallery({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (uri: string) => void }) {
  const t = useTheme()
  const rs = useRsetT()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const [perm, setPerm] = useState<Perm>('checking')
  const [assets, setAssets] = useState<MediaLibrary.Asset[]>([])
  const [cursor, setCursor] = useState<string | undefined>(undefined)
  const [hasMore, setHasMore] = useState(true)
  const [loading, setLoading] = useState(false)
  const [opening, setOpening] = useState<string | null>(null)
  const loadingRef = useRef(false)
  const tile = Math.floor((width - 4 * (COLS - 1)) / COLS)

  const loadPage = useCallback(async (after?: string) => {
    if (loadingRef.current) return
    loadingRef.current = true; setLoading(true)
    try {
      const page = await MediaLibrary.getAssetsAsync({ first: PAGE, after, mediaType: MediaLibrary.MediaType.photo, sortBy: [[MediaLibrary.SortBy.creationTime, false]] })
      setAssets((prev) => (after ? [...prev, ...page.assets.filter((a) => !prev.some((p) => p.id === a.id))] : page.assets))
      setCursor(page.endCursor); setHasMore(page.hasNextPage)
    } catch { setHasMore(false) }
    finally { loadingRef.current = false; setLoading(false) }
  }, [])

  const ensurePermission = useCallback(async (ask: boolean) => {
    try {
      // TC-308/310/312 (seen on a phone, 1 Dec): photos allowed, but this kept saying "Allow ExiWave to see your
      // photos" — the media-library check failed. Android's own permission API is read instead (photos only).
      let p = await galleryPermission(['photo'], false)
      let a = galleryAccess(p)
      if (a === 'denied' && ask) { p = await withSystemDialog(() => galleryPermission(['photo'], true)); a = galleryAccess(p) }
      if (a === 'all' || a === 'limited') { setPerm(a === 'limited' ? 'limited' : 'granted'); await loadPage() }
      else setPerm(a === 'blocked' ? 'denied' : 'ask')
    } catch { setPerm('denied') }
  }, [loadPage])

  useEffect(() => {
    if (!visible) return
    const h = setTimeout(() => { void ensurePermission(true) }, 0)
    // Back from Settings (or the "Allow more photos" sheet): read the access again, never ask again.
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void ensurePermission(false) })
    return () => { clearTimeout(h); sub.remove() }
  }, [visible, ensurePermission])

  /** Android's own photo picker: any photo, no permission needed (Android 13+, and via Google Play on older). */
  async function pickWithSystem() {
    try {
      const r = await withSystemDialog(() => ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: false, quality: 1, selectionLimit: 1 }))
      if (r.canceled || !r.assets?.[0]?.uri) return // cancelled: stay here, no message
      onPick(r.assets[0].uri)
    } catch { /* the picker could not open: the grid / settings stay available */ }
  }

  /** Android 14+: let the person add photos to the ones ExiWave may see. */
  async function allowMore() {
    try { await withSystemDialog(() => MediaLibrary.presentPermissionsPickerAsync(['photo'])) } catch { /* older Android: nothing to show */ }
    await ensurePermission(false)
  }

  async function pick(a: MediaLibrary.Asset) {
    if (opening) return
    setOpening(a.id)
    try {
      // iOS lists ph:// references; the file itself is behind localUri.
      const uri = Platform.OS === 'ios' ? ((await MediaLibrary.getAssetInfoAsync(a)).localUri ?? a.uri) : a.uri
      onPick(uri)
    } catch { onPick(a.uri) }
    finally { setOpening(null) }
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: t.colors.bg, paddingTop: insets.top }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 10 }}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={rs('rset.wp.cancel')} style={{ padding: 10 }}>
            <Ionicons name="close" size={24} color={t.colors.text} />
          </Pressable>
          <Txt weight="800" size="lg" style={{ flex: 1 }}>{rs('rset.wp.galleryTitle')}</Txt>
          <Pressable onPress={() => void pickWithSystem()} accessibilityRole="button" accessibilityLabel={rs('rset.wp.pickSystem')} style={{ padding: 10 }}>
            <Ionicons name="albums-outline" size={23} color={t.colors.text} />
          </Pressable>
        </View>
        {perm === 'limited' && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 12, marginBottom: 8, padding: 10, borderRadius: 12, backgroundColor: t.colors.surfaceAlt }}>
            <Ionicons name="information-circle-outline" size={18} color={t.colors.textMuted} />
            <Txt size="sm" muted style={{ flex: 1 }}>{rs('rset.wp.limited')}</Txt>
            <Pressable onPress={() => void allowMore()} accessibilityRole="button" hitSlop={8}><Txt size="sm" weight="800" color={t.colors.primary}>{rs('rset.wp.manage')}</Txt></Pressable>
          </View>
        )}
        {perm === 'granted' || perm === 'limited' ? (
          <FlatList
            data={assets}
            keyExtractor={(a) => a.id}
            numColumns={COLS}
            columnWrapperStyle={{ gap: 4 }}
            contentContainerStyle={{ gap: 4, paddingBottom: insets.bottom + 16 }}
            onEndReachedThreshold={0.6}
            onEndReached={() => { if (hasMore && cursor) void loadPage(cursor) }}
            initialNumToRender={24}
            windowSize={7}
            removeClippedSubviews={false} // 11 Dec: Fabric addViewAt crash on Android, see scripts/patch-native-deps.cjs
            renderItem={({ item }) => (
              <Pressable onPress={() => void pick(item)} accessibilityRole="imagebutton" accessibilityLabel={item.filename}
                style={({ pressed }) => [{ width: tile, height: tile, backgroundColor: t.colors.surfaceAlt }, pressed && { opacity: 0.7 }]}>
                <Image source={{ uri: item.uri }} style={{ width: tile, height: tile }} resizeMode="cover" resizeMethod="resize" />
                {opening === item.id && <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' }]}><ActivityIndicator color="#fff" /></View>}
              </Pressable>
            )}
            ListEmptyComponent={loading ? <ActivityIndicator color={t.colors.primary} style={{ marginTop: 40 }} /> : <Txt muted style={{ textAlign: 'center', marginTop: 40 }}>{rs('rset.wp.galleryEmpty')}</Txt>}
            ListFooterComponent={loading && assets.length > 0 ? <ActivityIndicator color={t.colors.primary} style={{ marginVertical: 16 }} /> : null}
          />
        ) : perm === 'checking' ? (
          <ActivityIndicator color={t.colors.primary} style={{ marginTop: 40 }} />
        ) : (
          <View style={{ padding: 24, gap: 16, alignItems: 'center' }}>
            <Ionicons name="images-outline" size={48} color={t.colors.textMuted} />
            <Txt muted style={{ textAlign: 'center' }}>{rs('rset.wp.galleryPerm')}</Txt>
            <Txt size="sm" muted style={{ textAlign: 'center' }}>{rs('rset.wp.noPermNeeded')}</Txt>
            <Button title={rs('rset.wp.pickSystem')} onPress={() => void pickWithSystem()} style={{ alignSelf: 'stretch' }} />
            {perm === 'ask'
              ? <Button title={rs('rset.wp.allow')} variant="secondary" onPress={() => void ensurePermission(true)} style={{ alignSelf: 'stretch' }} />
              : <Button title={rs('rset.wp.openSettings')} variant="secondary" onPress={() => { void Linking.openSettings() }} style={{ alignSelf: 'stretch' }} />}
          </View>
        )}
      </View>
    </Modal>
  )
}
