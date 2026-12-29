import React from 'react'
import { useMediaPrefs, FONT_SCALE, MAX_PHONE_FONT_SCALE } from '../features/chat/mediaPrefs'
import { iconLabel } from './a11yLabels'
import {
  View, Text, TextInput, Pressable, ActivityIndicator, ScrollView, StyleSheet, Image,
  type ViewStyle, type TextStyle, type TextInputProps, type StyleProp
} from 'react-native'
import { SafeAreaView, type Edge } from 'react-native-safe-area-context'
import { Aurora, useInsideAurora } from './Aurora'
import { useStripInset } from './stripInset'
import { LinearGradient } from 'expo-linear-gradient'
import { Ionicons } from '@expo/vector-icons'
import { useAppPrefs } from '../core/prefs/appPrefs'
import { useTheme, useColorStyle, avatarColor, initials, BRAND, type Theme } from './theme'

export function Screen({ children, edges = ['top'], style, padded, glow }: { children: React.ReactNode; edges?: Edge[]; style?: StyleProp<ViewStyle>; padded?: boolean; glow?: boolean }) {
  const t = useTheme()
  // Inside the tab layout the glowing backdrop is painted once behind every tab (and the tab bar), so
  // those screens are transparent. Elsewhere a `glow` screen paints its own.
  const hosted = useInsideAurora()
  // Below the slim "No internet connection" strip, not under it (3 Dec).
  const strip = useStripInset((st) => st.inset)
  const below = strip && edges.includes('top') ? { paddingTop: strip } : null
  return (
    <SafeAreaView edges={edges} style={[{ flex: 1, backgroundColor: glow && hosted ? 'transparent' : t.colors.bg }, padded && { paddingHorizontal: t.spacing.lg }, style, below]}>
      {glow && !hosted && <Aurora dark={t.dark} />}
      {children}
    </SafeAreaView>
  )
}

/**
 * The soft violet "aurora" that sits behind the top of the main screens (the mockup's glow). Pure
 * decoration: absolutely positioned, never receives touches, fades to the canvas within ~300 px.
 */
export function Ambient({ height = 320 }: { height?: number }) {
  const t = useTheme()
  const style = useColorStyle()
  if (style !== 'classic') return null // Black: no glow
  const a = t.dark ? 0.28 : 0.16
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height }}>
      <LinearGradient colors={[`rgba(${BRAND.accentRgb},${a})`, `rgba(${BRAND.accentRgb},${a * 0.35})`, `rgba(${BRAND.accentRgb},0)`]} locations={[0, 0.45, 1]} start={{ x: 0.2, y: 0 }} end={{ x: 0.6, y: 1 }} style={{ flex: 1 }} />
      <LinearGradient colors={[`rgba(${BRAND.blueRgb},${a * 0.6})`, `rgba(${BRAND.blueRgb},0)`]} start={{ x: 1, y: 0 }} end={{ x: 0.3, y: 0.9 }} style={{ position: 'absolute', right: 0, top: 0, width: '70%', height: height * 0.7 }} />
    </View>
  )
}

export function Txt({ children, size = 'md', weight = '400', color, muted, faint, style, numberOfLines, selectable, accessibilityRole }:
  { children: React.ReactNode; size?: keyof Theme['font']; weight?: TextStyle['fontWeight']; color?: string; muted?: boolean; faint?: boolean; style?: StyleProp<TextStyle>; numberOfLines?: number; selectable?: boolean; accessibilityRole?: 'header' | 'text' }) {
  const t = useTheme()
  const c = color ?? (faint ? t.colors.textFaint : muted ? t.colors.textMuted : t.colors.text)
  // Indic scripts (Telugu/Tamil/Hindi) stack vowel signs above and below the base line; Android's
  // default line box is too tight for them and consecutive lines overlap. Give every text a line height
  // that fits the script (the `style` prop can still override it).
  // 22 Dec (owner): Settings → Font size (Small / Medium / Large) applies to every text, also sizes set in `style`.
  const scale = FONT_SCALE[useMediaPrefs((st) => st.fontSize)] ?? 1
  const fontSize = Math.round(t.font[size] * scale * 2) / 2
  // 18 Dec (owner: emojis cut off at the top and bottom): a style that sets its own fontSize but no lineHeight
  // (e.g. a big emoji) used to keep the line height of the default size, which clipped the glyph.
  const own = StyleSheet.flatten(style) as { fontSize?: number; lineHeight?: number } | undefined
  const ownSize = own?.fontSize ? Math.round(own.fontSize * scale * 2) / 2 : undefined
  const lineHeight = Math.round((ownSize && !own?.lineHeight ? ownSize : fontSize) * lineFactor())
  const scaled = scale !== 1 && own?.fontSize ? { fontSize: ownSize, ...(own.lineHeight ? { lineHeight: Math.round(own.lineHeight * scale) } : {}) } : null
  return <Text numberOfLines={numberOfLines} selectable={selectable} accessibilityRole={accessibilityRole} maxFontSizeMultiplier={MAX_PHONE_FONT_SCALE} style={[{ color: c, fontSize, fontWeight: weight, lineHeight, includeFontPadding: true }, style, scaled]}>{children}</Text>
}

