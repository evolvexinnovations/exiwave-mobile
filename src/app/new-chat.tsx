import { useMemo, useState } from 'react'
import { PeerAvatar } from '../ui/PhotoAvatar'
import { View, SectionList, Pressable, TextInput, RefreshControl, ActivityIndicator, Share } from 'react-native'
import { useRouter, useLocalSearchParams } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { Screen, Txt, Row, Header, Divider, Button } from '../ui/components'
import { useTheme, FEATURE } from '../ui/theme'
import { useMe } from '../hooks/useMe'
import { useAuthStore } from '../core/auth/authStore'
import { useR8T } from '../core/i18n/extra/round8chat'
import { selfChatLabel } from '../features/chat/round8Model'
import { Ionicons } from '@expo/vector-icons'
import { useT } from '../core/i18n'
import { useBizT } from '../core/i18n/extra/business'
import { useBusinessesOn } from '../features/appFeatures/appFeatures'
import { useParT } from '../core/i18n/extra/parity'
import { useRListT } from '../core/i18n/extra/r1116List'
import { contactsApi } from '../modules/contacts'
import { APP_CONFIG } from '../core/config'
import { matchesQuery } from '../shared/contactSearch'
import { usePeople } from '../features/contacts/discovery'
import { isOwnNumber } from '../features/contacts/contactInfoModel'
import { useRConT } from '../core/i18n/extra/r1123Contacts'
import { toE164 } from '../shared/phone'
import { useDisplayName } from '../features/chat/names'
import type { InvitePerson, OnPerson } from '../features/home/listModel'
import { VerifiedMark, BADGE_SIZE } from '../features/verified/VerifiedBadge'

type Section = { key: 'on' | 'invite'; title: string; data: (OnPerson | InvitePerson)[] }

/**
 * New chat, WhatsApp-style: ONE scrolling list — the options (New group, Find from your phone, Find by
 * username, Message a business, Message yourself) scroll away with the contacts below them. Every phone
 * contact is listed: people on ExiWave with Message, everyone else with Invite. (Before, the options sat
 * in a fixed block above a list that only showed ExiWave contacts, so on small phones the list had no
 * room to scroll and most people were missing.)
 */
