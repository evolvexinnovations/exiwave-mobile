import { View, ScrollView, Pressable } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Divider } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { useAppPrefs, LANGUAGES } from '../../core/prefs/appPrefs'
import { useT } from '../../core/i18n'

export default function LanguageSettings() {
  const t = useTheme()
  const router = useRouter()
  const tr = useT()
  const language = useAppPrefs((s) => s.language)
  const setLanguage = useAppPrefs((s) => s.setLanguage)

  return (
    <Screen>
      <Header title={tr('settings.language')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }}>
        <Txt muted size="sm">{tr('lang.hint')}</Txt>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {LANGUAGES.map((l, i) => (
            <View key={l.code}>
              {i > 0 && <Divider />}
              <Pressable onPress={() => setLanguage(l.code)} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                <Row gap={12}>
                  <View style={{ flex: 1 }}>
                    <Txt weight="600" size="lg">{l.label}</Txt>
                    {l.english !== l.label && <Txt size="sm" muted>{l.english}</Txt>}
                  </View>
                  {language === l.code
                    ? <Ionicons name="checkmark-circle" size={24} color={FEATURE.chats} />
                    : <Ionicons name="ellipse-outline" size={24} color={t.colors.textFaint} />}
                </Row>
              </Pressable>
            </View>
          ))}
        </Card>
      </ScrollView>
    </Screen>
  )
}
