import { View, ScrollView, Pressable, ActivityIndicator } from 'react-native'
import { useRouter } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Divider } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { usersApi } from '../../modules/users'
import { useMe } from '../../hooks/useMe'
import type { PhotoVisibility } from '../../modules/types'
import { useT, type StringKey } from '../../core/i18n'

const OPTIONS: { value: PhotoVisibility; label: StringKey; hint: StringKey }[] = [
  { value: 'EVERYONE', label: 'privacy.photo.everyone', hint: 'photo.everyoneHint' },
  { value: 'CONTACTS', label: 'privacy.photo.contacts', hint: 'photo.contactsHint' },
  { value: 'NOBODY', label: 'privacy.photo.nobody', hint: 'photo.nobodyHint' }
]

export default function ProfilePhotoPrivacy() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const qc = useQueryClient()
  const me = useMe()
  const current = me.data?.photoVisibility ?? 'EVERYONE'
  const [saving, setSaving] = useState<PhotoVisibility | null>(null)

  async function choose(value: PhotoVisibility) {
    if (value === current || saving) return
    setSaving(value)
    try { await usersApi.updateProfile({ photoVisibility: value }); await qc.invalidateQueries({ queryKey: ['me'] }) }
    finally { setSaving(null) }
  }

  return (
    <Screen>
      <Header title={tr('photo.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }}>
        <Txt muted size="sm">{tr('photo.intro')}</Txt>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {OPTIONS.map((o, i) => (
            <View key={o.value}>
              {i > 0 && <Divider />}
              <Pressable onPress={() => choose(o.value)} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                <Row gap={12}>
                  <View style={{ flex: 1 }}>
                    <Txt weight="600">{tr(o.label)}</Txt>
                    <Txt size="sm" muted style={{ marginTop: 2 }}>{tr(o.hint)}</Txt>
                  </View>
                  {saving === o.value
                    ? <ActivityIndicator size="small" color={FEATURE.chats} />
                    : current === o.value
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
