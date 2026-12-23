import { useEffect, useMemo, useRef, useState } from 'react'
import { View, Modal, Pressable, FlatList, Image, Text, TextInput, ActivityIndicator, useWindowDimensions, ScrollView } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { create, type StoreApi, type UseBoundStore } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { File, Paths } from 'expo-file-system'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useREditorT, type REditorKey } from '../../core/i18n/extra/r1123Editor'
import { EMOJI, EMOJI_CATEGORIES, type EmojiCategory } from '../chat/emojiData'
import { trendingStickers, searchStickers, downloadSticker, NotAvailable, type NetSticker } from '../chat/stickerSearch'
import { useChatExtras } from '../chat/chatExtras'
import { searchEmoji, SHAPES, SHAPE_COLORS, pushRecentSticker, type RecentSticker } from './emojiSearch'

export type PanelTab = 'emoji' | 'gifs' | 'stickers' | 'shapes' | 'saved'
export type PickedSticker =
  | { kind: 'emoji'; text: string }
  | { kind: 'shape'; text: string; color: string }
  | { kind: 'image'; uri: string; thumb?: string; aspect: number }

type RecentsState = { items: RecentSticker[]; emoji: string[]; add: (s: RecentSticker) => void; addEmoji: (e: string) => void }
let recentsStore: UseBoundStore<StoreApi<RecentsState>> | null = null
/** Created on first use (never while the app starts). */
function recents(): UseBoundStore<StoreApi<RecentsState>> {
  if (!recentsStore) {
    recentsStore = create<RecentsState>()(persist((set) => ({
      items: [], emoji: [],
      add: (s) => set((st) => ({ items: pushRecentSticker(st.items, s) })),
      addEmoji: (e) => set((st) => ({ emoji: [e, ...st.emoji.filter((x) => x !== e)].slice(0, 32) }))
    }), { name: 'exiwave.editor.recents', storage: createJSONStorage(() => AsyncStorage) }))
  }
  return recentsStore
}

const CAT_LABEL: Record<EmojiCategory, REditorKey> = {
  smileys: 'red.cat.smileys', people: 'red.cat.people', nature: 'red.cat.nature', food: 'red.cat.food',
  activity: 'red.cat.activity', travel: 'red.cat.travel', objects: 'red.cat.objects', symbols: 'red.cat.symbols', flags: 'red.cat.flags'
}
const ALL_EMOJI: string[] = []
function allEmoji(): string[] {
  if (!ALL_EMOJI.length) for (const c of EMOJI_CATEGORIES) ALL_EMOJI.push(...EMOJI[c.key])
  return ALL_EMOJI
}

/** Downloads a GIF / sticker once into the cache (overlays need a file on the phone). */
async function toLocal(s: NetSticker): Promise<string> {
  const ext = s.mime === 'image/gif' ? 'gif' : 'webp'
  const f = new File(Paths.cache, `editor-sticker-${s.id.replace(/[^a-zA-Z0-9_-]/g, '_')}.${ext}`)
  try { if (f.exists && (f.size ?? 0) > 0) return f.uri } catch { /* download again */ }
  const bytes = await downloadSticker(s)
  try { f.create() } catch { /* exists */ }
  f.write(bytes)
  return f.uri
}

/**
 * The editor's sticker sheet (rows 102–105): Emoji (categories + search + recent), GIFs and Stickers (online,
 * with search), Shapes (in any colour) and Favourites (stickers starred in chats + recently used here). Each tab
 * renders only its own content; picking an item places it on the photo/video.
 */
