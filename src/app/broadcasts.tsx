import { useState } from 'react'
import { FlatList, Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Header, Row, Empty, IconButton } from '../ui/components'
import { useTheme } from '../ui/theme'
import { useBroadcasts } from '../features/chat/broadcasts'
import { NewBroadcast } from '../features/chat/NewBroadcast'
import { useParT } from '../core/i18n/extra/parity'
import { shortDate } from '../shared/time'

/** Broadcast lists: create one from your contacts, then open it to send. */
export default function Broadcasts() {
  const t = useTheme()
  const par = useParT()
  const router = useRouter()
  const lists = useBroadcasts((s) => s.lists)
  const [creating, setCreating] = useState(false)
  return (
    <Screen>
      <Header title={par('par.bc.title')} onBack={() => router.back()} right={<IconButton name="add" onPress={() => setCreating(true)} />} />
      <Txt size="sm" muted style={{ paddingHorizontal: t.spacing.lg, paddingBottom: 8 }}>{par('par.bc.hint')}</Txt>
      <FlatList
        data={lists}
        keyExtractor={(l) => l.id}
        contentContainerStyle={lists.length === 0 ? { flex: 1 } : { paddingHorizontal: t.spacing.lg }}
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push({ pathname: '/broadcast/[id]', params: { id: item.id } } as never)} accessibilityRole="button" style={({ pressed }) => [{ paddingVertical: 12 }, pressed && { opacity: 0.6 }]}>
            <Row>
              <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="megaphone" size={22} color={t.colors.primary} /></View>
              <View style={{ flex: 1 }}>
                <Txt weight="700" numberOfLines={1}>{item.name}</Txt>
                <Txt size="sm" muted numberOfLines={1}>{par('par.bc.recipients', { n: item.userIds.length })}{item.sent.length ? ` · ${shortDate(item.sent[item.sent.length - 1].at)}` : ''}</Txt>
              </View>
            </Row>
          </Pressable>
        )}
        ListEmptyComponent={<Empty icon="megaphone-outline" title={par('par.bc.empty')} actionTitle={par('par.bc.new')} onAction={() => setCreating(true)} />}
      />
      <NewBroadcast visible={creating} onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); router.push({ pathname: '/broadcast/[id]', params: { id } } as never) }} />
    </Screen>
  )
}