/** Line-height multiplier for the current app language (Indic scripts need ~1.5, Latin ~1.3). */
export function lineFactor(): number {
  const lang = useAppPrefs.getState().language
  return lang === 'te' || lang === 'ta' || lang === 'hi' ? 1.5 : 1.3
}

export function Card({ children, style, onPress }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const t = useTheme()
  const content = (
    <View collapsable={false} style={[{ backgroundColor: t.colors.glassCard, borderRadius: t.radius.lg, padding: t.spacing.lg, borderWidth: 1, borderColor: t.colors.glassBorder }, style]}>
      {children}
    </View>
  )
  return onPress ? <Pressable onPress={onPress} style={({ pressed }) => pressed && { opacity: 0.85 }}>{content}</Pressable> : content
}

export function Button({ title, onPress, variant = 'primary', loading, disabled, icon, color, style }:
  { title: string; onPress?: () => void; variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'gradient'; loading?: boolean; disabled?: boolean; icon?: keyof typeof Ionicons.glyphMap; color?: string; style?: StyleProp<ViewStyle> }) {
  const t = useTheme()
  const isDisabled = disabled || loading
  const base: ViewStyle = { height: 50, borderRadius: t.radius.md, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, paddingHorizontal: t.spacing.lg, opacity: isDisabled ? 0.55 : 1 }
  const label = (c: string) => (
    <>
      {/* 29 Dec: the same views are always there - loading only shows the spinner (no views added or swapped, which is
          what the new renderer crashed on when Save was tapped). */}
      {icon && <Ionicons name={icon} size={18} color={c} />}
      <ActivityIndicator color={c} animating={!!loading} hidesWhenStopped style={loading ? undefined : { width: 0, marginRight: -8 }} />
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ color: c, fontWeight: '700', fontSize: t.font.md, lineHeight: Math.round(t.font.md * lineFactor()), flexShrink: 1 }}>{title}</Text>
    </>
  )
  // 21 Dec (owner's reference screens): main actions are a glowing violet → purple pill ("Create Group", "Add status").
  if (variant === 'gradient' || (variant === 'primary' && !color)) {
    return (
      // 23 Dec (Quiet hours / DND Save crashed on every tap, 4 builds — logcat: "addViewAt: cannot insert view … View already
      // has a parent … LinearGradientView"). Going to `loading` dropped the shadow AND the elevation, which turned this wrapper
      // into a plain layout view that React Native's new renderer removes ("flattens"); the gradient then had to move up one
      // level and this RN version crashes on that move. The wrapper now always stays a real view (collapsable={false}) and
      // keeps its elevation — loading / disabled only fades it.
      <Pressable collapsable={false} onPress={isDisabled ? undefined : onPress} style={({ pressed }) => [{ borderRadius: 25, shadowColor: BRAND.violet, shadowOpacity: 0.55, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, elevation: 6 }, pressed && { opacity: 0.85 }, style]}>
        <LinearGradient colors={BRAND.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[base, { borderRadius: 25, borderWidth: 1, borderColor: 'rgba(216,180,254,0.35)' }]}>{label('#fff')}</LinearGradient>
      </Pressable>
    )
  }
  const bg = variant === 'primary' ? (color ?? t.colors.primary) : variant === 'danger' ? t.colors.danger : variant === 'secondary' ? t.colors.surfaceAlt : 'transparent'
  const fg = variant === 'primary' || variant === 'danger' ? '#fff' : variant === 'secondary' ? t.colors.text : (color ?? t.colors.primary)
  return (
    <Pressable onPress={isDisabled ? undefined : onPress} style={({ pressed }) => [base, { backgroundColor: bg, borderWidth: variant === 'secondary' ? StyleSheet.hairlineWidth : 0, borderColor: t.colors.border }, pressed && { opacity: 0.8 }, style]}>
      {label(fg)}
    </Pressable>
  )
}

