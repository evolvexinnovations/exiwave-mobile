import { useEffect, useState } from 'react'
import { View, ScrollView, Pressable } from 'react-native'
import { useRouter } from 'expo-router'
import { LinearGradient } from 'expo-linear-gradient'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header } from '../../ui/components'
import { PhotoAvatar } from '../../ui/PhotoAvatar'
import { AppVersionCard } from '../../ui/AppVersionCard'
import { MadeInIndiaStrip } from '../../ui/MadeInIndia'
import { versionLine } from '../../core/version/versionLabel'
import { APP_CONFIG } from '../../core/config'
import { lastCrash, shareCrash, clearCrash, type CrashReport } from '../../core/crash'
import { useTheme } from '../../ui/theme'
import { useMe } from '../../hooks/useMe'
import { useAuthStore } from '../../core/auth/authStore'
import { useT } from '../../core/i18n'
import { useSettingsHubT } from '../../core/i18n/extra/settingsHub'
import { SETTINGS_SECTIONS } from '../../features/settings/SettingsSections'
import { VerifiedMark, BADGE_SIZE } from '../../features/verified/VerifiedBadge'
import { usePhotoUi } from '../../features/contacts/ProfilePhoto'
import { useProfile1215T } from '../../core/i18n/extra/profile1215'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

/**
 * Settings → Settings (2 Dec): profile, then the categories as one card like the Settings tab — tile, title,
 * one-line summary. Each category opens settings/section.tsx with its rows. Nothing was removed in the split.
 */
export default function Settings() {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const tr = useT()
  const sh = useSettingsHubT()
  const pf = useProfile1215T()
  const me = useMe()
  const userId = useAuthStore((s) => s.userId) ?? 'me'
  const [crash, setCrash] = useState<CrashReport | null>(null)
  useEffect(() => { void lastCrash().then(setCrash) }, [])

  return (
    <Screen>
      <Header title={tr('settings.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, paddingTop: 4, gap: t.spacing.md, paddingBottom: 40 }}>
        {/* Profile header — tap to edit (photo, name, about) */}
        <Pressable onPress={() => router.push('/settings/profile')} accessibilityRole="button">
          <Card>
            <Row gap={14}>
              {/* 15 Dec (owner): tapping my photo shows it full screen (like anyone else's); the rest opens Edit profile. */}
              <Pressable onPress={() => usePhotoUi.getState().openFull({ kind: 'direct', id: userId, name: me.data?.displayName || tr('common.you') })}
                accessibilityRole="imagebutton" accessibilityLabel={pf('pf15.viewPhoto')} hitSlop={4}>
                <PhotoAvatar name={me.data?.displayName || '?'} id={userId} size={60} avatarUpdatedAt={me.data?.avatarUpdatedAt} />
              </Pressable>
              <View style={{ flex: 1 }}>
                <Row gap={5}><Txt weight="800" size="lg" numberOfLines={1} style={{ flexShrink: 1 }}>{me.data?.displayName || tr('settings.yourName')}</Txt><VerifiedMark userId={userId} size={BADGE_SIZE.header} /></Row>
                {/* 22 Dec (owner mockup): your About under your name, like WhatsApp; the number only when there's no About. */}
                {me.data?.about?.trim() ? <Txt muted size="sm" numberOfLines={1}>{me.data.about.trim()}</Txt> : !!me.data?.phoneNumber && <Txt muted size="sm">{me.data.phoneNumber}</Txt>}
              </View>
              <Ionicons name="chevron-forward" size={20} color={t.colors.textFaint} />
            </Row>
          </Card>
        </Pressable>

        {/* 22 Dec (owner mockup): the app version right under the profile card. */}
        <AppVersionCard />

        {crash && (
          <Pressable onPress={() => { void shareCrash(crash); void clearCrash(); setCrash(null) }} accessibilityRole="button">
            <Card><Row><Ionicons name="bug" size={20} color={t.colors.danger} /><Txt weight="600" style={{ flex: 1 }}>{tr('settings.shareCrash')}</Txt><Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} /></Row></Card>
          </Pressable>
        )}

        <View style={{ borderRadius: 20, backgroundColor: t.colors.glassCard, borderWidth: 1, borderColor: t.colors.glassBorder, overflow: 'hidden' }}>
          {SETTINGS_SECTIONS.map((s, i) => (
            <View key={s.id}>
              {i > 0 && <View style={{ height: 1, marginLeft: t.spacing.md + 42 + 14, backgroundColor: t.colors.border }} />}
              <Pressable onPress={() => router.push({ pathname: '/settings/section', params: { s: s.id } } as never)} accessibilityRole="button" accessibilityLabel={`${sh(s.title)}, ${sh(s.sub)}`}
                style={({ pressed }) => [{ paddingHorizontal: t.spacing.md, minHeight: 66, justifyContent: 'center', paddingVertical: 12 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                <Row gap={14}>
                  <LinearGradient colors={[s.color, `${s.color}AA`]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name={s.icon} size={21} color="#fff" />
                  </LinearGradient>
                  <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                    <Txt weight="700" numberOfLines={1}>{sh(s.title)}</Txt>
                    <Txt size="sm" muted numberOfLines={1}>{sh(s.sub)}</Txt>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
                </Row>
              </Pressable>
            </View>
          ))}
        </View>

        <Txt faint size="xs" style={{ textAlign: 'center' }}>{tr('settings.footer')}</Txt>
        <Txt faint size="xs" style={{ textAlign: 'center' }} selectable>{versionLine(APP_CONFIG.appVersion, APP_CONFIG.buildTime)}</Txt>
      </ScrollView>
      {/* 29 Dec (tester row 60): the branding is the screen's footer, just above the system navigation bar. */}
      <View style={{ paddingTop: 8, paddingBottom: Math.max(insets.bottom, 10) }}>
        <MadeInIndiaStrip color={t.colors.text} faint={t.colors.textMuted} />
      </View>
    </Screen>
  )
}
