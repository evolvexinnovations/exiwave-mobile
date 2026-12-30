import { useEffect, useState } from 'react'
import { View, ScrollView, Pressable, Alert, ActivityIndicator } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Header, Card, Button, Row, Avatar, Divider } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useMe } from '../../hooks/useMe'
import { useAuthStore } from '../../core/auth/authStore'
import { listAccounts, updateAccountInfo, MAX_ACCOUNTS, type SavedAccount } from '../../core/auth/accounts'
import { switchToAccount, beginAddAccount } from '../../core/auth/session'
import { useMessageStore } from '../../features/chat/messageStore'
import { useParT } from '../../core/i18n/extra/parity'
import { useT } from '../../core/i18n'
import { AppVersionCard } from '../../ui/AppVersionCard'

/** Settings → Accounts: up to two accounts on this phone; switch without signing out. */
export default function Accounts() {
  const t = useTheme()
  const par = useParT()
  const tr = useT()
  const router = useRouter()
  const me = useMe()
  const myId = useAuthStore((s) => s.userId)
  const [list, setList] = useState<SavedAccount[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    void (async () => {
      // The open account's current name and number from the server (the number changes with Change number).
      if (myId && (me.data?.displayName || me.data?.phoneNumber)) await updateAccountInfo(myId, { name: me.data?.displayName, phone: me.data?.phoneNumber ?? undefined })
      const l = await listAccounts()
      if (alive) setList(l)
    })()
    return () => { alive = false }
  }, [myId, me.data?.displayName, me.data?.phoneNumber])

  async function switchTo(a: SavedAccount) {
    setBusy(a.userId)
    try {
      const ok = await switchToAccount(a.userId, a.name || a.phone)
      if (!ok) { Alert.alert(par('par.acc.signInAgain', { phone: a.phone })); router.replace('/onboarding/welcome'); return }
      await useMessageStore.getState().hydrate().catch(() => {})
      void useMessageStore.getState().sync().catch(() => {})
      router.replace('/(tabs)')
    } finally { setBusy(null) }
  }
  function add() {
    Alert.alert(par('par.acc.add'), par('par.acc.addHint'), [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: par('par.acc.continue'), onPress: async () => { setBusy('add'); try { await beginAddAccount(); router.replace('/onboarding/welcome') } finally { setBusy(null) } } }
    ])
  }

  return (
    <Screen>
      <Header title={par('par.acc.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.lg }}>
        <Txt size="sm" muted>{par('par.acc.intro')}</Txt>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {!list ? <ActivityIndicator style={{ margin: 20 }} color={t.colors.primary} /> : list.map((a, i) => {
            const active = a.userId === myId
            return (
              <View key={a.userId}>
                {i > 0 && <Divider />}
                <Pressable disabled={active || !!busy} onPress={() => void switchTo(a)} accessibilityRole="button" style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                  <Row>
                    <Avatar name={a.name || a.phone} id={a.userId} size={44} />
                    <View style={{ flex: 1 }}>
                      <Txt weight="700">{a.name || a.phone}</Txt>
                      <Txt size="sm" muted>{a.phone}</Txt>
                    </View>
                    {busy === a.userId ? <ActivityIndicator color={t.colors.primary} />
                      : active ? <Ionicons name="checkmark-circle" size={22} color={t.colors.primary} />
                      : <Txt size="sm" weight="700" color={t.colors.primary}>{par('par.acc.switch')}</Txt>}
                  </Row>
                </Pressable>
              </View>
            )
          })}
        </Card>
        {list && list.length < MAX_ACCOUNTS && <Button title={par('par.acc.add')} icon="person-add-outline" variant="secondary" loading={busy === 'add'} onPress={add} />}
        <Txt size="xs" faint>{par('par.acc.note')}</Txt>
        <AppVersionCard />
      </ScrollView>
    </Screen>
  )
}
