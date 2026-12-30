import { useEffect, useMemo, useRef, useState } from 'react'
import { useMessageStore } from '../../features/chat/messageStore'
import { optionsAlert } from '../../ui/OptionsAlert'
import { View, FlatList, Pressable, Alert, ActivityIndicator, TextInput, Linking, ScrollView, Image } from 'react-native'
import { Modal } from '../../ui/SheetModal'
import { useLocalSearchParams, useRouter, type Href } from 'expo-router'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import * as ImagePicker from 'expo-image-picker'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Screen, Txt, Row, Button, IconButton, Empty, Loader } from '../../ui/components'
import { PeerAvatar } from '../../ui/PhotoAvatar'
import { useTheme } from '../../ui/theme'
import { useKeyboardInset } from '../../ui/keyboard'
import { PhotoCropper, type CroppedPhoto } from '../../ui/PhotoCropper'
import { ImagePreview } from '../../ui/ImagePreview'
import { circlesApi } from '../../modules/circles'
import { announcementsApi } from '../../modules/round6'
import { groupsApi } from '../../modules/groups'
import { realtime } from '../../core/realtime/ws'
import { PeoplePicker } from '../../features/contacts/PeoplePicker'
import { useContacts } from '../../hooks/useMe'
import { useAuthStore } from '../../core/auth/authStore'
import { useDisplayName } from '../../features/chat/names'
import { shortTime, shortDate } from '../../shared/time'
import type { CircleView, CircleItemView, CircleMemberView, CommunityGroupView, GroupCreatePolicy } from '../../modules/types'
import { VerificationCard } from '../../features/communities/VerificationCard'
import { leaveCommunity } from '../../features/groups/communityLeave'
import { base64ToBytes } from '../../features/chat/attachments'
import { useCmT, type CmKey } from '../../core/i18n/extra/community1130'
import { useQGroupT } from '../../core/i18n/extra/qa1109Group'
import {
  CommunityAvatar, CommunityCover, CommunityGroupIcon, useCommunityImage, RoleChip, CommunityForm, uploadCommunityImages, failAlert, countLabel, type FormResult
} from '../../features/communities/CommunityUi'
import {
  canCreateGroup, canEditCommunity, canPostAnnouncement, canChangeAnnouncement, canPinAnnouncement, canManageMember, roleChoices,
  groupAction, orderAnnouncements, isCommunityStaff, ownerLabel, type CommunityRole
} from '../../features/communities/communityModel'

type Tab = 'groups' | 'members' | 'announcements' | 'about'
const TABS: Tab[] = ['groups', 'members', 'announcements', 'about']
// 3 Dec (phone): the app's own date style ("28 Oct 2026"), not the device's US default ("Oct 28, 2026").
const dateOnly = (iso: string) => shortDate(iso) || iso.slice(0, 10)

/**
 * A community (TC-247): cover, photo and name on top, then four tabs — Groups (independent child groups,
 * each with its own chat, members and admins), Members, Announcements and About. What a person can do
 * follows their role (owner / admin / moderator / member); the server checks every action again.
 */
export default function CommunityDetail() {
  const cm = useCmT()
  const router = useRouter()
  const qc = useQueryClient()
  const params = useLocalSearchParams<{ id: string; tab?: Tab }>()
  const id = params.id!
  const [tab, setTab] = useState<Tab>(TABS.includes(params.tab as Tab) ? (params.tab as Tab) : 'groups')
  const circle = useQuery({ queryKey: ['circle', id], queryFn: () => circlesApi.get(id) })

  // Live changes from other members (new announcement, roles, details): refresh what is on screen.
  useEffect(() => realtime.on((f) => {
    if (f.type !== 'circle.event' || (f.data as { circleId?: string }).circleId !== id) return
    void qc.invalidateQueries({ queryKey: ['circle', id] })
  }), [id, qc])

  if (circle.isLoading) return <Screen><Row style={{ padding: 12 }}><IconButton name="chevron-back" onPress={() => router.back()} /></Row><Loader /></Screen>
  if (!circle.data) {
    return (
      <Screen>
        <Row style={{ padding: 12 }}><IconButton name="chevron-back" onPress={() => router.back()} /></Row>
        <Empty icon="cloud-offline-outline" title={cm('cm.loadFailed')} actionTitle={cm('cm.retry')} onAction={() => void circle.refetch()} />
      </Screen>
    )
  }
  const c = circle.data
  const role = (c.myRole ?? 'MEMBER') as CommunityRole
  const header = <CommunityHeader circle={c} role={role} tab={tab} onTab={setTab} />
  return (
    <Screen edges={[]}>
      {tab === 'groups' && <GroupsTab circle={c} role={role} header={header} />}
      {tab === 'members' && <MembersTab circle={c} role={role} header={header} />}
      {tab === 'announcements' && <AnnouncementsTab circle={c} role={role} header={header} />}
      {tab === 'about' && <AboutTab circle={c} role={role} header={header} />}
    </Screen>
  )
}

// ---------------------------------------------------------------- header + tabs