export function StickerPanel({ visible, initialTab, onPick, onClose }: { visible: boolean; initialTab: PanelTab; onPick: (s: PickedSticker) => void; onClose: () => void }) {
  const t = useTheme()
  const tr = useREditorT()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const [tab, setTab] = useState<PanelTab>(initialTab)
  const [openFor, setOpenFor] = useState<string>('')
  const key = visible ? initialTab : ''
  if (key !== openFor) { setOpenFor(key); if (visible) setTab(initialTab) }
  const [busy, setBusy] = useState(false)

  const pick = (s: PickedSticker, recent?: RecentSticker) => {
    if (recent) recents().getState().add(recent)
    onPick(s)
  }
  const pickNet = async (s: NetSticker) => {
    setBusy(true)
    try {
      const uri = await toLocal(s)
      const aspect = s.w > 0 ? s.h / s.w : 1
      pick({ kind: 'image', uri, thumb: s.thumb, aspect }, { key: `net:${s.id}`, kind: 'image', uri, thumb: s.thumb, aspect })
    } catch { /* stays open; the grid shows the error state on retry */ } finally { setBusy(false) }
  }

  const TABS: { key: PanelTab; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { key: 'emoji', label: tr('red.tab.emoji'), icon: 'happy-outline' },
    { key: 'gifs', label: tr('red.tab.gifs'), icon: 'film-outline' },
    { key: 'stickers', label: tr('red.tab.stickers'), icon: 'sparkles-outline' },
    { key: 'shapes', label: tr('red.tab.shapes'), icon: 'shapes-outline' },
    { key: 'saved', label: tr('red.tab.saved'), icon: 'star-outline' }
  ]
  const sheetH = Math.min(560, Math.round(height * 0.62))

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' }} onPress={onClose} accessibilityRole="button" accessibilityLabel={tr('red.cancel')} />
      <View style={{ height: sheetH + insets.bottom, paddingBottom: insets.bottom, backgroundColor: '#14161F', borderTopLeftRadius: 18, borderTopRightRadius: 18 }}>
        <View style={{ alignItems: 'center', paddingTop: 8 }}><View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)' }} /></View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6, paddingHorizontal: 10, paddingVertical: 8 }} accessibilityRole="tablist">
          {TABS.map((x) => {
            const on = x.key === tab
            return (
              <Pressable key={x.key} onPress={() => setTab(x.key)} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={x.label}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: on ? t.colors.primary : 'rgba(255,255,255,0.1)' }}>
                <Ionicons name={x.icon} size={15} color="#fff" />
                <Txt size="sm" weight="700" color="#fff" numberOfLines={1}>{x.label}</Txt>
              </Pressable>
            )
          })}
        </ScrollView>
        {/* Only the chosen tab is mounted, so switching never shows the previous tab's content. */}
        <View style={{ flex: 1 }} key={tab}>
          {tab === 'emoji' ? <EmojiTab onPick={(e) => { recents().getState().addEmoji(e); pick({ kind: 'emoji', text: e }) }} />
            : tab === 'gifs' || tab === 'stickers' ? <NetTab kind={tab} onPick={(s) => { void pickNet(s) }} />
              : tab === 'shapes' ? <ShapesTab onPick={(text, color) => pick({ kind: 'shape', text, color }, { key: `shape:${text}:${color}`, kind: 'shape', text, color })} />
                : <SavedTab onPick={pick} />}
        </View>
        {busy && <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.4)' }}><ActivityIndicator color="#fff" size="large" /></View>}
      </View>
    </Modal>
  )
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 10, marginBottom: 6, paddingHorizontal: 12, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.1)' }}>
      <Ionicons name="search" size={16} color="rgba(255,255,255,0.7)" />
      <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor="rgba(255,255,255,0.5)" style={{ flex: 1, color: '#fff', fontSize: 15, paddingVertical: 0 }}
        autoCorrect={false} returnKeyType="search" accessibilityLabel={placeholder} />
      {!!value && <Pressable onPress={() => onChange('')} hitSlop={8} accessibilityRole="button"><Ionicons name="close-circle" size={18} color="rgba(255,255,255,0.7)" /></Pressable>}
    </View>
  )
}

function EmojiTab({ onPick }: { onPick: (e: string) => void }) {
  const tr = useREditorT()
  const { width } = useWindowDimensions()
  const recent = recents()((s) => s.emoji)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState<'recent' | EmojiCategory>(() => (recents().getState().emoji.length ? 'recent' : 'smileys'))
  const cols = Math.max(7, Math.floor(width / 48))
  const cell = Math.floor((width - 8) / cols)
  const data = useMemo(() => (q.trim() ? searchEmoji(q, allEmoji()) : cat === 'recent' ? recent : EMOJI[cat]), [q, cat, recent])
  return (
    <View style={{ flex: 1 }}>
      <SearchBox value={q} onChange={setQ} placeholder={tr('red.search.emoji')} />
      {!q.trim() && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 6, gap: 2 }}>
          <CatBtn on={cat === 'recent'} label={tr('red.recent')} onPress={() => setCat('recent')}><Ionicons name="time-outline" size={20} color="#fff" /></CatBtn>
          {EMOJI_CATEGORIES.map((c) => (
            <CatBtn key={c.key} on={cat === c.key} label={tr(CAT_LABEL[c.key])} onPress={() => setCat(c.key)}>
              <Text allowFontScaling={false} style={{ fontSize: 20, lineHeight: 24 }}>{c.icon}</Text>
            </CatBtn>
          ))}
        </ScrollView>
      )}
      <Txt size="xs" weight="700" color="rgba(255,255,255,0.6)" style={{ paddingHorizontal: 12, paddingTop: 4 }}>
        {q.trim() ? '' : cat === 'recent' ? tr('red.recent') : tr(CAT_LABEL[cat])}
      </Txt>
      <FlatList
        key={cols}
        data={data}
        numColumns={cols}
        keyExtractor={(e, i) => `${e}-${i}`}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={cols * 6}
        windowSize={5}
        contentContainerStyle={{ paddingHorizontal: 4 }}
        renderItem={({ item }) => (
          <Pressable onPress={() => onPick(item)} accessibilityRole="button" accessibilityLabel={item}
            style={({ pressed }) => [{ width: cell, height: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 10 }, pressed && { backgroundColor: 'rgba(255,255,255,0.12)' }]}>
            <Text allowFontScaling={false} style={{ fontSize: 28, lineHeight: 35, includeFontPadding: false }}>{item}</Text>
          </Pressable>
        )}
        ListEmptyComponent={<Txt size="sm" color="rgba(255,255,255,0.6)" style={{ padding: 16, textAlign: 'center' }}>{tr('red.noResults')}</Txt>}
      />
    </View>
  )
}

