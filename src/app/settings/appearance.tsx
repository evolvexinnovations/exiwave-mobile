import { View, ScrollView, Pressable } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Divider } from '../../ui/components'
import { LinearGradient } from 'expo-linear-gradient'
import { useTheme, FEATURE } from '../../ui/theme'
import { useT } from '../../core/i18n'
import { useWallpaperT } from '../../core/i18n/extra/wallpaper'
import { useWallpaper } from '../../features/chat/wallpaper'
import { WallpaperPreview } from '../../features/chat/WallpaperLayer'
import { useMediaPrefs, type ChatFontSize } from '../../features/chat/mediaPrefs'
import { useParT, type ParKey } from '../../core/i18n/extra/parity'
import { useAppPrefs } from '../../core/prefs/appPrefs'

/** 23 Dec (owner): Font size lives here, with the look (it was under Chats & media → Media auto-download). */
const FONTS: { k: ChatFontSize; label: ParKey; size: number }[] = [{ k: 'small', label: 'par.font.small', size: 14 }, { k: 'medium', label: 'par.font.medium', size: 17 }, { k: 'large', label: 'par.font.large', size: 20 }]

/**
 * Themes. 23 Dec (owner): Black + purple is the default; users may pick Classic (navy and violet) and, with
 * Classic, Light / Dark / System. Also here: a live preview, the font size and the chat wallpaper.
 * Applies instantly, everywhere, and is remembered on this phone.
 */