function CommunityHeader({ circle, role, tab, onTab }: { circle: CircleView; role: CommunityRole; tab: Tab; onTab: (t: Tab) => void }) {
  const t = useTheme()
  const cm = useCmT()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const coverUri = useCommunityImage(circle, 'cover')
  const avatarUri = useCommunityImage(circle, 'avatar')
  const hasCover = !!coverUri
  const [preview, setPreview] = useState<{ uri: string; title: string } | null>(null)
  const counts = `${countLabel(cm, circle.groupCount ?? 0, 'cm.groups1', 'cm.groupsN')} · ${countLabel(cm, circle.memberCount, 'cm.members1', 'cm.membersN')}`
  return (
    <View style={{ marginBottom: 8 }}>
      <ImagePreview uri={preview?.uri ?? null} title={preview?.title} onClose={() => setPreview(null)} />
      {/* 3 Dec: a cover strip only when the circle has a cover photo; otherwise a plain header like group info
          (the empty cover used to be a purple band). */}
      {hasCover ? (
        <>
          {/* 17 Dec (TC34): the whole cover at its 3:1 shape, under the status bar; tap to see it full screen. */}
          <View style={{ paddingTop: insets.top, backgroundColor: '#000' }}>
            <Pressable onPress={() => coverUri && setPreview({ uri: coverUri, title: circle.name })} accessibilityRole="imagebutton" accessibilityLabel={cm('cm.showCover')}>
              <CommunityCover circle={circle} />
            </Pressable>
            <View style={{ position: 'absolute', top: insets.top + 8, left: 10 }}>
              <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back" style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(0,0,0,0.38)', alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="chevron-back" size={22} color="#fff" />
              </Pressable>
            </View>
          </View>
          <View style={{ paddingHorizontal: 16, marginTop: -36 }}>
            <Pressable onPress={() => avatarUri && setPreview({ uri: avatarUri, title: circle.name })} accessibilityRole="imagebutton" accessibilityLabel={cm('cm.showPhoto')} style={{ alignSelf: 'flex-start' }}>
              <CommunityAvatar circle={circle} size={78} ring round />
            </Pressable>
            <Row gap={8} style={{ marginTop: 8 }}>
              <Txt size="xl" weight="800" numberOfLines={2} style={{ flexShrink: 1 }}>{circle.name}</Txt>
              <RoleChip role={role} />
            </Row>
            <Txt size="sm" muted style={{ marginTop: 2 }}>{counts}</Txt>
          </View>
        </>
      ) : (
        <View style={{ paddingTop: insets.top + 6 }}>
          <View style={{ paddingHorizontal: 6 }}>
            <IconButton name="chevron-back" onPress={() => router.back()} label="Back" />
          </View>
          <View style={{ alignItems: 'center', paddingHorizontal: 16, gap: 6 }}>
            <Pressable onPress={() => avatarUri && setPreview({ uri: avatarUri, title: circle.name })} accessibilityRole="imagebutton" accessibilityLabel={cm('cm.showPhoto')}>
              <CommunityAvatar circle={circle} size={88} round />
            </Pressable>
            <Row gap={8} style={{ marginTop: 4, justifyContent: 'center' }}>
              <Txt size="xl" weight="800" numberOfLines={2} style={{ flexShrink: 1, textAlign: 'center' }}>{circle.name}</Txt>
              <RoleChip role={role} />
            </Row>
            <Txt size="sm" muted style={{ textAlign: 'center' }}>{counts}</Txt>
          </View>
        </View>
      )}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12, gap: 6, marginTop: 14 }}>
        {TABS.map((k) => {
          const on = tab === k
          return (
            <Pressable key={k} onPress={() => onTab(k)} accessibilityRole="tab" accessibilityState={{ selected: on }}
              style={{ height: 38, paddingHorizontal: 16, borderRadius: 19, justifyContent: 'center', backgroundColor: on ? t.colors.primary : t.colors.surface, borderWidth: 1, borderColor: on ? t.colors.primary : t.colors.border }}>
              <Txt size="sm" weight="800" color={on ? t.colors.primaryText : t.colors.textMuted}>{cm(`cm.tab.${k}` as CmKey)}</Txt>
            </Pressable>
          )
        })}
      </ScrollView>
    </View>
  )
}

function SectionAction({ icon, title, onPress }: { icon: keyof typeof Ionicons.glyphMap; title: string; onPress: () => void }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ marginHorizontal: 16, marginBottom: 12, height: 48, borderRadius: 16, backgroundColor: t.colors.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, pressed && { opacity: 0.85 }]}>
      <Ionicons name={icon} size={20} color={t.colors.primaryText} />
      <Txt weight="800" color={t.colors.primaryText}>{title}</Txt>
    </Pressable>
  )
}

// ---------------------------------------------------------------- Groups