function CatBtn({ on, label, onPress, children }: { on: boolean; label: string; onPress: () => void; children: React.ReactNode }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={label} hitSlop={2}
      style={{ width: 42, height: 38, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: on ? t.colors.primary : 'transparent', opacity: on ? 1 : 0.65 }}>
      {children}
    </Pressable>
  )
}

function NetTab({ kind, onPick }: { kind: 'gifs' | 'stickers'; onPick: (s: NetSticker) => void }) {
  const tr = useREditorT()
  const { width } = useWindowDimensions()
  const [q, setQ] = useState('')
  const [state, setState] = useState<{ items: NetSticker[]; loading: boolean; error: 'none' | 'unavailable' | 'failed' }>({ items: [], loading: true, error: 'none' })
  const [retry, setRetry] = useState(0)
  const req = useRef(0)
  useEffect(() => {
    const id = ++req.current
    setState((s) => ({ ...s, loading: true, error: 'none' }))
    const run = () => {
      const p = q.trim() ? searchStickers(q.trim(), 0, 36, kind) : trendingStickers(0, 36, kind)
      p.then((items) => { if (req.current === id) setState({ items, loading: false, error: 'none' }) })
        .catch((e) => { if (req.current === id) setState({ items: [], loading: false, error: e instanceof NotAvailable ? 'unavailable' : 'failed' }) })
    }
    const timer = setTimeout(run, q.trim() ? 350 : 0)
    return () => clearTimeout(timer)
  }, [q, kind, retry])
  const cols = kind === 'gifs' ? 2 : 4
  const cell = Math.floor((width - 24 - (cols - 1) * 6) / cols)
  return (
    <View style={{ flex: 1 }}>
      <SearchBox value={q} onChange={setQ} placeholder={tr(kind === 'gifs' ? 'red.search.gifs' : 'red.search.stickers')} />
      {state.loading && !state.items.length ? <ActivityIndicator color="#fff" style={{ marginTop: 24 }} />
        : state.error !== 'none' ? (
          <View style={{ alignItems: 'center', gap: 12, padding: 24 }}>
            <Txt color="rgba(255,255,255,0.75)" style={{ textAlign: 'center' }}>{tr(state.error === 'unavailable' ? 'red.notAvailable' : 'red.loadFailed')}</Txt>
            {state.error === 'failed' && (
              <Pressable onPress={() => setRetry((r) => r + 1)} accessibilityRole="button" style={{ paddingHorizontal: 16, paddingVertical: 8, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.14)' }}>
                <Txt weight="700" color="#fff">{tr('red.retry')}</Txt>
              </Pressable>
            )}
          </View>
        ) : (
          <FlatList
            key={`${kind}-${cols}`}
            data={state.items}
            numColumns={cols}
            keyExtractor={(s) => s.id}
            keyboardShouldPersistTaps="handled"
            columnWrapperStyle={{ gap: 6 }}
            contentContainerStyle={{ paddingHorizontal: 12, gap: 6, paddingBottom: 12 }}
            renderItem={({ item }) => (
              <Pressable onPress={() => onPick(item)} accessibilityRole="imagebutton" accessibilityLabel={kind === 'gifs' ? 'GIF' : 'sticker'}
                style={({ pressed }) => [{ width: cell, height: kind === 'gifs' ? Math.round(cell * Math.min(1.2, Math.max(0.5, item.h / Math.max(1, item.w)))) : cell, borderRadius: 8, overflow: 'hidden', backgroundColor: kind === 'gifs' ? 'rgba(255,255,255,0.06)' : 'transparent' }, pressed && { opacity: 0.7 }]}>
                <Image source={{ uri: item.thumb }} style={{ width: '100%', height: '100%' }} resizeMode={kind === 'gifs' ? 'cover' : 'contain'} />
              </Pressable>
            )}
            ListEmptyComponent={<Txt size="sm" color="rgba(255,255,255,0.6)" style={{ padding: 16, textAlign: 'center' }}>{tr('red.noResults')}</Txt>}
          />
        )}
    </View>
  )
}

function ShapesTab({ onPick }: { onPick: (text: string, color: string) => void }) {
  const t = useTheme()
  const { width } = useWindowDimensions()
  const [color, setColor] = useState<string>(SHAPE_COLORS[0])
  const cols = Math.max(5, Math.floor(width / 64))
  const cell = Math.floor((width - 16) / cols)
  return (
    <View style={{ flex: 1 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 10, paddingHorizontal: 12, paddingVertical: 6 }}>
        {SHAPE_COLORS.map((c) => (
          <Pressable key={c} onPress={() => setColor(c)} accessibilityRole="radio" accessibilityState={{ checked: c === color }} hitSlop={4}
            style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c, borderWidth: c === color ? 3 : 1, borderColor: c === color ? t.colors.primary : 'rgba(255,255,255,0.5)' }} />
        ))}
      </ScrollView>
      <FlatList
        key={cols}
        data={[...SHAPES]}
        numColumns={cols}
        keyExtractor={(s) => s}
        contentContainerStyle={{ paddingHorizontal: 8 }}
        renderItem={({ item }) => (
          <Pressable onPress={() => onPick(item, color)} accessibilityRole="button" accessibilityLabel={item}
            style={({ pressed }) => [{ width: cell, height: cell, alignItems: 'center', justifyContent: 'center', borderRadius: 10 }, pressed && { backgroundColor: 'rgba(255,255,255,0.12)' }]}>
            <Text allowFontScaling={false} style={{ fontSize: 34, color, includeFontPadding: false }}>{item}</Text>
          </Pressable>
        )}
      />
    </View>
  )
}

