import { View, ScrollView } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { Screen, Txt, Header } from '../../ui/components'
import { useTheme, BRAND } from '../../ui/theme'
import { useT } from '../../core/i18n'
import { usePrivacyRows, PrivacyRowsCard } from '../../features/privacy/privacyRows'

// 14 Dec (owner): "Privacy checkup" removed - it only repeated the settings.
// 15 Dec (owner): 6 categories instead of one long list - Chats, Groups, App lock, Two-step verification, Blocked
// contacts, Link preview. The rows themselves are in features/privacy/privacyRows.tsx.
export default function PrivacyHome() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const { categories } = usePrivacyRows()

  return (
    <Screen>
      <Header title={tr('privacy.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }}>
        <LinearGradient colors={BRAND.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: t.radius.lg, padding: t.spacing.lg, flexDirection: 'row', gap: 14, alignItems: 'center' }}>
          <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: 'rgba(255,255,255,0.25)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="shield-checkmark" size={24} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Txt weight="800" color="#fff" size="lg">{tr('privacy.inControl')}</Txt>
            <Txt color="rgba(255,255,255,0.9)" size="sm">{tr('privacy.inControlHint')}</Txt>
          </View>
        </LinearGradient>

        <PrivacyRowsCard rows={categories} />
        <Txt faint size="xs" style={{ textAlign: 'center', paddingHorizontal: 20 }}>{tr('privacy.footer')}</Txt>
      </ScrollView>
    </Screen>
  )
}
