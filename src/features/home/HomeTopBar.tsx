import { View, Pressable, ScrollView, Modal, useWindowDimensions } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Txt } from '../../ui/components'
import { useTheme, BRAND } from '../../ui/theme'

/**
 * 12 Dec (owner reference): the home screen's top section, three rows -
 *   1. Chats | Status | Groups | Circle   - one rounded bar, icon + label, the active tab a filled purple pill
 *   2. All · Unread · Favorites · Mentions … ⚙   - outlined chips with icons; the sliders open the other filters
 *   3. 📅 Dec 2026 ▾ | All Chats ▾          🔍 ⋯  - month, list view, search, chat-list options; a hairline under it
 * Every control does something (see the home screen for the wiring).
 */
type IconName = keyof typeof Ionicons.glyphMap

// ------------------------------------------------------------------------------------------- row 1

export function SegmentTabs<K extends string>({ segments, active, onChoose }: {
  segments: { key: K; label: string; icon: IconName; activeIcon: IconName; dot?: boolean }[]
  active: K
  onChoose: (k: K) => void
}) {
  const t = useTheme()
  const { width } = useWindowDimensions()
  const showIcons = width >= 340
  const small = width < 380
  return (
    <View accessibilityRole="tablist" style={{ marginHorizontal: t.spacing.lg, marginBottom: 10, flexDirection: 'row', alignItems: 'center', backgroundColor: t.colors.glassCard, borderWidth: 1, borderColor: t.colors.glassBorder, borderRadius: 26, padding: 3, height: 50 }}>
      {segments.map((s, i) => {
        const on = s.key === active
        const prevOn = segments[i - 1]?.key === active
        return (
          <View key={s.key} style={{ flex: on ? 1.3 : 1, flexDirection: 'row', alignItems: 'center', height: '100%' }}>
            {i > 0 && <View style={{ width: 1, height: 20, backgroundColor: on || prevOn ? 'transparent' : t.colors.border }} />}
            <Pressable onPress={() => onChoose(s.key)} accessibilityRole="tab" accessibilityLabel={s.label} accessibilityState={{ selected: on }}
              style={({ pressed }) => [{ flex: 1, height: '100%', borderRadius: 23, overflow: 'hidden' }, pressed && !on && { opacity: 0.7 }]}>
              {on ? (
                <LinearGradient colors={t.colors.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 6 }}>
                  {showIcons && <Ionicons name={s.activeIcon} size={small ? 16 : 18} color="#fff" />}
                  <Txt weight="800" color="#fff" numberOfLines={1} style={{ fontSize: small ? 13 : 14.5, flexShrink: 1 }}>{s.label}</Txt>
                </LinearGradient>
              ) : (
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 4 }}>
                  {showIcons && <Ionicons name={s.icon} size={small ? 15 : 17} color={t.colors.textMuted} />}
                  <Txt weight="600" color={t.colors.text} numberOfLines={1} style={{ fontSize: small ? 12.5 : 14, flexShrink: 1 }}>{s.label}</Txt>
                </View>
              )}
              {s.dot && !on && <View style={{ position: 'absolute', top: 8, right: 8, width: 8, height: 8, borderRadius: 4, backgroundColor: t.colors.primary }} />}
            </Pressable>
          </View>
        )
      })}
    </View>
  )
}

// ------------------------------------------------------------------------------------------- row 2