export function Field(props: TextInputProps & { label?: string; trailing?: React.ReactNode }) {
  const t = useTheme()
  const fieldScale = FONT_SCALE[useMediaPrefs((st) => st.fontSize)] ?? 1
  const { label, style, trailing, ...rest } = props
  return (
    <View style={{ gap: 6 }}>
      {label && <Txt size="sm" muted weight="600">{label}</Txt>}
      <View collapsable={false}>
        <TextInput
          placeholderTextColor={t.colors.textFaint}
          style={[{ backgroundColor: t.colors.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.colors.glassBorder, color: t.colors.text, paddingHorizontal: t.spacing.lg, height: 50, fontSize: Math.round(t.font.md * fieldScale) }, !!trailing && { paddingRight: 44 }, style as any]}
          maxFontSizeMultiplier={MAX_PHONE_FONT_SCALE}
          {...rest}
        />
        {/* e.g. the green tick on a good @username (22 Dec) */}
        {!!trailing && <View pointerEvents="none" style={{ position: 'absolute', right: 14, top: 0, bottom: 0, justifyContent: 'center' }}>{trailing}</View>}
      </View>
    </View>
  )
}

export function Avatar({ name, id, size = 48, uri, online }: { name: string | null | undefined; id: string; size?: number; uri?: string; online?: boolean }) {
  const t = useTheme()
  const bg = avatarColor(id)
  return (
    <View collapsable={false}>
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        {uri
          ? <Image source={{ uri }} style={{ width: size, height: size }} resizeMode="cover" />
          : <Text style={{ color: '#fff', fontWeight: '700', fontSize: size * 0.38 }}>{initials(name)}</Text>}
      </View>
      {online != null && (
        <View style={{ position: 'absolute', right: 0, bottom: 0, width: size * 0.28, height: size * 0.28, borderRadius: size * 0.14, backgroundColor: online ? t.colors.success : t.colors.textFaint, borderWidth: 2, borderColor: t.colors.bg }} />
      )}
    </View>
  )
}

export function Badge({ count, color }: { count: number; color?: string }) {
  const t = useTheme()
  if (count <= 0) return null
  return (
    <View style={{ minWidth: 20, height: 20, borderRadius: 10, backgroundColor: color ?? t.colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}>
      <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>{count > 99 ? '99+' : count}</Text>
    </View>
  )
}

export function Chip({ label, active, onPress, color }: { label: string; active?: boolean; onPress?: () => void; color?: string }) {
  const t = useTheme()
  const c = color ?? t.colors.primary
  return (
    <Pressable onPress={onPress} style={{ paddingHorizontal: 14, minHeight: 34, borderRadius: t.radius.pill, backgroundColor: active ? c : t.colors.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: active ? c : t.colors.border }}>
      <Text style={{ color: active ? '#fff' : t.colors.textMuted, fontWeight: '600', fontSize: t.font.sm }}>{label}</Text>
    </Pressable>
  )
}

export function Row({ children, style, onPress, gap = 12 }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; gap?: number }) {
  // 29 Dec (crash reports 1.1.26, Quiet hours & DND in Chats and Groups: "addViewAt: failed to insert view … at index 1 …
  // The specified child already has a parent"). A plain row has nothing the new renderer must keep, so it was flattened
  // away and its children hung straight off the card; a row added or removed next to it (the exceptions list, a value
  // appearing) then made the renderer move those children into a re-created row - the move this RN version crashes on.
  // Rows and cards are always real views now (collapsable={false}): nothing is ever moved between parents.
  const content = <View collapsable={false} style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>
  return onPress ? <Pressable onPress={onPress} style={({ pressed }) => pressed && { opacity: 0.6 }}>{content}</Pressable> : content
}

export function Divider() {
  const t = useTheme()
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.colors.border }} />
}

/** A standard header with a big title and the brand wave mark. */
export function Header({ title, subtitle, right, onBack, large }: { title: string; subtitle?: string; right?: React.ReactNode; onBack?: () => void; large?: boolean }) {
  const t = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: t.spacing.lg, paddingVertical: t.spacing.md, gap: t.spacing.md }}>
      {onBack && (
        <Pressable onPress={onBack} hitSlop={10} accessibilityRole="button" accessibilityLabel={iconLabel('chevron-back')}>
          <Ionicons name="chevron-back" size={26} color={t.colors.text} />
        </Pressable>
      )}
      <View style={{ flex: 1 }}>
        <Txt size={large ? 'xxl' : 'xl'} weight="800" accessibilityRole="header">{title}</Txt>
        {subtitle && <Txt size="sm" muted>{subtitle}</Txt>}
      </View>
      {right}
    </View>
  )
}

export function IconButton({ name, onPress, color, size = 24, bg, label }: { name: keyof typeof Ionicons.glyphMap; onPress?: () => void; color?: string; size?: number; bg?: string; label?: string }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel={iconLabel(name, label)} style={({ pressed }) => [bg && { width: 40, height: 40, borderRadius: 20, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.6 }]}>
      <Ionicons name={name} size={size} color={color ?? t.colors.text} />
    </Pressable>
  )
}

