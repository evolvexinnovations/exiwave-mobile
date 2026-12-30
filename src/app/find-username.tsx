import { useState } from 'react'
import { View, ScrollView } from 'react-native'
import { useRouter } from 'expo-router'
import { Screen, Txt, Header, Card, Button, Field, Row, Avatar, IconButton } from '../ui/components'
import { useTheme } from '../ui/theme'
import { useFreshAvatarUri } from '../features/contacts/avatarFresh'
import { usernameApi, type UsernameProfile } from '../modules/round5'
import { normalizeUsername, usernameIssue } from '../features/chat/formatting'
import { errorMessage } from '../shared/errors'
import { useParT } from '../core/i18n/extra/parity'
import { VerifiedMark, BADGE_SIZE } from '../features/verified/VerifiedBadge'

/** New chat → Find by username: message someone by their @username; their number stays hidden. */
export default function FindUsername() {
  const t = useTheme()
  const par = useParT()
  const router = useRouter()
  const [q, setQ] = useState('')
  const [found, setFound] = useState<UsernameProfile | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const u = normalizeUsername(q)
  const avatar = useFreshAvatarUri(found?.id, found?.avatarUpdatedAt)

  const openChat = (id: string) => router.replace({ pathname: '/chat/[id]', params: { id, kind: 'direct' } })

  async function search() {
    setBusy(true); setErr(null); setFound(null)
    try { setFound(await usernameApi.find(u)) } catch (e) { setErr(errorMessage(e, par('par.un.notFound'))) } finally { setBusy(false) }
  }

  return (
    <Screen>
      <Header title={par('par.un.find')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.lg }} keyboardShouldPersistTaps="handled">
        <Txt size="sm" muted>{par('par.un.findHint')}</Txt>
        <Field placeholder="@username" value={q} onChangeText={(v) => { setQ(v); setErr(null) }} autoCapitalize="none" autoCorrect={false} autoFocus returnKeyType="search" onSubmitEditing={() => { if (!usernameIssue(u)) void search() }} />
        <Button title={par('par.un.search')} onPress={search} loading={busy} disabled={!u || !!usernameIssue(u)} />
        {err && <Txt size="sm" color={t.colors.danger}>{err}</Txt>}
        {found && (
          // QA 30/31: only the photo, name, @username and a small message icon; tapping the card opens the chat too.
          <Card onPress={() => openChat(found.id)}>
            <Row>
              <Avatar name={found.displayName || found.username} id={found.id} uri={avatar ?? undefined} size={48} />
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><Txt weight="800" size="lg" numberOfLines={1} style={{ flexShrink: 1 }}>{found.displayName || `@${found.username}`}</Txt><VerifiedMark userId={found.id} size={BADGE_SIZE.header} /></View>
                <Txt size="sm" color={t.colors.primary} numberOfLines={1}>@{found.username}</Txt>
              </View>
              <IconButton name="chatbubble-outline" size={20} color={t.colors.primary} bg={t.colors.accentSoft} label={par('par.un.message')} onPress={() => openChat(found.id)} />
            </Row>
          </Card>
        )}
      </ScrollView>
    </Screen>
  )
}
