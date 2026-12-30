import { useEffect, useState, type ReactNode } from 'react'
import { View, Pressable, Switch, ScrollView } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { Screen, Txt, Row } from '../../ui/components'
import { useTheme, BRAND } from '../../ui/theme'
import { useSpT } from '../../core/i18n/extra/space1223'
import { useSpacePrefs } from './spacePrefs'
import { useU1222T } from '../../core/i18n/extra/ui1222'
import type { Display } from './spaceModel'

/**
 * 23 Dec (owner mockups): the building blocks of the Groups / Circles / Channels settings pages — big title with a
 * subtitle, rows with a value and a chevron, radio cards, list/card pictures, a Save bar and the green
 * "Settings updated successfully." pill.
 */

type Icon = keyof typeof Ionicons.glyphMap

/** Back arrow, big title, grey subtitle; an optional glowing icon on the right (Circle / Group settings main). */
export function SpaceScreen({ title, sub, icon, children, footer, scroll = true }: { title: string; sub?: string; icon?: Icon; children: ReactNode; footer?: ReactNode; scroll?: boolean }) {
  const t = useTheme()
  const router = useRouter()
  const u22 = useU1222T()
  const head = (
    <View style={{ paddingHorizontal: t.spacing.lg, paddingTop: 0, paddingBottom: 10 }}>
      <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel={u22('u22.back')} style={{ alignSelf: 'flex-start', paddingVertical: 6 }}>
        <Ionicons name="chevron-back" size={26} color={t.colors.text} />
      </Pressable>
      <Row gap={12} style={{ alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}>
          <Txt size="xl" weight="800" accessibilityRole="header" style={{ letterSpacing: -0.3 }}>{title}</Txt>
          {!!sub && <Txt size="sm" muted style={{ marginTop: 2 }}>{sub}</Txt>}
        </View>
        {icon && (
          <View style={{ width: 64, height: 52, borderTopLeftRadius: 40, borderTopRightRadius: 26, borderBottomLeftRadius: 26, borderBottomRightRadius: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: BRAND.violet + '40', shadowColor: BRAND.violet, shadowOpacity: 0.7, shadowRadius: 14, elevation: 6 }}>
            <Ionicons name={icon} size={30} color="#C4B5FD" />
          </View>
        )}
      </Row>
    </View>
  )
  return (
    <Screen>
      {scroll ? (
        <ScrollView contentContainerStyle={{ paddingBottom: footer ? 24 : 48 }} keyboardShouldPersistTaps="handled">
          {head}
          <View style={{ paddingHorizontal: t.spacing.lg, gap: 10 }}>{children}</View>
        </ScrollView>
      ) : <View style={{ flex: 1 }}>{head}<View style={{ flex: 1, paddingHorizontal: t.spacing.lg, gap: 12 }}>{children}</View></View>}
      {footer && <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.lg, paddingTop: 8 }}>{footer}</View>}
      <SavedToast lift={!!footer} />
    </Screen>
  )
}

/** Section heading with a small icon ("Experience", "Notifications"…). */
export function SpaceSection({ icon, text }: { icon: Icon; text: string }) {
  const t = useTheme()
  return (
    <Row gap={8} style={{ marginTop: 2, marginLeft: 2 }}>
      <Ionicons name={icon} size={18} color={t.colors.textMuted} />
      <Txt weight="800" accessibilityRole="header">{text}</Txt>
    </Row>
  )
}

/** A dark rounded card with a thin purple border (the mockups' panels); rows inside get inset dividers. */
export function SpaceCard({ children, glow }: { children: ReactNode; glow?: boolean }) {
  const t = useTheme()
  const rows = (Array.isArray(children) ? children : [children]).flat().filter(Boolean)
  return (
    <View style={{ borderRadius: 16, borderWidth: 1, borderColor: glow ? BRAND.violet : t.colors.glassBorder, backgroundColor: t.colors.glassCard, overflow: 'hidden' }}>
      {rows.map((r, i) => <View key={i}>{i > 0 && <View style={{ height: 1, marginLeft: 64, marginRight: 14, backgroundColor: t.colors.border }} />}{r as ReactNode}</View>)}
    </View>
  )
}

function Tile({ icon }: { icon: Icon }) {
  const t = useTheme()
  return (
    <View style={{ width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.primary + '24' }}>
      <Ionicons name={icon} size={19} color="#C4B5FD" />
    </View>
  )
}

