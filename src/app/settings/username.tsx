import { useState } from 'react'
import { View, ScrollView, Share } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Header, Card, Button } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useUsernameEdit, UsernameField } from '../../features/profile/usernameEdit'
import { errorMessage } from '../../shared/errors'
import { useParT } from '../../core/i18n/extra/parity'

/** Settings → Profile → Username (WhatsApp): people can find and message you by @username without your number. */
export default function UsernameSettings() {
  const t = useTheme()
  const par = useParT()
  const router = useRouter()
  const edit = useUsernameEdit()
  const { u, current } = edit
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  async function save() {
    setBusy(true); setNote(null)
    try {
      await edit.save()
      setNote({ ok: true, text: par(u ? 'par.un.saved' : 'par.un.removed') })
    } catch (e) { setNote({ ok: false, text: errorMessage(e) }) } finally { setBusy(false) }
  }
  const canSave = edit.canSave

  return (
    <Screen>
      <Header title={par('par.un.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.lg }} keyboardShouldPersistTaps="handled">
        <View style={{ alignItems: 'center', gap: 8 }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="at" size={36} color={t.colors.primary} /></View>
          <Txt muted size="sm" style={{ textAlign: 'center' }}>{par('par.un.intro')}</Txt>
        </View>
        <UsernameField edit={edit} />
        {note && <Txt size="sm" color={note.ok ? t.colors.primary : t.colors.danger}>{note.text}</Txt>}
        <Button title={par(u || !current ? 'par.un.save' : 'par.un.remove')} onPress={save} loading={busy} disabled={!canSave} />
        {!!current && (
          <Card>
            <Txt weight="700">@{current}</Txt>
            <Txt size="sm" muted style={{ marginTop: 4 }}>{par('par.un.shareHint')}</Txt>
            <Button title={par('par.un.share')} variant="secondary" icon="share-social-outline" style={{ marginTop: 10 }} onPress={() => { void Share.share({ message: par('par.un.shareText', { u: current }) }) }} />
          </Card>
        )}
        <Txt size="xs" faint>{par('par.un.rules')}</Txt>
      </ScrollView>
    </Screen>
  )
}