export default function Appearance() {
  const t = useTheme()
  const tr = useT()
  const w = useWallpaperT()
  const router = useRouter()
  const wallpaper = useWallpaper(null, t.dark ? 'dark' : 'light')
  const par = useParT()
  const mode = useAppPrefs((s) => s.themeMode)
  const setMode = useAppPrefs((s) => s.setThemeMode)
  const style = useAppPrefs((s) => s.colorStyle) === 'classic' ? 'classic' : 'neon'
  const setStyle = useAppPrefs((s) => s.setColorStyle)
  const styles: { key: 'neon' | 'classic'; label: string; hint: string; bg: string; row: string; grad: readonly [string, string] }[] = [
    { key: 'neon', label: par('par.ap.neon'), hint: par('par.ap.neonHint'), bg: '#000000', row: '#100C24', grad: ['#7C3AED', '#A855F7'] },
    { key: 'classic', label: par('par.ap.classic'), hint: par('par.ap.classicHint'), bg: '#0A0A22', row: '#1A2140', grad: ['#7C5CFF', '#A66CFF'] }
  ]
  const options: { key: 'system' | 'light' | 'dark'; icon: keyof typeof Ionicons.glyphMap; label: string; hint: string }[] = [
    { key: 'system', icon: 'phone-portrait-outline', label: tr('appearance.system'), hint: tr('appearance.systemHint') },
    { key: 'light', icon: 'sunny-outline', label: tr('appearance.light'), hint: tr('appearance.lightHint') },
    { key: 'dark', icon: 'moon-outline', label: tr('appearance.dark'), hint: tr('appearance.darkHint') }
  ]
  const fontSize = useMediaPrefs((s) => s.fontSize)
  const setFontSize = useMediaPrefs((s) => s.setFontSize)
  return (
    <Screen>
      <Header title={tr('appearance.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }}>
        <Txt weight="700" muted size="sm">{par('par.ap.colors').toUpperCase()}</Txt>
        <Row gap={12}>
          {styles.map((o) => {
            const on = style === o.key
            return (
              <Pressable key={o.key} collapsable={false} onPress={() => setStyle(o.key)} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={o.label}
                style={({ pressed }) => [{ flex: 1, borderRadius: 18, borderWidth: 2, borderColor: on ? t.colors.primary : t.colors.border, overflow: 'hidden', backgroundColor: t.colors.card }, pressed && { opacity: 0.85 }]}>
                <View style={{ backgroundColor: o.bg, padding: 12, gap: 8 }}>
                  <Row gap={8}>
                    <LinearGradient colors={o.grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 26, height: 26, borderRadius: 9 }} />
                    <View style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: o.row }} />
                  </Row>
                  <View style={{ height: 20, borderRadius: 10, backgroundColor: o.row }} />
                  <LinearGradient colors={o.grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ alignSelf: 'flex-end', width: 70, height: 18, borderRadius: 9 }} />
                </View>
                <View style={{ padding: 10 }}>
                  <Row gap={6}>
                    <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={18} color={on ? t.colors.primary : t.colors.textFaint} />
                    <Txt weight="700" size="sm" style={{ flex: 1 }} numberOfLines={1}>{o.label}</Txt>
                  </Row>
                  <Txt size="xs" muted numberOfLines={2} style={{ marginTop: 2 }}>{o.hint}</Txt>
                </View>
              </Pressable>
            )
          })}
        </Row>

        {style === 'neon' ? (
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Ionicons name="moon" size={20} color={FEATURE.chats} />
            <Txt size="sm" muted style={{ flex: 1 }}>{par('par.ap.blackAlwaysDark')}</Txt>
          </Card>
        ) : (<>
          <Txt weight="700" muted size="sm" style={{ marginTop: t.spacing.sm }}>{tr('appearance.theme').toUpperCase()}</Txt>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {options.map((o, i) => (
              <View key={o.key}>
                {i > 0 && <Divider />}
                <Pressable collapsable={false} onPress={() => setMode(o.key)} accessibilityRole="radio" accessibilityState={{ checked: mode === o.key }} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                  <Row>
                    <Ionicons name={o.icon} size={20} color={t.colors.textMuted} />
                    <View style={{ flex: 1, marginLeft: 12 }}><Txt weight="600">{o.label}</Txt><Txt size="sm" muted>{o.hint}</Txt></View>
                    <Ionicons name={mode === o.key ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={mode === o.key ? FEATURE.chats : t.colors.textFaint} />
                  </Row>
                </Pressable>
              </View>
            ))}
          </Card>
        </>)}

        {/* Live preview */}
        <Card style={{ gap: 8 }}>
          <Txt size="xs" muted weight="700">{tr('appearance.preview').toUpperCase()}</Txt>
          <View style={{ alignSelf: 'flex-start', backgroundColor: t.colors.bubbleIn, borderWidth: 0.5, borderColor: t.colors.border, borderRadius: 16, borderBottomLeftRadius: 4, paddingHorizontal: 12, paddingVertical: 8 }}><Txt color={t.colors.bubbleInText}>{tr('appearance.sampleIn')}</Txt></View>
          <LinearGradient colors={t.colors.bubbleMine} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ alignSelf: 'flex-end', borderRadius: 16, borderBottomRightRadius: 4, paddingHorizontal: 12, paddingVertical: 8 }}><Txt color={t.colors.bubbleOutText}>{tr('appearance.sampleOut')}</Txt></LinearGradient>
        </Card>

        {/* Font size: all app text (the preview above changes with it). */}
        <Txt weight="700" muted size="sm" style={{ marginTop: t.spacing.sm }}>{par('par.font.title').toUpperCase()}</Txt>
        <Card style={{ flexDirection: 'row', gap: 8, padding: 8 }}>
          {FONTS.map((f) => {
            const on = fontSize === f.k
            return (
              <Pressable key={f.k} collapsable={false} onPress={() => setFontSize(f.k)} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={par(f.label)}
                style={({ pressed }) => [{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: on ? t.colors.primary : t.colors.border, backgroundColor: on ? t.colors.accentSoft : 'transparent' }, pressed && { opacity: 0.8 }]}>
                <Txt weight="800" color={on ? t.colors.text : t.colors.textMuted} style={{ fontSize: f.size, lineHeight: Math.round(f.size * 1.3) }}>Aa</Txt>
                <Txt size="xs" weight="700" color={on ? t.colors.text : t.colors.textMuted}>{par(f.label)}</Txt>
              </Pressable>
            )
          })}
        </Card>

        {/* Chat wallpaper (default for all chats; a chat can override it from its ⋮ menu) */}
        <Txt weight="700" muted size="sm" style={{ marginTop: t.spacing.sm }}>{w('wallpaper.title').toUpperCase()}</Txt>
        <Card style={{ gap: t.spacing.md }}>
          <Pressable onPress={() => router.push('/wallpaper' as never)} style={({ pressed }) => pressed && { opacity: 0.85 }}>
            <WallpaperPreview wallpaper={wallpaper} height={180} inText={tr('appearance.sampleIn')} outText={tr('appearance.sampleOut')} />
          </Pressable>
          <Row>
            <View style={{ flex: 1 }}>
              <Txt weight="600">{w('wallpaper.allChats')}</Txt>
              <Txt size="sm" muted>{w('wallpaper.settingsHint')}</Txt>
            </View>
            <Pressable onPress={() => router.push('/wallpaper' as never)} style={({ pressed }) => [{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, backgroundColor: FEATURE.chats }, pressed && { opacity: 0.8 }]}>
              <Txt weight="700" color="#fff">{w('wallpaper.change')}</Txt>
            </Pressable>
          </Row>
        </Card>
      </ScrollView>
    </Screen>
  )
}