export function FilterChips<K extends string>({ chips, active, onChoose, onMore, moreLabel, moreActive, onTouchStart, onTouchEnd }: {
  chips: { key: K; label: string; icon: IconName; badge?: number; onLongPress?: () => void }[]
  active: K
  onChoose: (k: K) => void
  onMore: () => void
  moreLabel: string
  /** A filter from the "more" sheet is on: the sliders button is highlighted. */
  moreActive: boolean
  onTouchStart?: () => void
  onTouchEnd?: () => void
}) {
  const t = useTheme()
  const on = (k: K) => k === active
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: t.spacing.lg, paddingRight: t.spacing.lg, paddingBottom: 10, gap: 8 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ gap: 8, paddingRight: 4 }}
        onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd}>
        {chips.map((c) => (
          <Pressable key={c.key} onPress={() => onChoose(c.key)} onLongPress={c.onLongPress} accessibilityRole="button" accessibilityState={{ selected: on(c.key) }}
            accessibilityLabel={c.badge ? `${c.label}, ${c.badge}` : c.label}
            style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 7, height: 38, paddingHorizontal: 14, borderRadius: 19,
              backgroundColor: on(c.key) ? `rgba(${BRAND.accentRgb},0.28)` : 'transparent',
              borderWidth: on(c.key) ? 1.5 : 1, borderColor: on(c.key) ? `rgba(${BRAND.accentRgb},0.95)` : t.colors.glassBorder }, pressed && { opacity: 0.75 }]}>
            <Ionicons name={c.icon} size={16} color={on(c.key) ? t.colors.text : t.colors.textMuted} />
            <Txt size="sm" weight="700" color={on(c.key) ? t.colors.text : t.colors.text} numberOfLines={1} style={{ maxWidth: 150 }}>{c.label}</Txt>
            {!!c.badge && c.badge > 0 && (
              <View style={{ minWidth: 18, height: 18, borderRadius: 9, backgroundColor: t.colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 }}>
                <Txt style={{ fontSize: 10, lineHeight: 13 }} weight="800" color="#fff">{c.badge > 99 ? '99+' : c.badge}</Txt>
              </View>
            )}
          </Pressable>
        ))}
      </ScrollView>
      <Pressable onPress={onMore} accessibilityRole="button" accessibilityLabel={moreLabel} accessibilityState={{ selected: moreActive }}
        style={({ pressed }) => [{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', borderWidth: moreActive ? 1.5 : 1,
          borderColor: moreActive ? `rgba(${BRAND.accentRgb},0.95)` : t.colors.glassBorder, backgroundColor: moreActive ? `rgba(${BRAND.accentRgb},0.28)` : 'transparent' }, pressed && { opacity: 0.75 }]}>
        <Ionicons name="options-outline" size={19} color={moreActive ? t.colors.text : t.colors.textMuted} />
      </Pressable>
    </View>
  )
}

// ------------------------------------------------------------------------------------------- row 3

export function ListToolbar({ dateLabel, dateActive, onDate, dateA11y, viewLabel, viewActive, onView, viewA11y, onSearch, searchA11y, onMore, moreA11y }: {
  dateLabel: string; dateActive: boolean; onDate: () => void; dateA11y: string
  viewLabel: string; viewActive: boolean; onView: () => void; viewA11y: string
  onSearch: () => void; searchA11y: string
  onMore: () => void; moreA11y: string
}) {
  const t = useTheme()
  const { width } = useWindowDimensions()
  // Narrow phones: smaller buttons and type so "Dec 2026" and "All chats" stay readable (checked at 320/360/412 dp).
  const narrow = width < 400
  const tiny = width < 340
  const btn = tiny ? 32 : narrow ? 36 : 40
  const fs = tiny ? 12.5 : narrow ? 14 : 15.5
  const round = { width: btn, height: btn, borderRadius: btn / 2, alignItems: 'center' as const, justifyContent: 'center' as const, borderWidth: 1, borderColor: t.colors.glassBorder }
  return (
    <View style={{ marginHorizontal: t.spacing.lg, paddingBottom: 8, marginBottom: 4, borderBottomWidth: 1, borderBottomColor: t.colors.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: tiny ? 4 : narrow ? 6 : 8 }}>
        <Pressable onPress={onDate} accessibilityRole="button" accessibilityLabel={`${dateA11y}: ${dateLabel}`} hitSlop={4}
          style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: narrow ? 5 : 8, flexShrink: 1, minWidth: 0 }, pressed && { opacity: 0.7 }]}>
          <View style={{ width: btn, height: btn, borderRadius: btn / 2, backgroundColor: dateActive ? `rgba(${BRAND.accentRgb},0.28)` : t.colors.glassCard, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="calendar-outline" size={narrow ? 17 : 19} color={dateActive ? t.colors.primary : t.colors.text} />
          </View>
          <Txt weight="700" numberOfLines={1} color={dateActive ? t.colors.primary : t.colors.text} style={{ flexShrink: 1, fontSize: fs }}>{dateLabel}</Txt>
          <Ionicons name="chevron-down" size={narrow ? 14 : 16} color={t.colors.textMuted} />
        </Pressable>
        <View style={{ width: 1, height: 20, backgroundColor: t.colors.border, marginHorizontal: narrow ? 2 : 4 }} />
        <Pressable onPress={onView} accessibilityRole="button" accessibilityLabel={`${viewA11y}: ${viewLabel}`} hitSlop={4}
          style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1, minWidth: 0 }, pressed && { opacity: 0.7 }]}>
          <Txt weight="700" numberOfLines={1} color={viewActive ? t.colors.primary : t.colors.text} style={{ flexShrink: 1, fontSize: fs }}>{viewLabel}</Txt>
          <Ionicons name="chevron-down" size={narrow ? 14 : 16} color={t.colors.textMuted} />
        </Pressable>
        <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 0 }} />
        <Pressable onPress={onSearch} accessibilityRole="button" accessibilityLabel={searchA11y} style={({ pressed }) => [round, pressed && { opacity: 0.7 }]}>
          <Ionicons name="search" size={narrow ? 17 : 19} color={t.colors.text} />
        </Pressable>
        <Pressable onPress={onMore} accessibilityRole="button" accessibilityLabel={moreA11y} style={({ pressed }) => [round, pressed && { opacity: 0.7 }]}>
          <Ionicons name="ellipsis-horizontal" size={narrow ? 17 : 19} color={t.colors.text} />
        </Pressable>
      </View>
    </View>
  )
}