function GroupsTab({ circle, role, header }: { circle: CircleView; role: CommunityRole; header: React.ReactElement }) {
  const t = useTheme()
  const cm = useCmT()
  const router = useRouter()
  const qc = useQueryClient()
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const groups = useQuery({ queryKey: ['circle', circle.id, 'groups'], queryFn: () => circlesApi.groups(circle.id) })
  const admin = canCreateGroup(role)
  // 3 Dec: the circle's "who can create groups" setting decides (server-checked); older servers: admins only.
  const mayCreate = circle.canCreateGroups ?? admin

  async function act(g: CommunityGroupView) {
    const a = groupAction(g)
    if (a === 'open') { router.push({ pathname: '/chat/[id]', params: { id: g.groupId, kind: 'group' } }); return }
    if (a === 'requested') { Alert.alert(g.name, cm('cm.requestSent')); return }
    setBusy(g.groupId)
    try {
      const r = await circlesApi.joinGroup(circle.id, g.groupId)
      qc.setQueryData<CommunityGroupView[]>(['circle', circle.id, 'groups'], (old) => (old ?? []).map((x) => (x.groupId === g.groupId ? { ...x, ...r } : x)))
      void qc.invalidateQueries({ queryKey: ['groups'] })
      if (groupAction(r) === 'open') router.push({ pathname: '/chat/[id]', params: { id: g.groupId, kind: 'group' } })
      else Alert.alert(g.name, cm('cm.requestSent'))
    } catch (e) { failAlert(cm, e) } finally { setBusy(null) }
  }
  function manage(g: CommunityGroupView) {
    if (!admin) return
    Alert.alert(g.name, cm('cm.removeGroupQ'), [
      { text: cm('cm.cancel'), style: 'cancel' },
      { text: cm('cm.removeGroup'), style: 'destructive', onPress: async () => {
        try { await circlesApi.removeGroup(circle.id, g.groupId); void groups.refetch(); void qc.invalidateQueries({ queryKey: ['circle', circle.id] }) } catch (e) { failAlert(cm, e) }
      } }
    ])
  }

  return (
    <>
      <FlatList
        data={groups.data ?? []}
        keyExtractor={(g) => g.groupId}
        ListHeaderComponent={<>{header}{mayCreate && <SectionAction icon="add-circle-outline" title={cm('cm.createGroup')} onPress={() => setCreating(true)} />}</>}
        contentContainerStyle={{ paddingBottom: 40 }}
        onRefresh={() => void groups.refetch()}
        refreshing={groups.isRefetching}
        renderItem={({ item }) => <GroupCard circleId={circle.id} group={item} busy={busy === item.groupId} onAction={() => void act(item)} onLongPress={admin ? () => manage(item) : undefined} />}
        ListEmptyComponent={groups.isLoading ? <View style={{ paddingTop: 30 }}><ActivityIndicator color={t.colors.primary} /></View>
          : groups.isError ? <Empty icon="cloud-offline-outline" title={cm('cm.tabLoadFailed')} actionTitle={cm('cm.retry')} onAction={() => void groups.refetch()} />
          : <View style={{ paddingTop: 20 }}><Empty icon="chatbubbles-outline" title={cm('cm.noGroups')} message={cm(admin ? 'cm.noGroupsAdmin' : 'cm.noGroupsMember')} /></View>}
      />
      {admin && creating && <CreateGroupModal visible={creating} circleId={circle.id} onClose={() => setCreating(false)} onCreated={() => { setCreating(false); void groups.refetch(); void qc.invalidateQueries({ queryKey: ['circle', circle.id] }); void qc.invalidateQueries({ queryKey: ['circles'] }) }} />}
    </>
  )
}

function GroupCard({ circleId, group, busy, onAction, onLongPress }: { circleId: string; group: CommunityGroupView; busy: boolean; onAction: () => void; onLongPress?: () => void }) {
  const t = useTheme()
  const cm = useCmT()
  const a = groupAction(group)
  const label = a === 'open' ? cm('cm.open') : a === 'requested' ? cm('cm.requested') : cm('cm.join')
  const solid = a === 'join'
  return (
    <Pressable onPress={onAction} onLongPress={onLongPress} delayLongPress={300} accessibilityRole="button" accessibilityLabel={`${group.name}, ${label}`}
      style={({ pressed }) => [{ marginHorizontal: 16, marginBottom: 12, padding: 14, borderRadius: 18, backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.border, flexDirection: 'row', gap: 12, alignItems: 'center' }, pressed && { opacity: 0.9 }]}>
      <CommunityGroupIcon circleId={circleId} group={group} size={52} />
      <View style={{ flex: 1, gap: 3 }}>
        <Txt weight="800" numberOfLines={1}>{group.name}</Txt>
        {!!group.description && <Txt size="sm" muted numberOfLines={2}>{group.description}</Txt>}
        <Row gap={8} style={{ marginTop: 2, flexWrap: 'wrap' }}>
          <Row gap={4}><Ionicons name="people-outline" size={13} color={t.colors.textMuted} /><Txt size="xs" muted>{countLabel(cm, group.memberCount, 'cm.members1', 'cm.membersN')}</Txt></Row>
          <Row gap={4}>
            <Ionicons name={group.visibility === 'APPROVAL' ? 'lock-closed-outline' : 'globe-outline'} size={13} color={t.colors.textMuted} />
            <Txt size="xs" muted>{cm(group.visibility === 'APPROVAL' ? 'cm.vis.APPROVAL' : 'cm.vis.OPEN')}</Txt>
          </Row>
        </Row>
      </View>
      <View style={{ minWidth: 74, height: 34, paddingHorizontal: 14, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: solid ? t.colors.primary : t.colors.accentSoft }}>
        {busy ? <ActivityIndicator size="small" color={solid ? t.colors.primaryText : t.colors.primary} /> : <Txt size="sm" weight="800" color={solid ? t.colors.primaryText : t.colors.primary}>{label}</Txt>}
      </View>
    </Pressable>
  )
}