/** A round, violet-gradient action button (mic / send / add). */
export function AccentButton({ name, onPress, onLongPress, size = 44, iconSize = 20, disabled, style, label }:
  { name: keyof typeof Ionicons.glyphMap; onPress?: () => void; onLongPress?: () => void; size?: number; iconSize?: number; disabled?: boolean; style?: StyleProp<ViewStyle>; label?: string }) {
  const t = useTheme()
  return (
    <Pressable onPress={disabled ? undefined : onPress} onLongPress={disabled ? undefined : onLongPress} delayLongPress={onLongPress ? 350 : undefined} hitSlop={6} accessibilityRole="button" accessibilityLabel={iconLabel(name, label)} accessibilityState={{ disabled: !!disabled }} style={({ pressed }) => [{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', opacity: disabled ? 0.5 : pressed ? 0.85 : 1, shadowColor: BRAND.violet, shadowOpacity: 0.35, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 4 }, style]}>
      <LinearGradient colors={t.colors.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={name} size={iconSize} color="#fff" />
      </LinearGradient>
    </Pressable>
  )
}

/** A circular icon button on a soft glass disc — header actions (search, add, call). */
export function GlassIconButton({ name, onPress, size = 40, iconSize = 20, color, label }:
  { name: keyof typeof Ionicons.glyphMap; onPress?: () => void; size?: number; iconSize?: number; color?: string; label?: string }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} hitSlop={6} accessibilityRole="button" accessibilityLabel={iconLabel(name, label)} style={({ pressed }) => [{ width: size, height: size, borderRadius: size / 2, backgroundColor: 'rgba(139,92,246,0.10)', borderWidth: 1, borderColor: t.colors.glassBorder, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.6 }]}>
      <Ionicons name={name} size={iconSize} color={color ?? t.colors.text} />
    </Pressable>
  )
}

/**
 * Empty state: a violet-tinted icon tile inside a faint gradient ring, a short title, one line of
 * help and (optionally) the one action that fills the screen — "Start a chat", "New group"…
 */
export function Empty({ icon, title, message, action, actionTitle, onAction }:
  { icon: keyof typeof Ionicons.glyphMap; title: string; message?: string; action?: React.ReactNode; actionTitle?: string; onAction?: () => void }) {
  const t = useTheme()
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: t.spacing.xxl, paddingVertical: t.spacing.xl, gap: 8 }}>
      <LinearGradient colors={[`rgba(${BRAND.accentRgb},0.35)`, `rgba(${BRAND.accentRgb},0.05)`]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 104, height: 104, borderRadius: 52, padding: 1.5, marginBottom: 10 }}>
        <View style={{ flex: 1, borderRadius: 51, backgroundColor: t.colors.surface, alignItems: 'center', justifyContent: 'center' }}>
          <LinearGradient colors={t.colors.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 64, height: 64, borderRadius: 20, alignItems: 'center', justifyContent: 'center', opacity: 0.95 }}>
            <Ionicons name={icon} size={30} color="#fff" />
          </LinearGradient>
        </View>
      </LinearGradient>
      <Txt size="xl" weight="800" style={{ textAlign: 'center', letterSpacing: -0.2 }}>{title}</Txt>
      {message && <Txt muted style={{ textAlign: 'center', maxWidth: 300 }}>{message}</Txt>}
      {actionTitle && onAction && (
        <Pressable onPress={onAction} style={({ pressed }) => [{ marginTop: 14, borderRadius: 16, overflow: 'hidden', shadowColor: BRAND.violet, shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 4 }, pressed && { opacity: 0.85 }]}>
          <LinearGradient colors={t.colors.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 48, paddingHorizontal: 26, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons name="add" size={20} color="#fff" />
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: t.font.md, lineHeight: Math.round(t.font.md * lineFactor()) }}>{actionTitle}</Text>
          </LinearGradient>
        </Pressable>
      )}
      {action}
    </View>
  )
}

export function Loader() {
  const t = useTheme()
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={t.colors.primary} size="large" /></View>
}

export { ScrollView, View, Text, Pressable, Ionicons, LinearGradient }

/**
 * 29 Dec (tester rows 34-35: "all settings icons should use the same purple colour theme", light and dark): the icon
 * tile used on every Settings / Privacy screen - a soft tint of the theme's purple with the icon in that purple.
 */
export function SettingTile({ icon, size = 38, iconSize = 19 }: { icon: keyof typeof Ionicons.glyphMap; size?: number; iconSize?: number }) {
  const t = useTheme()
  // Outline icons (the reference design), where Ionicons has one.
  const outline = (icon.endsWith('-outline') ? icon : `${icon}-outline`) as keyof typeof Ionicons.glyphMap
  const name = outline in Ionicons.glyphMap ? outline : icon
  return (
    <View style={{ width: size, height: size, borderRadius: Math.round(size * 0.3), backgroundColor: t.colors.primary + '1F', alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={name} size={iconSize} color={t.colors.primary} />
    </View>
  )
}