export default function NewChat() {
  const t = useTheme()
  const tr = useT()
  const biz = useBizT()
  // 28 Dec (tester row 27): New call (opened from Calls) has no business option.
  const { from } = useLocalSearchParams<{ from?: string }>()
  const bizOn = useBusinessesOn() && from !== 'calls'   // 13 Dec: hidden while the "Businesses in the app" switch is off
  const par = useParT()
  const rl = useRListT()
  const rc = useRConT()
  const router = useRouter()
  const qc = useQueryClient()
  const r8 = useR8T()
  const myId = useAuthStore((s) => s.userId)
  const me = useMe()
  const myName = selfChatLabel(me.data?.displayName, r8('r8.self.you'))
  const people = usePeople()
  const [query, setQuery] = useState('')

  const myPhone = me.data?.phoneNumber ?? null
  const ownMatch = isOwnNumber(query, myPhone, (x) => toE164(x))
  const sections: Section[] = useMemo(() => {
    const on = people.on.filter((p) => matchesQuery(query, p.name, p.phone))
    // Your own number (saved in your own phone book) is you, not someone to invite.
    const invite = people.invite.filter((p) => matchesQuery(query, p.name, p.phone) && !(myPhone && toE164(p.phone) === toE164(myPhone)))
    const out: Section[] = []
    if (on.length) out.push({ key: 'on', title: `${rl('rlist.nc.onExi')} · ${on.length}`, data: on })
    if (invite.length) out.push({ key: 'invite', title: `${rl('rlist.nc.invite')} · ${invite.length}`, data: invite })
    return out
  }, [people.on, people.invite, query, rl, myPhone])

  async function openChat(p: OnPerson) {
    // Someone from the phone book: add them to ExiWave contacts under the saved name (best effort).
    if (!p.isContact) { try { await contactsApi.add(p.userId, p.name && p.name !== p.phone ? p.name : undefined) } catch { /* already a contact / offline */ } void qc.invalidateQueries({ queryKey: ['contacts'] }) }
    router.replace({ pathname: '/chat/[id]', params: { id: p.userId, kind: 'direct' } })
  }
  function invite(p: InvitePerson) {
    const first = p.name && p.name !== p.phone && !p.name.startsWith('+') ? ` ${p.name.split(' ')[0]}` : ''
    void Share.share({ message: rl('rlist.nc.inviteText').replace('{name}', first).replace('{url}', APP_CONFIG.inviteUrl) }).catch(() => {})
  }

  const option = (icon: keyof typeof Ionicons.glyphMap, bg: string, label: string, color: string, hint: string | null, onPress: () => void) => (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ paddingHorizontal: t.spacing.lg }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Row style={{ paddingVertical: t.spacing.md }}>
        <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={22} color="#fff" />
        </View>
        <View style={{ flex: 1 }}>
          <Txt weight="700" color={color} numberOfLines={1}>{label}</Txt>
          {!!hint && <Txt size="sm" muted numberOfLines={2}>{hint}</Txt>}
        </View>
      </Row>
    </Pressable>
  )

  const header = (
    <View collapsable={false}>
      <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, borderRadius: 22, paddingHorizontal: 14, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border }}>
          <Ionicons name="search" size={18} color={t.colors.textFaint} />
          <TextInput value={query} onChangeText={setQuery} placeholder={rl('rlist.nc.search')} placeholderTextColor={t.colors.textFaint}
            autoCorrect={false} autoCapitalize="none" returnKeyType="search" accessibilityLabel={rl('rlist.nc.search')}
            style={{ flex: 1, minWidth: 0, color: t.colors.text, fontSize: 16, paddingVertical: 0 }} />
          {!!query && <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityRole="button"><Ionicons name="close-circle" size={18} color={t.colors.textFaint} /></Pressable>}
        </View>
      </View>
      {/* Searching your own number finds YOU (Message yourself), never "Invite" (row 24). */}
      {!!query && ownMatch && !!myId && (
        <Pressable onPress={() => router.replace({ pathname: '/chat/[id]', params: { id: myId, kind: 'direct' } })} accessibilityRole="button"
          style={({ pressed }) => [{ paddingHorizontal: t.spacing.lg }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
          <Row style={{ paddingVertical: 8 }}>
            <PeerAvatar name={me.data?.displayName || r8('r8.self.you')} id={myId} size={48} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt weight="600" numberOfLines={1}>{myName}</Txt>
              <Txt size="sm" muted numberOfLines={1}>{rc('rcon.nc.yourNumber')}</Txt>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, height: 34, borderRadius: 17, backgroundColor: t.colors.accentSoft }}>
              <Ionicons name="chatbubble-ellipses" size={15} color={FEATURE.chats} />
              <Txt size="xs" weight="700" color={FEATURE.chats}>{rl('rlist.nc.message')}</Txt>
            </View>
          </Row>
        </Pressable>
      )}
      {!query && (
        <>
          {/* 23 Dec (tester row 9): no New Group here — groups are made from the Groups tab (⋮ → Create Group). */}
          {/* New contact (row 121): name + number, saved in ExiWave and in the phone's Contacts app. */}
          {option('person-add-outline', FEATURE.calls, rc('rcon.nc.newContact'), FEATURE.calls, rc('rcon.nc.newContactHint'), () => router.push({ pathname: '/contact/save', params: { mode: 'new' } }))}
          {option('person-add', FEATURE.chats, tr('newChat.findFromPhone'), FEATURE.chats, tr('newChat.findHint'), () => router.push('/find-contacts'))}
          {option('at', t.colors.primary, par('par.un.find'), t.colors.primary, par('par.un.findHint'), () => router.push('/find-username' as never))}
          {bizOn && option('storefront', '#0EA5E9', biz('biz.find'), '#0284C7', biz('biz.findHint'), () => router.push('/businesses' as never))}
          <Divider />
          {/* Message yourself (contract §3): notes, links and files to your other devices. */}
          {!!myId && (
            <Pressable onPress={() => router.replace({ pathname: '/chat/[id]', params: { id: myId, kind: 'direct' } })} style={({ pressed }) => [{ paddingHorizontal: t.spacing.lg }, pressed && { backgroundColor: t.colors.surfaceAlt }]} accessibilityRole="button">
              <Row style={{ paddingVertical: 8 }}>
                <PeerAvatar name={me.data?.displayName || r8('r8.self.you')} id={myId} size={48} />
                <View style={{ flex: 1 }}>
                  <Txt weight="600" numberOfLines={1}>{myName}</Txt>
                  <Txt size="sm" muted numberOfLines={1}>{r8('r8.self.hint')}</Txt>
                </View>
              </Row>
            </Pressable>
          )}
        </>
      )}
      {people.state === 'loading' && (
        <Row style={{ paddingHorizontal: t.spacing.lg, paddingVertical: t.spacing.md }} gap={10}>
          <ActivityIndicator size="small" color={t.colors.primary} />
          <Txt size="sm" muted>{rl('rlist.nc.loading')}</Txt>
        </Row>
      )}
      {people.state === 'error' && <Txt size="sm" muted style={{ paddingHorizontal: t.spacing.lg, paddingVertical: t.spacing.md }}>{rl('rlist.nc.failed')}</Txt>}
      {people.state === 'denied' && !query && (
        <View style={{ marginHorizontal: t.spacing.lg, marginVertical: t.spacing.sm, padding: t.spacing.md, borderRadius: 16, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border, gap: 8 }}>
          <Txt weight="700">{rl('rlist.nc.allowTitle')}</Txt>
          <Txt size="sm" muted>{rl('rlist.nc.allowBody')}</Txt>
          <Button title={rl('rlist.nc.allow')} variant="gradient" style={{ alignSelf: 'flex-start', paddingHorizontal: 20, height: 40 }} onPress={() => { void people.allow() }} />
        </View>
      )}
    </View>
  )

  return (
    <Screen>
      <Header title={tr('newChat.title')} onBack={() => router.back()}
        right={<Pressable onPress={() => { void people.reload('refresh') }} hitSlop={8} accessibilityRole="button" accessibilityLabel={rl('rlist.nc.refresh')}><Ionicons name="refresh" size={22} color={t.colors.text} /></Pressable>} />
      <SectionList
        style={{ flex: 1 }}
        sections={sections}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={header}
        refreshControl={<RefreshControl refreshing={people.refreshing} onRefresh={() => { void people.reload('refresh') }} tintColor={t.colors.primary} />}
        keyExtractor={(item) => (item.kind === 'on' ? `on:${item.userId}` : `inv:${item.phone}`)}
        renderSectionHeader={({ section }) => (
          <Txt muted weight="700" size="sm" style={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.lg, paddingBottom: t.spacing.sm }}>{section.title.toUpperCase()}</Txt>
        )}
        renderItem={({ item }) => item.kind === 'on'
          ? (
            <OnPersonRow item={item} onPress={() => { void openChat(item) }} />
          )
          : (
            <View style={{ paddingHorizontal: t.spacing.lg }}>
              <Row style={{ paddingVertical: 8 }}>
                <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: t.colors.surface, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="person-outline" size={22} color={t.colors.textFaint} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt weight="600" numberOfLines={1}>{item.name}</Txt>
                  <Txt size="sm" muted numberOfLines={1}>{item.saved ? `${item.phone} · ${rl('rlist.nc.savedInExi')}` : item.phone}</Txt>
                </View>
                <Button title={rl('rlist.nc.inviteBtn')} color={FEATURE.share} style={{ height: 34, paddingHorizontal: 14 }} onPress={() => invite(item)} />
              </Row>
            </View>
          )}
        ListEmptyComponent={query && people.state !== 'loading' && !ownMatch
          ? <Txt muted style={{ paddingHorizontal: t.spacing.lg, paddingVertical: t.spacing.xl, textAlign: 'center' }}>{rl('rlist.nc.noMatch')}</Txt>
          : null}
        ListFooterComponent={<View style={{ height: 24 }} />}
      />
    </Screen>
  )
}

