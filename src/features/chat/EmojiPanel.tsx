import { memo, useMemo, useRef, useState } from 'react'
import { View, Pressable, FlatList, Text, useWindowDimensions } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useTheme, BRAND } from '../../ui/theme'
import { Txt } from '../../ui/components'
import { useW8T, type W8Key } from '../../core/i18n/extra/wave8'
import { EMOJI, EMOJI_CATEGORIES, pushRecent, type EmojiCategory } from './emojiData'

const useRecentEmoji = create<{ recent: string[]; add: (e: string) => void }>()(
  persist((set) => ({ recent: [], add: (e) => set((s) => ({ recent: pushRecent(s.recent, e) })) }),
    { name: 'exiwave.emoji.recent', storage: createJSONStorage(() => AsyncStorage) })
)

type Tab = 'recent' | EmojiCategory
const LABEL: Record<Tab, W8Key> = {
  recent: 'w8.emoji.recent', smileys: 'w8.emoji.smileys', people: 'w8.emoji.people', nature: 'w8.emoji.nature', food: 'w8.emoji.food',
  activity: 'w8.emoji.activity', travel: 'w8.emoji.travel', objects: 'w8.emoji.objects', symbols: 'w8.emoji.symbols', flags: 'w8.emoji.flags'
}

export const EMOJI_PANEL_HEIGHT = 340

/** The panel's sections, like WhatsApp: Emoji, GIFs, Stickers and Favourites (saved stickers). */
export type PanelTab = 'emoji' | 'gifs' | 'stickers' | 'saved'
const TOP_TABS = 40

/**
 * WhatsApp-style emoji keyboard shown in place of the system keyboard: category tabs, a grid of
 * standard emoji, recents, backspace, and a shortcut to stickers. Taps insert at the cursor.
 */