/** Icon, title + subtitle, the current value and a chevron. */
export function ValueRow({ icon, title, sub, value, onPress, right }: { icon: Icon; title: string; sub?: string; value?: string; onPress?: () => void; right?: ReactNode }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole="button" accessibilityLabel={[title, value, sub].filter(Boolean).join(', ')}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 9 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Tile icon={icon} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt weight="700" numberOfLines={2}>{title}</Txt>
        {!!sub && <Txt size="xs" muted numberOfLines={2}>{sub}</Txt>}
      </View>
      {right}
      {!!value && <Txt size="xs" weight="600" color={t.colors.text} numberOfLines={2} style={{ maxWidth: '34%', textAlign: 'right' }}>{value}</Txt>}
      {onPress && !right && <Ionicons name="chevron-forward" size={18} color={t.colors.textMuted} />}
    </Pressable>
  )
}

/** Icon, title (+ subtitle) and a switch. */
export function ToggleRow({ icon, title, sub, value, onChange, disabled }: { icon: Icon; title: string; sub?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const t = useTheme()
  return (
    <View collapsable={false} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 9, opacity: disabled ? 0.5 : 1 }}>
      <Tile icon={icon} />
      <View style={{ flex: 1 }}>
        <Txt weight="700">{title}</Txt>
        {!!sub && <Txt size="xs" muted>{sub}</Txt>}
      </View>
      <Switch accessibilityLabel={title} value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: BRAND.violet, false: t.colors.border }} thumbColor="#fff" />
    </View>
  )
}

/** The small "☰ List | ⊞ Card" switch on the main pages. */
export function DisplayChips({ value, onChange }: { value: Display; onChange: (v: Display) => void }) {
  const t = useTheme()
  const sp = useSpT()
  return (
    <View style={{ flexDirection: 'row', borderRadius: 10, borderWidth: 1, borderColor: t.colors.glassBorder, overflow: 'hidden' }}>
      {(['list', 'card'] as const).map((k) => {
        const on = value === k
        return (
          <Pressable key={k} onPress={() => onChange(k)} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={sp(k === 'list' ? 'sp.listView' : 'sp.cardView')}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, height: 30, backgroundColor: on ? BRAND.violet : 'transparent' }}>
            <Ionicons name={k === 'list' ? 'list' : 'grid-outline'} size={13} color={on ? '#fff' : t.colors.textMuted} />
            <Txt size="xs" weight="700" color={on ? '#fff' : t.colors.textMuted}>{sp(k === 'list' ? 'sp.list' : 'sp.card')}</Txt>
          </Pressable>
        )
      })}
    </View>
  )
}

export type Option<K extends string> = { key: K; icon: Icon; title: string; sub?: string; onMore?: () => void }

/** Radio options in one card: icon in a round tile, title, grey line, radio on the right. */
export function OptionCard<K extends string>({ options, value, onChange }: { options: Option<K>[]; value: K; onChange: (k: K) => void }) {
  const t = useTheme()
  return (
    <SpaceCard>
      {options.map((o) => {
        const on = o.key === value
        return (
          <Pressable key={o.key} onPress={() => onChange(o.key)} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={o.sub ? `${o.title}, ${o.sub}` : o.title}
            style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 13 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
            <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.primary + '24' }}>
              <Ionicons name={o.icon} size={22} color="#C4B5FD" />
            </View>
            <View style={{ flex: 1 }}>
              <Txt weight="800" size="lg">{o.title}</Txt>
              {!!o.sub && <Txt size="sm" muted>{o.sub}</Txt>}
            </View>
            {o.onMore && on
              ? <Pressable onPress={o.onMore} hitSlop={10} accessibilityRole="button" accessibilityLabel={o.title}><Ionicons name="chevron-forward" size={20} color={t.colors.textMuted} /></Pressable>
              : <Radio on={on} />}
          </Pressable>
        )
      })}
    </SpaceCard>
  )
}

export function Radio({ on }: { on: boolean }) {
  const t = useTheme()
  return (
    <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: on ? '#fff' : t.colors.textMuted, alignItems: 'center', justifyContent: 'center' }}>
      {on && <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: BRAND.violet }} />}
    </View>
  )
}

/** The big purple Save button at the bottom. */
export function SaveBar({ onPress, busy, disabled, title }: { onPress: () => void; busy?: boolean; disabled?: boolean; title?: string }) {
  const sp = useSpT()
  return (
    <Pressable onPress={onPress} disabled={busy || disabled} accessibilityRole="button" accessibilityState={{ disabled: !!(busy || disabled) }}
      style={({ pressed }) => [{ borderRadius: 26, overflow: 'hidden', opacity: disabled ? 0.5 : pressed || busy ? 0.8 : 1, shadowColor: BRAND.violet, shadowOpacity: 0.6, shadowRadius: 12, elevation: 6 }]}>
      <LinearGradient colors={['#8B3DFF', '#6D28D9']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ height: 52, alignItems: 'center', justifyContent: 'center' }}>
        <Txt weight="800" size="lg" color="#fff">{title ?? sp('sp.save')}</Txt>
      </LinearGradient>
    </Pressable>
  )
}

