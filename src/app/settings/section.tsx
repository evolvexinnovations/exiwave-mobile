import { View, ScrollView } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Screen, Header } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useSettingsHubT } from '../../core/i18n/extra/settingsHub'
import { SETTINGS_SECTIONS, SectionBody, isSettingsSection } from '../../features/settings/SettingsSections'

/** One Settings category (General, Chats & media, Account, Backup & storage, Help & legal). */
export default function SettingsSection() {
  const t = useTheme()
  const router = useRouter()
  const sh = useSettingsHubT()
  const { s } = useLocalSearchParams<{ s?: string }>()
  const id = isSettingsSection(s) ? s : 'general'
  const meta = SETTINGS_SECTIONS.find((x) => x.id === id)!
  return (
    <Screen>
      <Header title={sh(meta.title)} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, paddingTop: 4, paddingBottom: 40 }}>
        <View style={{ borderRadius: 20, backgroundColor: t.colors.glassCard, borderWidth: 1, borderColor: t.colors.glassBorder, overflow: 'hidden' }}>
          <SectionBody id={id} />
        </View>
      </ScrollView>
    </Screen>
  )
}