function CreateGroupModal({ visible, circleId, onClose, onCreated }: { visible: boolean; circleId: string; onClose: () => void; onCreated: () => void }) {
  const t = useTheme()
  const cm = useCmT()
  const insets = useSafeAreaInsets()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [icon, setIcon] = useState<CroppedPhoto | null>(null)
  const [crop, setCrop] = useState<{ uri: string; width: number; height: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const kbRef = useRef<View>(null)
  const kb = useKeyboardInset(kbRef)
  async function pick() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!perm.granted) return
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsEditing: false })
    if (!r.canceled && r.assets?.[0]) setCrop({ uri: r.assets[0].uri, width: r.assets[0].width, height: r.assets[0].height })
  }
  async function create() {
    if (busy || !name.trim()) return
    setBusy(true)
    try {
      const g = await circlesApi.newGroup(circleId, { name: name.trim(), description: description.trim() || undefined })
      // The icon belongs to the group itself (I'm its owner now); a failed upload leaves the default icon.
      if (icon) await groupsApi.uploadAvatar(g.groupId, base64ToBytes(icon.base64), 'image/jpeg').catch(() => {})
      onCreated()
    } catch (e) { failAlert(cm, e) } finally { setBusy(false) }
  }
  const input = { backgroundColor: t.colors.surface, borderRadius: 14, borderWidth: 1, borderColor: t.colors.border, color: t.colors.text, paddingHorizontal: 14, fontSize: 15 }
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: t.colors.bg, paddingTop: 8 }}>
        <Row style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
          <IconButton name="close" onPress={onClose} />
          <Txt size="xl" weight="800" style={{ flex: 1, textAlign: 'center' }}>{cm('cm.createGroup')}</Txt>
          <View style={{ width: 40 }} />
        </Row>
        <View ref={kbRef} onLayout={kb.onLayout} style={{ flex: 1, paddingBottom: kb.inset }}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: insets.bottom + 40 }}>
            <Pressable onPress={() => void pick()} accessibilityRole="button" accessibilityLabel={cm('cm.groupIcon')} style={{ alignSelf: 'center', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: t.colors.surfaceAlt, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
                {icon ? <Image source={{ uri: icon.uri }} style={{ width: 88, height: 88 }} /> : <Ionicons name="camera" size={30} color={t.colors.primary} />}
              </View>
              <Txt size="sm" weight="700" color={t.colors.primary}>{cm('cm.groupIcon')}</Txt>
            </Pressable>
            <View style={{ gap: 6 }}>
              <Txt size="sm" weight="700" color={t.colors.textMuted}>{cm('cm.groupName')}</Txt>
              <TextInput value={name} onChangeText={setName} maxLength={100} placeholder={cm('cm.groupNamePh')} placeholderTextColor={t.colors.textFaint} style={[input, { height: 50 }]} autoFocus />
            </View>
            <View style={{ gap: 6 }}>
              <Txt size="sm" weight="700" color={t.colors.textMuted}>{cm('cm.groupDesc')}</Txt>
              <TextInput value={description} onChangeText={setDescription} maxLength={500} multiline style={[input, { minHeight: 90, paddingTop: 12, textAlignVertical: 'top' }]} />
            </View>
            <Button title={cm('cm.createGroup')} variant="gradient" onPress={() => void create()} loading={busy} disabled={!name.trim()} />
          </ScrollView>
        </View>
      </View>
      <PhotoCropper source={crop} onCancel={() => setCrop(null)} onDone={(p) => { setCrop(null); setIcon(p) }} />
    </Modal>
  )
}

// ---------------------------------------------------------------- Members

function MembersTab({ circle, role, header }: { circle: CircleView; role: CommunityRole; header: React.ReactElement }) {
  const t = useTheme()
  const cm = useCmT()
  const qc = useQueryClient()
  const myId = useAuthStore((s) => s.userId)
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')
  const [picker, setPicker] = useState(false)
  useEffect(() => { const h = setTimeout(() => setDebounced(q.trim()), 300); return () => clearTimeout(h) }, [q])
  const pages = useInfiniteQuery({
    queryKey: ['circle', circle.id, 'members', debounced],
    queryFn: ({ pageParam }) => circlesApi.memberPage(circle.id, debounced, pageParam, 30),
    initialPageParam: 0,
    getNextPageParam: (last) => (last.hasNext ? last.page + 1 : undefined)
  })
  const list = useMemo(() => (pages.data?.pages ?? []).flatMap((p) => p.items), [pages.data])
  const full = pages.data?.pages[0]?.fullList ?? isCommunityStaff(role)
  const staff = isCommunityStaff(role)

  // 21 Dec (tester row 1): several people at once (tick boxes + Select all), invited together.
  async function invite(userIds: string[]) {
    if (!userIds.length) return
    await circlesApi.invite(circle.id, userIds)
    setPicker(false); void pages.refetch(); void qc.invalidateQueries({ queryKey: ['circle', circle.id] })
  }
  /**
   * 17 Dec (tester TC14 / TC15): the member's options open in a sheet. They used to be a system alert, and Android
   * shows at most three buttons there and can't close one with Back — with Make owner / moderator / admin, "Remove
   * from circle" and Cancel never appeared and the screen looked frozen.
   */
  const [optionsFor, setOptionsFor] = useState<CircleMemberView | null>(null)
  function options(m: CircleMemberView) {
    const target = m.role as CommunityRole
    if (!roleChoices(role, target).length && !canManageMember(role, target)) return
    setOptionsFor(m)
  }
  const refresh = () => { void pages.refetch(); void qc.invalidateQueries({ queryKey: ['circle', circle.id] }); void qc.invalidateQueries({ queryKey: ['circles'] }) }
  async function changeRole(m: CircleMemberView, r: CommunityRole) {
    try { await circlesApi.setRole(circle.id, m.userId, r); refresh() } catch (e) { failAlert(cm, e) }
  }
  function pickRole(m: CircleMemberView, r: CommunityRole) {
    setOptionsFor(null)
    if (r !== 'OWNER') { void changeRole(m, r); return }
    Alert.alert(cm('cm.makeOwner'), cm('cm.transferQ', { name: m.displayName }), [{ text: cm('cm.cancel'), style: 'cancel' }, { text: cm('cm.makeOwner'), onPress: () => void changeRole(m, r) }], { cancelable: true })
  }
  function askRemove(m: CircleMemberView) {
    setOptionsFor(null)
    Alert.alert(cm('cm.remove'), cm('cm.removeQ', { name: m.displayName }), [{ text: cm('cm.cancel'), style: 'cancel' }, { text: cm('cm.remove'), style: 'destructive', onPress: async () => {
      try { await circlesApi.removeMember(circle.id, m.userId); refresh() } catch (e) { failAlert(cm, e) }
    } }], { cancelable: true })
  }

  return (
    <>
      <FlatList
        data={list}
        keyExtractor={(m) => m.userId}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 40 }}
        ListHeaderComponent={
          <>
            {header}
            {staff && <SectionAction icon="person-add-outline" title={cm('cm.addMembers')} onPress={() => setPicker(true)} />}
            <View style={{ marginHorizontal: 16, marginBottom: 10, flexDirection: 'row', alignItems: 'center', gap: 8, height: 42, borderRadius: 21, paddingHorizontal: 14, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border }}>
              <Ionicons name="search" size={16} color={t.colors.textFaint} />
              <TextInput value={q} onChangeText={setQ} placeholder={cm('cm.searchMembers')} placeholderTextColor={t.colors.textFaint} style={{ flex: 1, color: t.colors.text, fontSize: 15, paddingVertical: 0 }} />
              {pages.isFetching && !pages.isFetchingNextPage && <ActivityIndicator size="small" color={t.colors.textFaint} />}
            </View>
            {!full && <Txt size="sm" muted style={{ marginHorizontal: 20, marginBottom: 10 }}>{cm('cm.onlyStaff')}</Txt>}
          </>
        }
        renderItem={({ item }) => {
          const target = item.role as CommunityRole
          const manageable = item.userId !== myId && (roleChoices(role, target).length > 0 || canManageMember(role, target))
          return (
            <Pressable onPress={manageable ? () => options(item) : undefined} onLongPress={manageable ? () => options(item) : undefined} accessibilityRole={manageable ? 'button' : undefined}
              style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 }, pressed && manageable && { backgroundColor: t.colors.surfaceAlt }]}>
              <PeerAvatar name={item.displayName} id={item.userId} size={46} />
              <View style={{ flex: 1, gap: 2 }}>
                <Row gap={6}>
                  <Txt weight="700" numberOfLines={1} style={{ flexShrink: 1 }}>{item.userId === myId ? cm('cm.you') : item.displayName || '—'}</Txt>
                  <RoleChip role={target} small />
                </Row>
                <Txt size="xs" muted>{cm(item.state === 'INVITED' ? 'cm.state.INVITED' : 'cm.state.ACTIVE')}{item.joinedAt ? ` · ${cm('cm.joinedOn', { date: dateOnly(item.joinedAt) })}` : ''}</Txt>
              </View>
              {manageable && <Ionicons name="ellipsis-vertical" size={18} color={t.colors.textFaint} />}
            </Pressable>
          )
        }}
        onEndReachedThreshold={0.4}
        onEndReached={() => { if (pages.hasNextPage && !pages.isFetchingNextPage) void pages.fetchNextPage() }}
        ListFooterComponent={pages.isFetchingNextPage ? <View style={{ padding: 16 }}><ActivityIndicator color={t.colors.primary} /></View> : null}
        ListEmptyComponent={pages.isLoading ? <View style={{ paddingTop: 30 }}><ActivityIndicator color={t.colors.primary} /></View>
          : pages.isError ? <Empty icon="cloud-offline-outline" title={cm('cm.tabLoadFailed')} actionTitle={cm('cm.retry')} onAction={() => void pages.refetch()} />
          : <View style={{ paddingTop: 20 }}><Empty icon="search-outline" title={cm('cm.noMembersMatch')} /></View>}
      />
      {staff && <PeoplePicker visible={picker} exclude={list.map((m) => m.userId)} title={cm('cm.addMembers')} onClose={() => setPicker(false)} onDone={invite} />}
      <MemberOptionsSheet member={optionsFor} myRole={role} onClose={() => setOptionsFor(null)}
        onRole={(m, r) => pickRole(m, r)} onRemove={(m) => askRemove(m)} />
    </>
  )
}