/** Two pictures — list lines and a 2×2 grid of people — with a radio under each (Card View / Appearance). */
export function DisplayPicker({ value, onChange, gridIcon = 'people' }: { value: Display; onChange: (v: Display) => void; gridIcon?: Icon }) {
  const t = useTheme()
  const sp = useSpT()
  const tile = (k: Display) => {
    const on = value === k
    return (
      <Pressable key={k} onPress={() => onChange(k)} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={sp(k === 'list' ? 'sp.listView' : 'sp.cardView')} style={{ flex: 1, alignItems: 'center', gap: 12 }}>
        <View style={{ width: '100%', aspectRatio: 0.92, borderRadius: 16, borderWidth: on ? 2 : 1, borderColor: on ? '#C084FC' : t.colors.glassBorder, backgroundColor: t.colors.glassCard, padding: 14, justifyContent: 'center',
          shadowColor: BRAND.violet, shadowOpacity: on ? 0.8 : 0, shadowRadius: 12, elevation: on ? 6 : 0 }}>
          {k === 'list'
            ? [0, 1, 2].map((i) => (
              <Row key={i} gap={8} style={{ marginVertical: 7 }}>
                <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: '#8B7BB8' }} />
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={{ height: 5, borderRadius: 3, backgroundColor: '#8B7BB8', width: '90%' }} />
                  <View style={{ height: 5, borderRadius: 3, backgroundColor: '#5B4C85', width: '65%' }} />
                </View>
              </Row>
            ))
            : [0, 1].map((r) => (
              <Row key={r} gap={10} style={{ marginVertical: 5 }}>
                {[0, 1].map((c) => (
                  <View key={c} style={{ flex: 1, aspectRatio: 1, borderRadius: 10, backgroundColor: '#4C3A7A', alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name={gridIcon} size={20} color="#C4B5FD" />
                  </View>
                ))}
              </Row>
            ))}
        </View>
        <Row gap={8}><Radio on={on} /><Txt weight="700">{sp(k === 'list' ? 'sp.listView' : 'sp.cardView')}</Txt></Row>
      </Pressable>
    )
  }
  return <Row gap={16} style={{ alignItems: 'flex-start', marginTop: 8 }}>{tile('list')}{tile('card')}</Row>
}

/** Green pill "Settings updated successfully." for ~2.5 s after any Save (on whichever settings page is showing). */
export function SavedToast({ lift = false }: { lift?: boolean }) {
  const sp = useSpT()
  const savedAt = useSpacePrefs((s) => s.savedAt)
  // `now` only moves when the pill's time is up (a timer), so a fresh Save shows it straight away.
  const [now, setNow] = useState(() => Date.now())
  const shown = savedAt > 0 && now - savedAt < 2500
  useEffect(() => {
    if (!shown) return
    const id = setTimeout(() => setNow(Date.now()), Math.max(0, 2500 - (Date.now() - savedAt)) + 30)
    return () => clearTimeout(id)
  }, [shown, savedAt])
  if (!shown) return null
  return (
    <View pointerEvents="none" accessibilityLiveRegion="polite" style={{ position: 'absolute', left: 0, right: 0, bottom: lift ? 92 : 28, alignItems: 'center' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, height: 40, borderRadius: 20, backgroundColor: '#123A22', borderWidth: 1, borderColor: '#22C55E' }}>
        <Ionicons name="checkmark-circle" size={20} color="#22C55E" />
        <Txt weight="700" color="#fff">{sp('sp.saved')}</Txt>
      </View>
    </View>
  )
}

/** A large faint illustration under short pages (Group Experience: people, Privacy & Invitations: shield). */
export function Illustration({ icon, check }: { icon: Icon; check?: boolean }) {
  return (
    <View style={{ alignItems: 'center', marginTop: 36 }}>
      <View style={{ width: 150, height: 120, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={110} color="#7C4DDB" />
        {check && <View style={{ position: 'absolute', right: 14, bottom: 4, width: 40, height: 40, borderRadius: 20, backgroundColor: '#A78BFA', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="checkmark" size={26} color="#1A0B3A" /></View>}
      </View>
    </View>
  )
}