function SavedTab({ onPick }: { onPick: (s: PickedSticker, recent?: RecentSticker) => void }) {
  const tr = useREditorT()
  const { width } = useWindowDimensions()
  const saved = useChatExtras((s) => s.savedStickers)
  const recent = recents()((s) => s.items)
  type Cell = { key: string; label?: string; render: React.ReactNode; pick: () => void }
  const cells: Cell[] = []
  for (const r of recent) {
    if (r.kind === 'image' && r.uri) cells.push({ key: `r-${r.key}`, render: <Image source={{ uri: r.uri }} style={{ width: '100%', height: '100%' }} resizeMode="contain" />, pick: () => onPick({ kind: 'image', uri: r.uri!, thumb: r.thumb, aspect: r.aspect ?? 1 }, r) })
    else if (r.text) cells.push({ key: `r-${r.key}`, render: <Text allowFontScaling={false} style={{ fontSize: 30, color: r.color ?? '#fff' }}>{r.text}</Text>, pick: () => onPick(r.kind === 'shape' ? { kind: 'shape', text: r.text!, color: r.color ?? '#fff' } : { kind: 'emoji', text: r.text! }, r) })
  }
  for (const s of saved) {
    if (s.emoji) cells.push({ key: `s-${s.id}`, render: <Text allowFontScaling={false} style={{ fontSize: 30 }}>{s.emoji}</Text>, pick: () => onPick({ kind: 'emoji', text: s.emoji! }) })
    else if (s.uri) {
      const aspect = s.width && s.height ? s.height / s.width : 1
      cells.push({ key: `s-${s.id}`, render: <Image source={{ uri: s.uri }} style={{ width: '100%', height: '100%' }} resizeMode="contain" />, pick: () => onPick({ kind: 'image', uri: s.uri, aspect }, { key: `saved:${s.id}`, kind: 'image', uri: s.uri, aspect }) })
    }
  }
  const cols = 4
  const cell = Math.floor((width - 24 - (cols - 1) * 6) / cols)
  if (!cells.length) return <Txt color="rgba(255,255,255,0.7)" style={{ padding: 24, textAlign: 'center' }}>{tr('red.savedEmpty')}</Txt>
  return (
    <FlatList
      data={cells}
      numColumns={cols}
      keyExtractor={(c) => c.key}
      columnWrapperStyle={{ gap: 6 }}
      contentContainerStyle={{ paddingHorizontal: 12, gap: 6, paddingBottom: 12 }}
      renderItem={({ item }) => (
        <Pressable onPress={item.pick} accessibilityRole="button" style={({ pressed }) => [{ width: cell, height: cell, alignItems: 'center', justifyContent: 'center', borderRadius: 8 }, pressed && { backgroundColor: 'rgba(255,255,255,0.12)' }]}>
          {item.render}
        </Pressable>
      )}
    />
  )
}