// ------------------------------------------------------------------------------------------- sheets

export type SheetRow = { key: string; icon: IconName; label: string; sub?: string; selected?: boolean; onPress: () => void; trailing?: { icon: IconName; label: string; onPress: () => void } }

/** A bottom sheet of choices (month picker, more filters, chat-list options). */
export function ChoiceSheet({ visible, title, rows, empty, onClose }: { visible: boolean; title: string; rows: SheetRow[]; empty?: string; onClose: () => void }) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: t.colors.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 8, paddingBottom: insets.bottom + 10, maxHeight: height * 0.7, borderWidth: 1, borderColor: t.colors.border }}>
          <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: t.colors.border, marginBottom: 8 }} />
          <Txt weight="800" size="lg" style={{ paddingHorizontal: t.spacing.lg, paddingBottom: 6 }} accessibilityRole="header">{title}</Txt>
          <ScrollView>
            {rows.length === 0 && !!empty && <Txt muted style={{ paddingHorizontal: t.spacing.lg, paddingVertical: 16 }}>{empty}</Txt>}
            {rows.map((r) => (
              <View key={r.key} style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Pressable onPress={r.onPress} accessibilityRole="button" accessibilityState={{ selected: !!r.selected }} accessibilityLabel={r.sub ? `${r.label}, ${r.sub}` : r.label}
                  style={({ pressed }) => [{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: t.spacing.lg, paddingVertical: 12, minHeight: 52 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                  <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: r.selected ? t.colors.accentSoft : t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name={r.icon} size={18} color={r.selected ? t.colors.primary : t.colors.textMuted} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Txt weight="700" color={r.selected ? t.colors.primary : t.colors.text}>{r.label}</Txt>
                    {!!r.sub && <Txt size="xs" muted>{r.sub}</Txt>}
                  </View>
                  {r.selected && <Ionicons name="checkmark" size={20} color={t.colors.primary} />}
                </Pressable>
                {r.trailing && (
                  <Pressable onPress={r.trailing.onPress} accessibilityRole="button" accessibilityLabel={`${r.trailing.label} ${r.label}`} hitSlop={6}
                    style={({ pressed }) => [{ paddingHorizontal: 16, paddingVertical: 12 }, pressed && { opacity: 0.6 }]}>
                    <Ionicons name={r.trailing.icon} size={18} color={t.colors.textMuted} />
                  </Pressable>
                )}
              </View>
            ))}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  )
}