// ---------------------------------------------------------------- Announcements

function AnnouncementsTab({ circle, role, header }: { circle: CircleView; role: CommunityRole; header: React.ReactElement }) {
  const t = useTheme()
  const cm = useCmT()
  const router = useRouter()
  const qc = useQueryClient()
  const myId = useAuthStore((s) => s.userId)
  const { nameOf } = useContacts()
  const [editing, setEditing] = useState<CircleItemView | 'new' | null>(null)
  const [chatBusy, setChatBusy] = useState(false)
  const key = ['circle', circle.id, 'announcements']
  const list = useQuery({ queryKey: key, queryFn: async () => orderAnnouncements((await circlesApi.announcements(circle.id)).items) })
  // 30 Dec (owner: the circle's count stayed after reading): seeing the announcements reads the announcement chat,
  // which is what the circle's count on Home is.
  useEffect(() => {
    if (circle.announcementGroupId && list.data) useMessageStore.getState().markRead(`group:${circle.announcementGroupId}`)
  }, [circle.announcementGroupId, list.data])
  const staff = canPostAnnouncement(role)

  async function openChat() {
    if (circle.announcementGroupId) { router.push({ pathname: '/chat/[id]', params: { id: circle.announcementGroupId, kind: 'group' } }); return }
    setChatBusy(true)
    try { const r = await announcementsApi.ensure(circle.id); void qc.invalidateQueries({ queryKey: ['circle', circle.id] }); router.push({ pathname: '/chat/[id]', params: { id: r.groupId, kind: 'group' } }) }
    catch (e) { failAlert(cm, e) } finally { setChatBusy(false) }
  }
  async function pin(a: CircleItemView) {
    try {
      const r = await circlesApi.editAnnouncement(circle.id, a.id, { pinned: !a.pinnedAt })
      qc.setQueryData<CircleItemView[]>(key, (old) => orderAnnouncements((old ?? []).map((x) => (x.id === a.id ? r : x))))
    } catch (e) { failAlert(cm, e) }
  }
  function menu(a: CircleItemView) {
    const mine = a.createdBy === myId
    const change = canChangeAnnouncement(role, mine)
    const canPin = canPinAnnouncement(role)
    if (!change && !canPin) return
    optionsAlert(a.title, undefined, [
      ...(canPin ? [{ text: cm(a.pinnedAt ? 'cm.unpin' : 'cm.pin'), onPress: () => void pin(a) }] : []),
      ...(change ? [
        { text: cm('cm.editShort'), onPress: () => setEditing(a) },
        { text: cm('cm.delete'), style: 'destructive' as const, onPress: () => Alert.alert(cm('cm.delete'), cm('cm.deleteAnnQ'), [{ text: cm('cm.cancel'), style: 'cancel' }, { text: cm('cm.delete'), style: 'destructive', onPress: async () => {
          try { await circlesApi.deleteItem(circle.id, a.id); qc.setQueryData<CircleItemView[]>(key, (old) => (old ?? []).filter((x) => x.id !== a.id)) } catch (e) { failAlert(cm, e) }
        } }]) }
      ] : []),
      { text: cm('cm.cancel'), style: 'cancel' as const }
    ])
  }

  return (
    <>
      <FlatList
        data={list.data ?? []}
        keyExtractor={(a) => a.id}
        contentContainerStyle={{ paddingBottom: 40 }}
        onRefresh={() => void list.refetch()}
        refreshing={list.isRefetching}
        ListHeaderComponent={
          <>
            {header}
            {staff && <SectionAction icon="megaphone-outline" title={cm('cm.newAnnouncement')} onPress={() => setEditing('new')} />}
            {(circle.announcementGroupId || staff) && (
              <Pressable onPress={() => void openChat()} accessibilityRole="button" style={({ pressed }) => [{ marginHorizontal: 16, marginBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.border }, pressed && { opacity: 0.8 }]}>
                <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                  {chatBusy ? <ActivityIndicator color={t.colors.primary} /> : <Ionicons name="chatbubble-ellipses" size={20} color={t.colors.primary} />}
                </View>
                <View style={{ flex: 1 }}>
                  <Txt weight="700">{cm('cm.annChat')}</Txt>
                  <Txt size="xs" muted>{cm('cm.annChatHint')}</Txt>
                </View>
                <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
              </Pressable>
            )}
          </>
        }
        renderItem={({ item }) => {
          const actionable = canChangeAnnouncement(role, item.createdBy === myId) || canPinAnnouncement(role)
          return (
            <Pressable onLongPress={actionable ? () => menu(item) : undefined} delayLongPress={300}
              style={{ marginHorizontal: 16, marginBottom: 12, padding: 14, borderRadius: 18, backgroundColor: t.colors.card, borderWidth: item.pinnedAt ? 1.5 : 1, borderColor: item.pinnedAt ? t.colors.primary : t.colors.border, gap: 6 }}>
              <Row gap={8}>
                {!!item.pinnedAt && <Row gap={4} style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: t.colors.accentSoft }}><Ionicons name="pin" size={12} color={t.colors.primary} /><Txt size="xs" weight="800" color={t.colors.primary}>{cm('cm.pinned')}</Txt></Row>}
                <View style={{ flex: 1 }} />
                {actionable && <Pressable onPress={() => menu(item)} hitSlop={10} accessibilityRole="button" accessibilityLabel={cm('cm.memberOptions')}><Ionicons name="ellipsis-horizontal" size={18} color={t.colors.textMuted} /></Pressable>}
              </Row>
              <Txt weight="800" size="lg">{item.title}</Txt>
              {!!item.body && <Txt>{item.body}</Txt>}
              <Txt size="xs" faint>{item.createdBy === myId ? cm('cm.you') : nameOf(item.createdBy)} · {shortTime(item.createdAt)}{item.updatedAt !== item.createdAt && !item.pinnedAt ? ' · ✎' : ''}</Txt>
            </Pressable>
          )
        }}
        ListEmptyComponent={list.isLoading ? <View style={{ paddingTop: 30 }}><ActivityIndicator color={t.colors.primary} /></View>
          : list.isError ? <Empty icon="cloud-offline-outline" title={cm('cm.tabLoadFailed')} actionTitle={cm('cm.retry')} onAction={() => void list.refetch()} />
          : <View style={{ paddingTop: 20 }}><Empty icon="megaphone-outline" title={cm('cm.noAnnouncements')} message={cm('cm.noAnnouncementsHint')} /></View>}
      />
      {staff && editing && <AnnouncementEditor key={editing === 'new' ? 'new' : editing.id} circleId={circle.id} item={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void list.refetch() }} />}
    </>
  )
}

