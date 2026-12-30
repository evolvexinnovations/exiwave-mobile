import { View, ScrollView, Pressable, Alert } from 'react-native'
import { AppVersionCard } from '../../ui/AppVersionCard'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { Screen, Txt, Row, Card, Divider, SettingTile } from '../../ui/components'
import { PhotoAvatar } from '../../ui/PhotoAvatar'
import { useTheme, FEATURE, BRAND } from '../../ui/theme'
import { useMe } from '../../hooks/useMe'
import { useAuthStore } from '../../core/auth/authStore'
import { useExiAvailable } from '../../features/exi/useExiAvailable'
import { logout } from '../../core/auth/session'
import { useT, type StringKey } from '../../core/i18n'
import { MORE_MENU, type MoreMenuId } from '../../features/moreMenu/moreMenu'

/**
 * Built at render time so the icon colours follow the colour style chosen in Appearance.
 * Order and contents (tester rows 118–120, 23 Nov) live in features/moreMenu/moreMenu.ts.
 */
const COLOR: Record<MoreMenuId, () => string> = {
  privacy: () => FEATURE.chats, notifications: () => '#F59E0B', lists: () => FEATURE.calls, themes: () => '#C084FC',
  memory: () => FEATURE.exi, devices: () => BRAND.blue, settings: () => '#6B7399'
}
// 30 Dec (owner): "@exi Memory" (what Exi can do) only for people who have Exi.
const items = (exiOn: boolean) => MORE_MENU.filter((m) => exiOn || m.id !== 'memory').map((m) => ({ ...m, icon: m.icon as keyof typeof Ionicons.glyphMap, label: m.label as StringKey, sub: m.sub as StringKey, color: COLOR[m.id]() }))

export default function MoreScreen() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const me = useMe()
  const userId = useAuthStore((s) => s.userId) ?? 'me'
  const exiOn = useExiAvailable().shown

  return (
    <Screen glow>
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, paddingTop: t.spacing.sm, gap: t.spacing.md, paddingBottom: 40 }}>
        <Row gap={10} style={{ marginBottom: 2 }}>
          {/* 17 Dec (tester TC22): Settings is a bottom tab again, so no back arrow. */}
          <Ionicons name="settings" size={30} color={t.colors.primary} />
          <Txt size="xxl" weight="800" style={{ letterSpacing: -0.5 }}>{tr('settings.title')}</Txt>
        </Row>
        {/* Profile — glowing glass card */}
        <Pressable onPress={() => router.push('/settings/profile')} style={({ pressed }) => pressed && { opacity: 0.85 }}>
          <LinearGradient colors={[`rgba(${BRAND.accentRgb},0.55)`, `rgba(${BRAND.blueRgb},0.25)`]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 22, padding: 1.2 }}>
            <View style={{ borderRadius: 21, backgroundColor: t.colors.surface, padding: 16 }}>
              <Row gap={14}>
                <PhotoAvatar name={me.data?.displayName ?? '?'} id={userId} size={60} avatarUpdatedAt={me.data?.avatarUpdatedAt} />
                <View style={{ flex: 1 }}>
                  <Txt size="xl" weight="800" numberOfLines={1}>{me.data?.displayName ?? tr('common.you')}</Txt>
                  <Txt muted numberOfLines={1}>{me.data?.about || tr('more.tapEdit')}</Txt>
                </View>
                <Ionicons name="chevron-forward" size={20} color={t.colors.textFaint} />
              </Row>
            </View>
          </LinearGradient>
        </Pressable>
        <AppVersionCard />

        {/* One card, six rows: same height, icon tile, text column and chevron on every row. */}
        <View style={{ borderRadius: 20, backgroundColor: t.colors.glassCard, borderWidth: 1, borderColor: t.colors.glassBorder, overflow: 'hidden' }}>
          {items(exiOn).map((item, i) => (
            <View key={item.id}>
              {i > 0 && <View style={{ marginLeft: t.spacing.md + 42 + 14 }}><Divider /></View>}
              <Pressable onPress={() => router.push(item.route as never)} accessibilityRole="button" accessibilityLabel={tr(item.label)}
                style={({ pressed }) => [{ paddingHorizontal: t.spacing.md, minHeight: 66, justifyContent: 'center', paddingVertical: 12 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                <Row gap={14}>
                  {/* 29 Dec (tester rows 34-35): one purple for every Settings icon, light and dark. */}
                  <SettingTile icon={item.icon} size={42} iconSize={21} />
                  <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                    <Txt weight="700" numberOfLines={1}>{tr(item.label)}</Txt>
                    <Txt size="sm" muted numberOfLines={1}>{tr(item.sub)}</Txt>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
                </Row>
              </Pressable>
            </View>
          ))}
        </View>

        <Pressable onPress={() => Alert.alert(tr('more.signOut'), tr('more.signOutConfirm'), [{ text: tr('common.cancel'), style: 'cancel' }, { text: tr('more.signOut'), style: 'destructive', onPress: () => { void logout().then(() => { if (useAuthStore.getState().status === 'signedIn') router.replace('/(tabs)') }) } }])}>
          <Card><Row><Ionicons name="log-out-outline" size={20} color={t.colors.danger} /><Txt color={t.colors.danger} weight="600" style={{ flex: 1 }}>{tr('more.signOut')}</Txt></Row></Card>
        </Pressable>
        <Txt faint size="xs" style={{ textAlign: 'center' }}>{tr('more.tagline')}</Txt>
      </ScrollView>
    </Screen>
  )
}
