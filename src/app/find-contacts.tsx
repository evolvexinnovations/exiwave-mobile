import { useCallback, useEffect, useMemo, useState } from 'react'
import { PeerAvatar } from '../ui/PhotoAvatar'
import { selfFirst, isMe } from '../features/contacts/selfRow'
import { r5Now } from '../core/i18n/extra/r1205'
import { useAuthStore } from '../core/auth/authStore'
import { View, SectionList, Pressable, Share, Linking, ActivityIndicator, TextInput, RefreshControl } from 'react-native'
import { useRouter } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import * as Contacts from 'expo-contacts/legacy'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Header, Empty, Button, IconButton } from '../ui/components'
import { useTheme, FEATURE } from '../ui/theme'
import { contactsApi } from '../modules/contacts'
import { matchPhoneContacts } from '../features/contacts/discovery'
import { useContacts } from '../hooks/useMe'
import { useUiT } from '../core/i18n/extra/ui'
import { matchesQuery } from '../shared/contactSearch'
import { APP_CONFIG } from '../core/config'
import { errorMessage } from '../shared/errors'
import { useT } from '../core/i18n'
import { queryClient } from '../core/query'
import { toE164 } from '../shared/phone'
import type { Me } from '../modules/types'
import { withSystemDialog } from '../features/security/systemDialogs'

function ownE164(): string | null {
  const p = queryClient.getQueryData<Me>(['me'])?.phoneNumber
  return p ? toE164(p) : null
}

type OnExiwave = { kind: 'on'; userId: string; exiName: string; localName: string; alreadyContact: boolean }
type Invitable = { kind: 'invite'; localName: string; e164: string }
type Section = { title: string; data: (OnExiwave | Invitable)[] }