function AnnouncementEditor({ circleId, item, onClose, onSaved }: { circleId: string; item: CircleItemView | 'new' | null; onClose: () => void; onSaved: () => void }) {
  const t = useTheme()
  const cm = useCmT()
  // Mounted fresh for each item (keyed by the caller), so the fields start from it.
  const [title, setTitle] = useState(item && item !== 'new' ? item.title : '')
  const [body, setBody] = useState(item && item !== 'new' ? item.body : '')
  const [busy, setBusy] = useState(false)
  const kbRef = useRef<View>(null)
  const kb = useKeyboardInset(kbRef)
  async function save() {
    if (busy || !title.trim() || !item) return
    setBusy(true)
    try {
      if (item === 'new') await circlesApi.postAnnouncement(circleId, { title: title.trim(), body: body.trim() || undefined })
      else await circlesApi.editAnnouncement(circleId, item.id, { title: title.trim(), body: body.trim() })
      onSaved()
    } catch (e) { failAlert(cm, e) } finally { setBusy(false) }
  }
  const input = { backgroundColor: t.colors.surface, borderRadius: 14, borderWidth: 1, borderColor: t.colors.border, color: t.colors.text, paddingHorizontal: 14, fontSize: 15 }
  return (
    <Modal visible={!!item} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: t.colors.bg, paddingTop: 8 }}>
        <Row style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
          <IconButton name="close" onPress={onClose} />
          <Txt size="xl" weight="800" style={{ flex: 1, textAlign: 'center' }}>{cm(item === 'new' ? 'cm.newAnnouncement' : 'cm.editAnnouncement')}</Txt>
          <View style={{ width: 40 }} />
        </Row>
        <View ref={kbRef} onLayout={kb.onLayout} style={{ flex: 1, paddingBottom: kb.inset }}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 16 }}>
            <View style={{ gap: 6 }}>
              <Txt size="sm" weight="700" color={t.colors.textMuted}>{cm('cm.annTitle')}</Txt>
              <TextInput value={title} onChangeText={setTitle} maxLength={200} placeholder={cm('cm.annTitlePh')} placeholderTextColor={t.colors.textFaint} style={[input, { height: 50 }]} autoFocus />
            </View>
            <View style={{ gap: 6 }}>
              <Txt size="sm" weight="700" color={t.colors.textMuted}>{cm('cm.annBody')}</Txt>
              <TextInput value={body} onChangeText={setBody} maxLength={2000} multiline style={[input, { minHeight: 140, paddingTop: 12, textAlignVertical: 'top' }]} />
            </View>
            <Button title={cm(item === 'new' ? 'cm.post' : 'cm.save')} variant="gradient" onPress={() => void save()} loading={busy} disabled={!title.trim()} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  )
}