/**
 * A person on ExiWave. An ExiWave contact with no saved name and no ExiWave name showed an empty row with a "?"
 * avatar at the top of New chat (phone, 1 Dec): the name is now looked up (saved name → phone book → number).
 */
function OnPersonRow({ item, onPress }: { item: OnPerson; onPress: () => void }) {
  const t = useTheme()
  const rl = useRListT()
  const looked = useDisplayName(item.name.trim() ? null : item.userId)
  const name = item.name.trim() || looked
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${rl('rlist.nc.message')} ${name}`}
      style={({ pressed }) => [{ paddingHorizontal: t.spacing.lg }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Row style={{ paddingVertical: 8 }}>
        <PeerAvatar name={name} id={item.userId} size={48} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Row gap={4}><Txt weight="600" numberOfLines={1} style={{ flexShrink: 1 }}>{name}</Txt><VerifiedMark userId={item.userId} size={BADGE_SIZE.list} /></Row>
          {!!item.phone && item.phone !== name && <Txt size="sm" muted numberOfLines={1}>{item.phone}</Txt>}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, height: 34, borderRadius: 17, backgroundColor: t.colors.accentSoft }}>
          <Ionicons name="chatbubble-ellipses" size={15} color={FEATURE.chats} />
          <Txt size="xs" weight="700" color={FEATURE.chats}>{rl('rlist.nc.message')}</Txt>
        </View>
      </Row>
    </Pressable>
  )
}