export function EmojiPanel({ onEmoji, onBackspace, tab: sectionProp, onTab, renderSection, onStickers }: {
  onEmoji: (e: string) => void; onBackspace: () => void
  tab?: PanelTab; onTab?: (t: PanelTab) => void
  /** Content for the GIF / Stickers / Favourites sections, at the given height. Without it: emoji only. */
  renderSection?: (section: Exclude<PanelTab, 'emoji'>, height: number) => React.ReactNode
  /** Legacy: a stickers button in the emoji-only panel. */
  onStickers?: () => void
}) {
  const t = useTheme()
  const w = useW8T()
  const { width } = useWindowDimensions()
  const recent = useRecentEmoji((s) => s.recent)
  const addRecent = useRecentEmoji((s) => s.add)
  // 8 Dec (owner): "there is no sliding in keypad emojis swiping from left to right" - the grid used to
  // be one vertical list whose content jumped when a bottom tab was tapped; there was no way to swipe
  // between categories. Now each category is its own page of a horizontal pager, synced with the tabs.
  const TABS = useMemo<Tab[]>(() => ['recent', ...EMOJI_CATEGORIES.map((c) => c.key)], [])
  const [tab, setTab] = useState<Tab>(() => (useRecentEmoji.getState().recent.length ? 'recent' : 'smileys'))
  const pagerRef = useRef<FlatList<Tab>>(null)
  const cols = Math.max(7, Math.floor(width / 46))
  const cell = Math.floor(width / cols)

  const pick = (e: string) => { addRecent(e); onEmoji(e) }
  const choose = (k: Tab) => {
    setTab(k)
    const idx = TABS.indexOf(k)
    if (idx >= 0) pagerRef.current?.scrollToIndex({ index: idx, animated: false })
  }
  const onPageSettled = (idx: number) => { const k = TABS[idx]; if (k && k !== tab) setTab(k) }

  const section: PanelTab = renderSection ? (sectionProp ?? 'emoji') : 'emoji'
  const sections: { key: PanelTab; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { key: 'emoji', label: w('w8.emoji.tabEmoji'), icon: 'happy-outline' },
    { key: 'gifs', label: 'GIF', icon: 'film-outline' },
    { key: 'stickers', label: w('w8.emoji.tabStickers'), icon: 'sparkles-outline' },
    { key: 'saved', label: w('w8.emoji.tabSaved'), icon: 'star-outline' }
  ]
  const topBar = (
    <View accessibilityRole="tablist" style={{ height: TOP_TABS, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8 }}>
      {sections.map((x) => {
        const on = section === x.key
        return (
          <Pressable key={x.key} onPress={() => onTab?.(x.key)} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={x.label}
            style={{ flex: 1, height: 30, borderRadius: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: on ? t.colors.primary : t.colors.surfaceAlt }}>
            <Ionicons name={x.icon} size={14} color={on ? '#fff' : t.colors.textMuted} />
            <Txt size="xs" weight="700" color={on ? '#fff' : t.colors.textMuted} numberOfLines={1}>{x.label}</Txt>
          </Pressable>
        )
      })}
    </View>
  )
  if (section !== 'emoji' && renderSection) {
    return (
      <View style={{ height: EMOJI_PANEL_HEIGHT, backgroundColor: t.colors.surface, borderTopWidth: 1, borderTopColor: t.colors.border }}>
        {topBar}
        {renderSection(section, EMOJI_PANEL_HEIGHT - TOP_TABS)}
      </View>
    )
  }
  return (
    <View style={{ height: renderSection ? EMOJI_PANEL_HEIGHT : EMOJI_PANEL_HEIGHT - TOP_TABS, backgroundColor: t.colors.surface, borderTopWidth: 1, borderTopColor: t.colors.border }}>
      {renderSection ? topBar : null}
      <Txt size="xs" weight="700" muted style={{ paddingHorizontal: 12, paddingTop: renderSection ? 2 : 8 }}>{w(LABEL[tab])}</Txt>
      <FlatList
        ref={pagerRef}
        key={`pager-${cols}`}
        data={TABS}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(k) => k}
        // Keeps the swipe pager's start page in sync with `tab`'s own initial value (not always index 0 -
        // e.g. no recents yet, so `tab` starts on 'smileys' instead of 'recent').
        initialScrollIndex={Math.max(0, TABS.indexOf(tab))}
        getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
        onMomentumScrollEnd={(e) => onPageSettled(Math.round(e.nativeEvent.contentOffset.x / width))}
        keyboardShouldPersistTaps="always"
        style={{ flex: 1 }}
        renderItem={({ item: k }) => (
          <View style={{ width }}>
            <EmojiGrid data={k === 'recent' ? recent : EMOJI[k]} cols={cols} cell={cell} onPress={pick}
              empty={<Txt size="sm" faint style={{ padding: 16 }}>{w('w8.emoji.recent')} —</Txt>} />
          </View>
        )}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', borderTopWidth: 0.5, borderTopColor: t.colors.border, paddingHorizontal: 4, height: 44 }}>
        <TabBtn active={tab === 'recent'} onPress={() => choose('recent')} label={w('w8.emoji.recent')}><Ionicons name="time-outline" size={20} color={tab === 'recent' ? t.colors.primary : t.colors.textMuted} /></TabBtn>
        {EMOJI_CATEGORIES.map((c) => (
          <TabBtn key={c.key} active={tab === c.key} onPress={() => choose(c.key)} label={w(LABEL[c.key])}>
            <Text allowFontScaling={false} style={{ fontSize: 18, lineHeight: 22, opacity: tab === c.key ? 1 : 0.55 }}>{c.icon}</Text>
          </TabBtn>
        ))}
        {onStickers && <TabBtn active={false} onPress={onStickers} label="Stickers"><Ionicons name="happy-outline" size={20} color={t.colors.textMuted} /></TabBtn>}
        <TabBtn active={false} onPress={onBackspace} label="Backspace"><Ionicons name="backspace-outline" size={21} color={t.colors.textMuted} /></TabBtn>
      </View>
    </View>
  )
}

const Cell = memo(function Cell({ emoji, size, onPress }: { emoji: string; size: number; onPress: (e: string) => void }) {
  return (
    <Pressable onPress={() => onPress(emoji)} accessibilityRole="button" accessibilityLabel={emoji}
      style={({ pressed }) => [{ width: size, height: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 10 }, pressed && { backgroundColor: `rgba(${BRAND.accentRgb},0.15)` }]}>
      <Text allowFontScaling={false} style={{ fontSize: 28, lineHeight: 35, includeFontPadding: false, color: '#000' }}>{emoji}</Text>
    </Pressable>
  )
})

/** One page of the horizontal category pager: a plain grid, independently vertically-scrollable. */
const EmojiGrid = memo(function EmojiGrid({ data, cols, cell, onPress, empty }: { data: string[]; cols: number; cell: number; onPress: (e: string) => void; empty: React.ReactElement | null }) {
  return (
    <FlatList
      data={data}
      numColumns={cols}
      key={cols}
      keyExtractor={(e, i) => `${e}-${i}`}
      renderItem={({ item }) => <Cell emoji={item} size={cell} onPress={onPress} />}
      initialNumToRender={cols * 6}
      windowSize={5}
      keyboardShouldPersistTaps="always"
      style={{ flex: 1 }}
      ListEmptyComponent={empty}
    />
  )
})

function TabBtn({ children, active, onPress, label }: { children: React.ReactNode; active: boolean; onPress: () => void; label: string }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: active }} hitSlop={4}
      style={{ flex: 1, height: 40, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: active ? t.colors.primary : 'transparent' }}>
      {children}
    </Pressable>
  )
}