// ---------------------------------------------------------------- About

function AboutTab({ circle, role, header }: { circle: CircleView; role: CommunityRole; header: React.ReactElement }) {
  const t = useTheme()
  const cm = useCmT()
  const q = useQGroupT()
  const router = useRouter()
  const qc = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  const [showVerify, setShowVerify] = useState(false)
  const admin = canEditCommunity(role)
  function choosePolicy() {
    const pick = (p: GroupCreatePolicy) => async () => {
      if (p === circle.groupCreatePolicy) return
      try {
        const v = await circlesApi.update(circle.id, { groupCreatePolicy: p })
        qc.setQueryData(['circle', circle.id], v)
        void qc.invalidateQueries({ queryKey: ['circles'] })
      } catch (e) { failAlert(cm, e) }
    }
    optionsAlert(cm('cm.gp.title'), cm('cm.gp.hint'), [
      ...(['ADMINS', 'MODERATORS', 'MEMBERS'] as const).map((p) => ({ text: (p === circle.groupCreatePolicy ? '✓ ' : '') + cm(`cm.gp.${p}` as CmKey), onPress: () => { void pick(p)() } })),
      { text: cm('cm.cancel'), style: 'cancel' as const }
    ])
  }
  const myId = useAuthStore((s) => s.userId)
  const ownerLooked = useDisplayName(circle.ownerId && circle.ownerId !== myId ? circle.ownerId : null)

  async function save(r: FormResult) {
    setSubmitting(true)
    try {
      await circlesApi.update(circle.id, r.details)
      const failed = await uploadCommunityImages(circle.id, r, setProgress, cm)
      await qc.invalidateQueries({ queryKey: ['circle', circle.id] })
      void qc.invalidateQueries({ queryKey: ['circles'] })
      setEditing(false)
      if (failed.length) Alert.alert(cm('cm.editCommunity'), cm('cm.imageFailed'))
    } catch (e) { failAlert(cm, e) } finally { setSubmitting(false); setProgress(null) }
  }
  function leave() {
    Alert.alert(cm('cm.leave'), cm('cm.leaveQ', { name: circle.name }), [{ text: cm('cm.cancel'), style: 'cancel' }, { text: cm('cm.leave'), style: 'destructive', onPress: async () => {
      try { await leaveCommunity({ id: circle.id, announcementGroupId: circle.announcementGroupId ?? null }); void qc.invalidateQueries({ queryKey: ['circles'] }); router.back() } catch (e) { failAlert(cm, e) }
    } }])
  }
  function remove() {
    Alert.alert(cm('cm.deleteCommunity'), cm('cm.deleteCommunityQ', { name: circle.name }), [{ text: cm('cm.cancel'), style: 'cancel' }, { text: cm('cm.delete'), style: 'destructive', onPress: async () => {
      try { await circlesApi.remove(circle.id); void qc.invalidateQueries({ queryKey: ['circles'] }); router.back() } catch (e) { failAlert(cm, e) }
    } }])
  }
  const verificationShown = showVerify || (!!circle.verification && circle.verification.status !== 'UNVERIFIED')
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 48 }}>
      {header}
      <View style={{ paddingHorizontal: 16, gap: 14 }}>
        {admin && <Button title={cm('cm.editDetails')} icon="create-outline" variant="secondary" onPress={() => setEditing(true)} />}
        {!!circle.description && <Txt style={{ lineHeight: 22 }}>{circle.description}</Txt>}
        <Row gap={10}>
          {[{ n: circle.groupCount ?? 0, k: 'cm.totalGroups' as CmKey, i: 'chatbubbles' as const }, { n: circle.memberCount, k: 'cm.totalMembers' as CmKey, i: 'people' as const }].map((s) => (
            <View key={s.k} style={{ flex: 1, padding: 14, borderRadius: 16, backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.border, gap: 4 }}>
              <Ionicons name={s.i} size={18} color={t.colors.primary} />
              <Txt size="xl" weight="800">{s.n}</Txt>
              <Txt size="xs" muted weight="600">{cm(s.k)}</Txt>
            </View>
          ))}
        </Row>
        <View style={{ paddingHorizontal: 14, paddingVertical: 4, borderRadius: 16, backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.border }}>
          <Info icon="person-circle-outline" title={cm('cm.owner')} value={ownerLabel(circle, role, myId, ownerLooked, cm('cm.you'))} />
          <Info icon="calendar-outline" title={cm('cm.created')} value={dateOnly(circle.createdAt)} />
          {!!circle.category && <Info icon="pricetag-outline" title={cm('cm.categoryTitle')} value={cm(`cm.cat.${circle.category}` as CmKey) || circle.category} />}
          {!!circle.website && <Info icon="globe-outline" title={cm('cm.websiteTitle')} value={circle.website.replace(/^https?:\/\//i, '')} onPress={() => void Linking.openURL(circle.website!).catch(() => {})} />}
          {/* 3 Dec (owner): owner/admins choose who can create groups; everyone sees the current rule. */}
          {circle.groupCreatePolicy && (
            <Info icon="people-outline" title={cm('cm.gp.title')} value={cm(`cm.gp.${circle.groupCreatePolicy}` as CmKey)} onPress={admin ? choosePolicy : undefined} />
          )}
        </View>
        {!!circle.info && (
          <View style={{ gap: 6 }}>
            <Txt weight="800">{cm('cm.infoTitle')}</Txt>
            <Txt muted style={{ lineHeight: 21 }}>{circle.info}</Txt>
          </View>
        )}
        {!!circle.rules && (
          <View style={{ gap: 6, padding: 14, borderRadius: 16, backgroundColor: t.colors.accentSoft }}>
            <Row gap={6}><Ionicons name="shield-checkmark-outline" size={18} color={t.colors.primary} /><Txt weight="800">{cm('cm.rulesTitle')}</Txt></Row>
            <Txt style={{ lineHeight: 21 }}>{circle.rules}</Txt>
          </View>
        )}
        {/* Optional verified badge (never required to create or run a community). */}
        {verificationShown ? <VerificationCard circle={circle} /> : admin && (
          <Pressable onPress={() => setShowVerify(true)} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.border }, pressed && { opacity: 0.7 }]}>
            <Ionicons name="shield-checkmark-outline" size={22} color={t.colors.textMuted} />
            <View style={{ flex: 1 }}>
              <Txt weight="700">{q('qgroup.verify.title')}</Txt>
              <Txt size="xs" muted>{q('qgroup.verify.hint')}</Txt>
            </View>
            <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
          </Pressable>
        )}
        <Pressable onPress={() => router.push({ pathname: '/circle/updates/[id]', params: { id: circle.id } } as Href)} accessibilityRole="button"
          style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.border }, pressed && { opacity: 0.7 }]}>
          <Ionicons name="list-outline" size={22} color={t.colors.primary} />
          <View style={{ flex: 1 }}>
            <Txt weight="700">{cm('cm.updates')}</Txt>
            <Txt size="xs" muted>{cm('cm.updatesHint')}</Txt>
          </View>
          <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
        </Pressable>
        <Button title={cm('cm.leave')} icon="exit-outline" variant="secondary" onPress={leave} />
        {role === 'OWNER' && <Button title={cm('cm.deleteCommunity')} icon="trash-outline" variant="danger" onPress={remove} />}
      </View>
      {admin && <CommunityForm visible={editing} initial={circle} onClose={() => { if (!submitting) setEditing(false) }} onSubmit={(r) => void save(r)} submitting={submitting} progress={progress} />}
    </ScrollView>
  )
}

