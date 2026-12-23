import { useState } from 'react'
import { View, Pressable, ScrollView, Alert, ActivityIndicator } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useQueryClient } from '@tanstack/react-query'
import { Screen, Txt, Header, Card, Divider, Row } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useMe } from '../../hooks/useMe'
import { privacyExtraApi } from '../../modules/parity'
import type { Visibility } from '../../modules/types'
import { errorMessage } from '../../shared/errors'
import { useParT } from '../../core/i18n/extra/parity'
import { useGuardT } from '../../core/i18n/extra/guard1204'

const OPTIONS: Visibility[] = ['EVERYONE', 'CONTACTS', 'NOBODY']

/** Privacy → Groups ("who can add me to groups"), Privacy → About ("who can see my About") or (4 Dec) Phone number. */
export default function VisibilityChoice() {
  const t = useTheme()
  const par = useParT()
  const g = useGuardT()
  const router = useRouter()
  const qc = useQueryClient()
  const { kind } = useLocalSearchParams<{ kind: 'groups' | 'about' | 'phone' }>()
  const me = useMe()
  const field = kind === 'about' ? 'aboutVisibility' : kind === 'phone' ? 'phoneVisibility' : 'groupAddVisibility'
  const title = kind === 'phone' ? g('pv.phone') : par(kind === 'about' ? 'par.priv.about' : 'par.priv.groups')
  const hint = kind === 'phone' ? g('pv.phoneHint') : par(kind === 'about' ? 'par.priv.aboutHint' : 'par.priv.groupsHint')
  const current: Visibility = (me.data?.[field] as Visibility | undefined) ?? 'EVERYONE'
  const [saving, setSaving] = useState<Visibility | null>(null)

  async function choose(v: Visibility) {
    if (v === current || saving) return
    setSaving(v)
    try { const next = await privacyExtraApi.update({ [field]: v }); qc.setQueryData(['me'], next) }
    catch (e) { Alert.alert(title, errorMessage(e)) }
    finally { setSaving(null) }
  }

  return (
    <Screen>
      <Header title={title} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }}>
        <Txt muted size="sm">{hint}</Txt>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {OPTIONS.map((o, i) => (
            <View key={o}>
              {i > 0 && <Divider />}
              <Pressable onPress={() => { void choose(o) }} accessibilityRole="radio" accessibilityState={{ checked: current === o }} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                <Row>
                  <Txt weight="600" style={{ flex: 1 }}>{par(`par.vis.${o}` as const)}</Txt>
                  {saving === o ? <ActivityIndicator color={t.colors.primary} /> : <Ionicons name={current === o ? 'radio-button-on' : 'radio-button-off'} size={22} color={current === o ? t.colors.primary : t.colors.textFaint} />}
                </Row>
              </Pressable>
            </View>
          ))}
        </Card>
      </ScrollView>
    </Screen>
  )
}