export default function FindContacts() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const qc = useQueryClient()
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [sections, setSections] = useState<Section[]>([])
  const [query, setQuery] = useState('')
  const u = useUiT()
  const { byId: contactsById } = useContacts()
  // Search by saved name or by number (any format: "98480", "+91 98480…", "098480…").
  const shown = useMemo(() => sections
    .map((sec) => ({ ...sec, data: sec.data.filter((it) => matchesQuery(query, it.localName, it.kind === 'on' ? it.exiName : it.e164)) }))
    .filter((sec) => sec.data.length > 0), [sections, query])

  const [refreshing, setRefreshing] = useState(false)
  const load = useCallback(async (mode: 'open' | 'refresh' = 'open') => {
    if (mode === 'open') { setState('loading'); setError(null) } else setRefreshing(true)
    try {
      const { status } = await withSystemDialog(() => Contacts.requestPermissionsAsync())
      if (status !== 'granted') { setState('denied'); return }

      // Shared, incremental matching (also refreshes the saved names shown across the app). It only asks
      // the server about numbers not checked recently, so opening this screen no longer burns the daily
      // discovery quota and fails with "rate limited".
      // Own country first (a number saved without +91 must not be read as another country's), and
      // misses re-checked (someone who joined since must show Message, not Invite).
      const r = await matchPhoneContacts(mode)
      if (r === 'denied') { setState('denied'); return }
      const seen = new Set<string>()
      const on: OnExiwave[] = []
      for (const e of r.entries) {
        const userId = r.hits[e.digest]
        if (!userId || seen.has(userId)) continue
        seen.add(userId)
        on.push({ kind: 'on', userId, exiName: e.e164, localName: e.name || e.e164, alreadyContact: !!contactsById.get(userId) })
      }
      on.sort((x, y) => x.localName.localeCompare(y.localName))
      // My own number → "Me (You)", first (5 Dec).
      const meId = useAuthStore.getState().userId
      const onWithMe = selfFirst(on, meId, (r) => ({ ...r, localName: r5Now('r5.me.label'), alreadyContact: false, exiName: r5Now('r5.me.sub') }))
      on.splice(0, on.length, ...onWithMe)
      const invite: Invitable[] = r.entries
        // Your own number in your own phone book is you, not someone to invite (row 24).
        .filter((e) => !r.hits[e.digest] && e.e164 !== ownE164())
        .map((e) => ({ kind: 'invite' as const, localName: e.name || e.e164, e164: e.e164 }))
        .sort((x, y) => x.localName.localeCompare(y.localName))

      const next: Section[] = []
      if (on.length) next.push({ title: `${tr('home.search.onExiWave')} · ${on.length}`, data: on })
      if (invite.length) next.push({ title: `${tr('home.search.invite')} · ${invite.length}`, data: invite })
      setSections(next)
      setState('ready')
    } catch (e) {
      // Surface the real cause (API message, or the underlying JS/expo error) instead of a generic line.
      const raw = e instanceof Error ? e.message : String(e)
      if (mode === 'open') { setError(errorMessage(e, raw || tr('find.genericError'))); setState('error') }
    } finally { setRefreshing(false) }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- tr only changes with the app language
  }, [])

  // eslint-disable-next-line react-hooks/set-state-in-effect -- load() flips loading state on mount by design
  useEffect(() => { void load() }, [load])

  async function openChat(item: OnExiwave) {
    if (!isMe(item.userId, useAuthStore.getState().userId)) {
      try { await contactsApi.add(item.userId, item.localName) } catch { /* adding is best-effort */ }
    }
    qc.invalidateQueries({ queryKey: ['contacts'] })
    router.replace({ pathname: '/chat/[id]', params: { id: item.userId, kind: 'direct' } })
  }

  async function invite(item: Invitable) {
    const who = item.localName && !item.localName.startsWith('+') ? ` ${item.localName.split(' ')[0]}` : ''
    try {
      await Share.share({ message: `${tr('find.inviteHey')}${who}${tr('find.inviteBody')} ${APP_CONFIG.inviteUrl}` })
    } catch { /* user dismissed the share sheet */ }
  }

  if (state === 'loading') {
    return (
      <Screen>
        <Header title={tr('find.title')} onBack={() => router.back()} />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          <ActivityIndicator color={t.colors.primary} />
          <Txt muted>{tr('find.checking')}</Txt>
        </View>
      </Screen>
    )
  }

  if (state === 'denied') {
    return (
      <Screen>
        <Header title={tr('find.title')} onBack={() => router.back()} />
        <Empty icon="lock-closed-outline" title={tr('find.accessOff')}
          message={tr('find.accessOffHint')}
          action={<Button title={tr('common.openSettings')} variant="gradient" style={{ marginTop: 12, paddingHorizontal: 24 }} onPress={() => Linking.openSettings()} />} />
      </Screen>
    )
  }

  if (state === 'error') {
    return (
      <Screen>
        <Header title={tr('find.title')} onBack={() => router.back()} />
        <Empty icon="alert-circle-outline" title={tr('find.loadFail')} message={error ?? undefined}
          action={<Button title={tr('common.retry')} variant="gradient" style={{ marginTop: 12, paddingHorizontal: 24 }} onPress={() => void load()} />} />
      </Screen>
    )
  }

  return (
    <Screen>
      <Header title={tr('find.title')} subtitle={tr('find.subtitle')} onBack={() => router.back()} />
      <View style={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 46, borderRadius: 23, paddingHorizontal: 14, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border }}>
          <Ionicons name="search" size={18} color={t.colors.textFaint} />
          <TextInput value={query} onChangeText={setQuery} placeholder={u('ui.searchNameNumber')} placeholderTextColor={t.colors.textFaint}
            autoCorrect={false} autoCapitalize="none" returnKeyType="search" accessibilityLabel={u('ui.searchNameNumber')}
            style={{ flex: 1, color: t.colors.text, fontSize: 16, paddingVertical: 0 }} />
          {!!query && <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityRole="button" accessibilityLabel={u('ui.cancel')}><Ionicons name="close-circle" size={18} color={t.colors.textFaint} /></Pressable>}
        </View>
      </View>
      <SectionList
        sections={shown}
        style={{ flex: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { void load('refresh') }} tintColor={t.colors.primary} />}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(item, i) => (item.kind === 'on' ? `on:${item.userId}` : `inv:${item.e164}`) + i}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => (
          <Txt muted weight="700" size="sm" style={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.lg, paddingBottom: t.spacing.sm }}>
            {section.title.toUpperCase()}
          </Txt>
        )}
        renderItem={({ item }) => item.kind === 'on'
          ? (
            <Pressable onPress={() => openChat(item)} style={{ paddingHorizontal: t.spacing.lg }}>
              <Row style={{ paddingVertical: 8 }}>
                <PeerAvatar name={item.localName} id={item.userId} size={48} />
                <View style={{ flex: 1 }}>
                  <Txt weight="600" numberOfLines={1}>{item.localName}</Txt>
                  <Txt size="sm" muted numberOfLines={1}>{item.alreadyContact ? tr('find.alreadyContact') : item.exiName}</Txt>
                </View>
                <IconButton name="chatbubble-ellipses" color={FEATURE.chats} onPress={() => openChat(item)} />
              </Row>
            </Pressable>
          )
          : (
            <View style={{ paddingHorizontal: t.spacing.lg }}>
              <Row style={{ paddingVertical: 8 }}>
                <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: t.colors.surface, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="person-outline" size={22} color={t.colors.textFaint} />
                </View>
                <View style={{ flex: 1 }}>
                  <Txt weight="600" numberOfLines={1}>{item.localName}</Txt>
                  <Txt size="sm" muted numberOfLines={1}>{item.e164}</Txt>
                </View>
                <Button title={tr('common.invite')} color={FEATURE.share} style={{ height: 36, paddingHorizontal: 16 }} onPress={() => invite(item)} />
              </Row>
            </View>
          )}
        ListEmptyComponent={
          <View style={{ height: 420 }}>
            {query
              ? <Empty icon="search-outline" title={u('ui.noMatches')} />
              : <Empty icon="people-outline" title={tr('find.empty.title')} message={tr('find.empty.hint')} />}
          </View>
        }
      />
    </Screen>
  )
}