function Info({ icon, title, value, onPress }: { icon: keyof typeof Ionicons.glyphMap; title: string; value: string; onPress?: () => void }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={{ flexDirection: 'row', gap: 12, paddingVertical: 10 }}>
      <Ionicons name={icon} size={20} color={t.colors.primary} style={{ marginTop: 2 }} />
      <View style={{ flex: 1 }}>
        <Txt size="xs" weight="700" color={t.colors.textMuted}>{title}</Txt>
        <Txt color={onPress ? t.colors.primary : t.colors.text}>{value}</Txt>
      </View>
    </Pressable>
  )
}

/** 17 Dec (TC14 / TC15): every option for one member, in a sheet that Back, a tap outside or Cancel closes. */
export function MemberOptionsSheet({ member, myRole, onClose, onRole, onRemove }: {
  member: CircleMemberView | null; myRole: CommunityRole; onClose: () => void
  onRole: (m: CircleMemberView, r: CommunityRole) => void; onRemove: (m: CircleMemberView) => void
}) {
  const t = useTheme()
  const cm = useCmT()
  const insets = useSafeAreaInsets()
  if (!member) return null
  const target = member.role as CommunityRole
  const roles = roleChoices(myRole, target)
  const canRemove = canManageMember(myRole, target)
  const row = (key: string, icon: keyof typeof Ionicons.glyphMap, label: string, onPress: () => void, danger?: boolean) => (
    <Pressable key={key} onPress={onPress} accessibilityRole="button"
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 15 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Ionicons name={icon} size={22} color={danger ? t.colors.danger : t.colors.text} />
      <Txt weight="600" color={danger ? t.colors.danger : undefined} style={{ flex: 1 }}>{label}</Txt>
    </Pressable>
  )
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} onPress={onClose} accessibilityRole="button" accessibilityLabel={cm('cm.cancel')} />
      <View style={{ backgroundColor: t.colors.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 8, paddingBottom: insets.bottom + 10 }}>
        <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: t.colors.border, marginBottom: 8 }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingBottom: 10 }}>
          <PeerAvatar name={member.displayName} id={member.userId} size={44} />
          <View style={{ flex: 1 }}>
            <Txt weight="800" numberOfLines={1}>{member.displayName || cm('cm.memberOptions')}</Txt>
            <Txt size="sm" muted>{cm(`cm.role.${target}` as CmKey)}</Txt>
          </View>
        </View>
        {roles.map((r) => row(r, r === 'OWNER' ? 'ribbon-outline' : r === 'ADMIN' ? 'shield-checkmark-outline' : r === 'MODERATOR' ? 'shield-half-outline' : 'person-outline',
          r === 'OWNER' ? cm('cm.makeOwner') : cm('cm.makeRole', { role: cm(`cm.role.${r}` as CmKey) }), () => onRole(member, r)))}
        {canRemove && row('remove', 'person-remove-outline', cm('cm.remove'), () => onRemove(member), true)}
        {row('cancel', 'close', cm('cm.cancel'), onClose)}
      </View>
    </Modal>
  )
}
