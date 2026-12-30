import { useRef, useState } from 'react'
import { usePhotoUi } from '../../features/contacts/ProfilePhoto'
import { ReportSheet } from '../../features/chat/ReportSheet'
import { useParT } from '../../core/i18n/extra/parity'
import { PhotoCropper, type CroppedPhoto } from '../../ui/PhotoCropper'
import { View, ScrollView, Pressable, Alert, ActivityIndicator, TextInput } from 'react-native'
import { Modal } from '../../ui/SheetModal'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useScreenGuard } from '../../core/screenGuard'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import * as ImagePicker from 'expo-image-picker'
import { Screen, Txt, Row, Header, Card, Divider, IconButton, Field, Button } from '../../ui/components'
import { PeerAvatar, GroupAvatar } from '../../ui/PhotoAvatar'
import { useTheme, FEATURE } from '../../ui/theme'
import { groupsApi } from '../../modules/groups'
import { base64ToBytes } from '../../features/chat/attachments'
import { useContacts } from '../../hooks/useMe'
import { useRConT } from '../../core/i18n/extra/r1123Contacts'
import { useAuthStore } from '../../core/auth/authStore'
import { errorMessage } from '../../shared/errors'
import type { GroupMemberView, GroupRole } from '../../modules/types'
import { PeoplePicker } from '../../features/contacts/PeoplePicker'
import { useT, currentLocale } from '../../core/i18n'
import { usePxT } from '../../core/i18n/extra/privacyx'
import { groupPresenceApi } from '../../modules/presence'
import { presenceLine } from '../../features/groups/groupPresenceModel'
import { VoiceChatCard, VoiceChatHeaderButton } from '../../features/voicechat/VoiceChatBar'
import { fixNow as fxT } from '../../core/i18n/extra/fixes1102'
import { MemberActionSheet, type MemberAction } from '../../features/groups/MemberActionSheet'
import { MuteDurationSheet } from '../../features/groups/MuteDurationSheet'
import { findCommunityForGroup, leaveCommunity } from '../../features/groups/communityLeave'
import { leaveGroup, isLeaving } from '../../features/groups/leaveGroup'
import { useLeaveT } from '../../core/i18n/extra/leave1130'
import { useT28 } from '../../core/i18n/extra/tester1228'
import { useNavigation } from 'expo-router'
import { useChatPrefs, useIsMuted } from '../../features/chat/chatPrefs'
import { useQGroupT } from '../../core/i18n/extra/qa1109Group'
import { dateTimeLabel } from '../../shared/time'
import { useRMiscT } from '../../core/i18n/extra/r1116Misc'
import { createdOnLabel } from '../../features/groups/createdOn'
import { useChatLockToggle, InfoRow, OnOffPill } from '../../features/chat/r1123Ui'
import { timerText } from '../../features/chat/r1123Model'
import { useRChat23T } from '../../core/i18n/extra/r1123Chat'
import { exportConversation } from '../../features/chat/exportConversation'
import { useR5T } from '../../core/i18n/extra/r1205'
import { useCallStore } from '../../core/calls/callStore'
import { FEATURES } from '../../core/config'
import { circlesApi } from '../../modules/circles'
import { communityOfGroup } from '../../features/groups/groupModel'
import { quickActions, visibleMembers, showMemberSearch, MEMBERS_PREVIEW, type QuickAction } from '../../features/groups/groupInfoModel'
import { VerifiedMark, BADGE_SIZE } from '../../features/verified/VerifiedBadge'

export default function GroupInfo() {
  const t = useTheme()
  const tr = useT()
  const rm = useRMiscT()
  const par = useParT()
  const lv = useLeaveT()
  const t28 = useT28()
  const nav = useNavigation()
  const [reporting, setReporting] = useState(false)
  useScreenGuard('group')
  const router = useRouter()
  const qc = useQueryClient()
  const px = usePxT()
  const { id } = useLocalSearchParams<{ id: string }>()
  const myId = useAuthStore((s) => s.userId)
  const { byId } = useContacts()
  const [editing, setEditing] = useState(false)
  const [adding, setAdding] = useState(false)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [cropSource, setCropSource] = useState<{ uri: string; width: number; height: number } | null>(null)
  const q = useQGroupT()
  const [actionsFor, setActionsFor] = useState<GroupMemberView | null>(null)
  const [muting, setMuting] = useState(false)
  const [memberQ, setMemberQ] = useState('')
  const [memberSearchOpen, setMemberSearchOpen] = useState(false)
  const [membersExpanded, setMembersExpanded] = useState(false)
  const r5 = useR5T()
  const startGroupCall = useCallStore((s) => s.startGroupCall)
  const chatKey = `group:${id}`
  const mutedUntil = useChatPrefs((s) => s.mutedUntil[chatKey])
  const pinned = useChatPrefs((s) => s.pinned.includes(chatKey))
  const favorite = useChatPrefs((s) => s.favorites.includes(chatKey))
  const unmute = useChatPrefs((s) => s.unmute)
  const muted = useIsMuted(chatKey)
  // Row 51 (groups): Chat lock here too, with the phone's fingerprint / face / PIN; and the disappearing timer.
  const r23 = useRChat23T()
  const ttl = useChatPrefs((s) => s.disappearing[chatKey] ?? 0)

  const rc = useRConT()
  const group = useQuery({ queryKey: ['group', id], queryFn: () => groupsApi.get(id!), enabled: !!id })
  const members = useQuery({ queryKey: ['group', id, 'members'], queryFn: () => groupsApi.members(id!), enabled: !!id })

  const myRole = group.data?.myRole
  const isAdmin = myRole === 'OWNER' || myRole === 'ADMIN'
  const isOwner = myRole === 'OWNER'
  const refresh = () => { qc.invalidateQueries({ queryKey: ['group', id] }); qc.invalidateQueries({ queryKey: ['groups'] }) }

  const nameOfMember = (m: GroupMemberView) => byId.get(m.userId)?.alias || byId.get(m.userId)?.displayName || m.displayName || tr('common.exiUser')

  async function changePhoto() {
    if (!isAdmin) return
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!perm.granted) { Alert.alert(tr('common.permissionNeeded'), tr('group.permPhoto')); return }
    // Our own crop screen (clear Cancel / Done) instead of the system cropper.
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsEditing: false })
    if (r.canceled || !r.assets?.[0]) return
    const a = r.assets[0]
    setCropSource({ uri: a.uri, width: a.width, height: a.height })
  }

  async function uploadCropped(p: CroppedPhoto) {
    setCropSource(null)
    const bytes = base64ToBytes(p.base64)
    if (bytes.length > 1_048_576) { Alert.alert(tr('common.tooLarge'), tr('common.imageUnder1MB')); return }
    const mime = p.mime
    setPhotoBusy(true)
    try { await groupsApi.uploadAvatar(id!, bytes, mime); await qc.invalidateQueries({ queryKey: ['group', id] }); qc.invalidateQueries({ queryKey: ['groups'] }) }
    catch (e) { Alert.alert(tr('common.notSaved'), errorMessage(e)) }
    finally { setPhotoBusy(false) }
  }
  function removePhoto() {
    Alert.alert(fxT('fx.photo.removeGroupTitle'), fxT('fx.photo.removeBody'), [
      { text: fxT('fx.cancel'), style: 'cancel' },
      { text: fxT('fx.photo.remove'), style: 'destructive', onPress: () => { void doRemovePhoto() } }
    ])
  }
  async function doRemovePhoto() {
    setPhotoBusy(true)
    try { await groupsApi.deleteAvatar(id!); await qc.invalidateQueries({ queryKey: ['group', id] }); qc.invalidateQueries({ queryKey: ['groups'] }) }
    catch { /* ignore */ }
    finally { setPhotoBusy(false) }
  }

  // A bottom sheet (not Alert.alert): Android Alerts ignore back / swipe-back and show only 3 buttons.
  function memberActions(m: GroupMemberView) {
    if (!isAdmin || m.userId === myId || m.role === 'OWNER') return
    setActionsFor(m)
  }
  function actionsOf(m: GroupMemberView | null): MemberAction[] {
    if (!m) return []
    const name = nameOfMember(m)
    // 30 Dec (owner: "if I make B admin, B should not be able to make a member admin"): making or dismissing admins is
    // the owner's alone; an admin can still message and remove plain members (the server checks the same).
    const out: MemberAction[] = [
      { key: 'msg', icon: 'chatbubble-outline', label: q('qgroup.member.message', { name }), onPress: () => router.push({ pathname: '/chat/[id]', params: { id: m.userId, kind: 'direct' } }) }
    ]
    if (isOwner) {
      out.push(m.role === 'MEMBER'
        ? { key: 'admin', icon: 'shield-checkmark-outline', label: q('qgroup.member.makeAdmin'), onPress: () => void changeRole(m.userId, 'ADMIN') }
        : { key: 'admin', icon: 'shield-outline', label: q('qgroup.member.dismissAdmin'), onPress: () => void changeRole(m.userId, 'MEMBER') })
    }
    if (isOwner || m.role === 'MEMBER') out.push({ key: 'remove', icon: 'person-remove-outline', label: q('qgroup.member.remove', { name }), danger: true, onPress: () => void removeMember(m.userId) })
    return out
  }

  async function changeRole(userId: string, role: GroupRole) {
    try { await groupsApi.setRole(id!, userId, role); members.refetch() } catch (e) { Alert.alert(tr('group.couldNotUpdate'), errorMessage(e)) }
  }
  async function removeMember(userId: string) {
    try { await groupsApi.removeMember(id!, userId); members.refetch(); refresh() } catch (e) { Alert.alert(tr('group.couldNotRemove'), errorMessage(e)) }
  }
  const leaveAsked = useRef(false)
  async function leave() {
    // One confirmation at a time, however often "Exit group" is tapped (TC-97).
    if (!id || leaveAsked.current || isLeaving(id)) return
    leaveAsked.current = true
    try { await askLeave() } finally { leaveAsked.current = false }
  }
  async function askLeave() {
    // A community's announcement group can't be left on its own (the server refuses): leave the community.
    const community = id ? await findCommunityForGroup(id) : null
    if (community) {
      Alert.alert(q('qgroup.comm.exitTitle'), q('qgroup.comm.exitBody', { name: community.name }), [
        { text: q('qgroup.cancel'), style: 'cancel' },
        { text: q('qgroup.comm.exit'), style: 'destructive', onPress: async () => {
          try { await leaveCommunity(community); router.dismissAll?.(); router.replace('/(tabs)') } catch (e) { Alert.alert(q('qgroup.comm.exitFailed'), errorMessage(e)) }
        } }
      ], { cancelable: true })
      return
    }
    // TC-97: "Leave Group?" — Cancel keeps you in; Leave Group leaves (shared flow: no duplicates, offline-safe).
    Alert.alert(lv('leave.title'), `${lv('leave.body')} ${par('par.exitSilently')}`, [
      { text: lv('leave.cancel'), style: 'cancel' },
      { text: lv('leave.confirm'), style: 'destructive', onPress: async () => {
        try { await leaveGroup(id!); router.dismissAll?.(); router.replace('/(tabs)') }
        catch (e) { Alert.alert(tr('group.couldNotLeave'), errorMessage(e)) }
      } }
    ], { cancelable: true })
  }
  function deleteGroup() {
    Alert.alert(tr('group.deleteQ'), tr('group.deleteHint'), [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: tr('common.delete'), style: 'destructive', onPress: async () => { try { await groupsApi.remove(id!); refresh(); router.replace('/(tabs)') } catch (e) { Alert.alert(tr('group.couldNotDelete'), errorMessage(e)) } } }
    ])
  }

  const lock = useChatLockToggle(chatKey, group.data?.name ?? tr('group.default'))
  const data = members.data ?? []
  // 15 Dec (owner): online / last seen under each member (only what that member's own privacy shows me).
  const presenceQ = useQuery({ queryKey: ['group', id, 'presence'], queryFn: () => groupPresenceApi.of(id!), enabled: !!id, refetchInterval: 30_000, staleTime: 15_000, retry: false })
  const presenceOf = new Map((presenceQ.data ?? []).map((p) => [p.userId, p]))
  const sorted = [...data].sort((a, b) => rank(a.role) - rank(b.role) || nameOfMember(a).localeCompare(nameOfMember(b)))
  const view = visibleMembers(sorted, (m) => (m.userId === myId ? tr('common.you') : nameOfMember(m)), memberQ, membersExpanded)
  const canAdd = !!myRole && (isAdmin || !group.data?.onlyAdminsInvite)
  // A community's announcement group links back to its community (from the cached communities list).
  const circles = useQuery({ queryKey: ['circles'], queryFn: async () => (await circlesApi.mine('ACTIVE', 0, 100)).items, staleTime: 60_000 })
  const community = communityOfGroup(circles.data, id ?? '')
  function runQuick(a: QuickAction) {
    if (!id) return
    if (a === 'audio') startGroupCall(id, 'AUDIO')
    else if (a === 'video') startGroupCall(id, 'VIDEO')
    else if (a === 'add') setAdding(true)
    else {
      // Message: back to the group chat when that's where Group info was opened from, otherwise open it.
      const st = nav.getState() as { index: number; routes: { name: string; params?: { id?: string } }[] } | undefined
      const prev = st && st.index > 0 ? st.routes[st.index - 1] : undefined
      if (prev?.name === 'chat/[id]' && prev.params?.id === id) router.back()
      else router.push({ pathname: '/chat/[id]', params: { id, kind: 'group' } })
    }
  }

  return (
    <Screen>
      <Header title={tr('group.title')} onBack={() => router.back()} right={<Row gap={4}>{!!id && !!myRole && <VoiceChatHeaderButton groupId={id} />}{isAdmin && <IconButton name="create-outline" onPress={() => setEditing(true)} />}</Row>} />
      <ScrollView contentContainerStyle={{ paddingBottom: t.spacing.xl }}>
        <View style={{ alignItems: 'center', paddingTop: t.spacing.lg, paddingBottom: t.spacing.md, gap: 4 }}>
          {/* 5 Dec (owner): tap the photo to see it full screen; admins change it with the camera button. */}
          <View collapsable={false}>
            <Pressable onPress={() => usePhotoUi.getState().openFull({ kind: 'group', id: id!, name: group.data?.name ?? '' })} accessibilityRole="imagebutton" accessibilityLabel={group.data?.name ?? ''}>
              <GroupAvatar groupId={id!} size={120} avatarUpdatedAt={group.data?.avatarUpdatedAt} />
            </Pressable>
            {isAdmin && (
              <Pressable onPress={changePhoto} disabled={photoBusy} accessibilityRole="button" hitSlop={6}
                style={{ position: 'absolute', right: -2, bottom: -2, width: 36, height: 36, borderRadius: 18, backgroundColor: FEATURE.chats, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: t.colors.bg }}>
                {photoBusy ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="camera" size={18} color="#fff" />}
              </Pressable>
            )}
          </View>
          {isAdmin && !!group.data?.avatarUpdatedAt && !photoBusy && (
            <Pressable onPress={removePhoto}><Txt size="sm" color={t.colors.danger} weight="600">{tr('group.removePhoto')}</Txt></Pressable>
          )}
          <Txt size="xl" weight="800" style={{ marginTop: 8, textAlign: 'center', paddingHorizontal: 24 }}>{group.data?.name ?? tr('group.default')}</Txt>
          <Txt muted>{r5('r5.gi.line', { n: group.data?.memberCount ?? data.length })}</Txt>
          {/* 6 Dec redesign: round quick actions under the photo (WhatsApp-style). */}
          <Row gap={10} style={{ marginTop: t.spacing.md, paddingHorizontal: t.spacing.lg, justifyContent: 'center', flexWrap: 'wrap' }}>
            {quickActions({ canAdd: canAdd, video: FEATURES.videoCalls, member: !!myRole }).map((a) => (
              <QuickButton key={a} icon={QUICK_ICON[a]} label={a === 'message' ? t28('t28.info.message') : r5(`r5.gi.${a}`)} onPress={() => runQuick(a)} />
            ))}
          </Row>
        </View>

        {/* Description: shown in its own card; admins get "Add group description" when there is none. */}
        {(!!group.data?.description || isAdmin) && (
          <Card style={{ marginHorizontal: t.spacing.lg, marginBottom: t.spacing.md }}>
            <Pressable onPress={() => { if (isAdmin) setEditing(true) }} disabled={!isAdmin} accessibilityRole={isAdmin ? 'button' : undefined}>
              {group.data?.description
                ? <Txt>{group.data.description}</Txt>
                : <Txt weight="600" color={FEATURE.chats}>{r5('r5.gi.addDesc')}</Txt>}
              {!!createdOnLabel(group.data?.createdAt) && <Txt size="sm" muted style={{ marginTop: 6 }}>{rm('rmisc.group.createdOn').replace('{date}', createdOnLabel(group.data?.createdAt)!)}</Txt>}
            </Pressable>
          </Card>
        )}

        {!!community && (
          <Card style={{ marginHorizontal: t.spacing.lg, marginBottom: t.spacing.md, padding: 0, overflow: 'hidden' }}>
            <MenuItem icon="people-circle-outline" label={r5('r5.gi.partOf', { name: community.name })} color={FEATURE.circles}
              onPress={() => router.push({ pathname: '/circle/[id]', params: { id: community.id } })} />
          </Card>
        )}

        {!!id && !!myRole && (
          <Card style={{ marginHorizontal: t.spacing.lg, padding: 0, overflow: 'hidden', marginBottom: t.spacing.md }}>
            <VoiceChatCard groupId={id} />
          </Card>
        )}

        <Card style={{ marginHorizontal: t.spacing.lg, padding: 0, overflow: 'hidden' }}>
          <MenuItem icon="images-outline" label={tr('chat.menu.media')} onPress={() => router.push({ pathname: '/media/[id]', params: { id: id!, kind: 'group' } })} />
          <Divider />
          {/* 29 Dec (tester): no "Storage used" on info pages — it lives in Settings → Storage. */}
          <MenuItem icon="options-outline" label={px('px.groupSettings')} onPress={() => router.push({ pathname: '/group/settings/[id]', params: { id: id! } } as never)} />
          <Divider />
          {/* 15 Dec (tester TC10): this group's own message tone and vibration. */}
          <MenuItem icon="notifications-outline" label={rc('rcon.info.notifications')} onPress={() => router.push({ pathname: '/contact/notifications', params: { id: id!, name: group.data?.name ?? '', kind: 'group' } } as never)} />
          <Divider />
          <MenuItem icon={muted ? 'volume-mute' : 'volume-mute-outline'}
            label={muted ? (mutedUntil === -1 ? q('qgroup.mute.on') : q('qgroup.mute.until', { time: dateTimeLabel(new Date(mutedUntil!).toISOString()) })) : q('qgroup.mute.row')}
            onPress={() => { if (muted) unmute(chatKey); else setMuting(true) }} />
          <Divider />
          <InfoRow icon="timer-outline" title={r23('rc23.dm.row')} sub={timerText(ttl, r23)}
            onPress={() => router.push({ pathname: '/chat/disappearing', params: { id: id!, kind: 'group' } } as never)} />
          <Divider />
          <InfoRow icon={lock.locked ? 'lock-closed' : 'lock-closed-outline'} title={r23('rc23.lock.row')} sub={r23(lock.locked ? 'rc23.lock.on' : 'rc23.lock.off')}
            onPress={() => { void lock.toggle() }} trailing={<OnOffPill on={lock.locked} />} />
          {/* 5 Dec (owner): Pin, Favourites, Starred and Export moved here from the group chat's ⋮ menu. */}
          <Divider />
          <InfoRow icon={pinned ? 'pin' : 'pin-outline'} title={tr('chat.menu.pin')} sub={r23(pinned ? 'rc23.lock.on' : 'rc23.lock.off')}
            onPress={() => useChatPrefs.getState().togglePin(chatKey)} trailing={<OnOffPill on={pinned} />} />
          <Divider />
          <InfoRow icon={favorite ? 'heart' : 'heart-outline'} title={tr('chat.menu.favorite')} sub={r23(favorite ? 'rc23.lock.on' : 'rc23.lock.off')}
            onPress={() => useChatPrefs.getState().toggleFavorite(chatKey)} trailing={<OnOffPill on={favorite} />} />
          <Divider />
          <MenuItem icon="star-outline" label={par('par.starred')} onPress={() => router.push({ pathname: '/starred', params: { key: chatKey } } as never)} />
          <Divider />
          <MenuItem icon="share-outline" label={par('par.export')} onPress={() => {
            const byId = new Map(sorted.map((m) => [m.userId, nameOfMember(m)]))
            void exportConversation(chatKey, group.data?.name ?? '', (uid) => byId.get(uid) ?? '')
          }} />
        </Card>

        {/* Members: Add / Invite link first, then the first members with "View all", and a search when it's long. */}
        <Row style={{ paddingHorizontal: t.spacing.lg, marginTop: t.spacing.lg, marginBottom: 6 }}>
          <Txt weight="700" size="sm" muted style={{ flex: 1 }}>{sorted.length} {tr('group.membersHeader')}</Txt>
          {showMemberSearch(sorted.length) && (
            <IconButton name={memberSearchOpen ? 'close' : 'search'} size={20} label={r5('r5.gi.searchMembers')}
              onPress={() => { setMemberSearchOpen((o) => !o); setMemberQ('') }} />
          )}
        </Row>
        <Card style={{ marginHorizontal: t.spacing.lg, padding: 0, overflow: 'hidden' }}>
          {memberSearchOpen && (
            <View style={{ paddingHorizontal: t.spacing.md, paddingVertical: 8 }}>
              <TextInput value={memberQ} onChangeText={setMemberQ} placeholder={r5('r5.gi.searchMembers')} placeholderTextColor={t.colors.textFaint} autoFocus
                style={{ color: t.colors.text, backgroundColor: t.colors.surfaceAlt, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 }} />
            </View>
          )}
          {canAdd && !memberQ.trim() && (
            <>
              <MenuItem icon="person-add" label={tr('group.addMembers')} color={FEATURE.chats} onPress={() => setAdding(true)} />
              <Divider />
              <MenuItem icon="link" label={par('par.link.title')} color={FEATURE.chats} onPress={() => router.push({ pathname: '/group/link/[id]', params: { id: id! } } as never)} />
              <Divider />
            </>
          )}
          {view.shown.map((m, i) => (
            <View key={m.userId}>
              {i > 0 && <Divider />}
              <Pressable onPress={() => memberActions(m)} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                <Row gap={12}>
                  <PeerAvatar name={nameOfMember(m)} id={m.userId} size={44} />
                  <View style={{ flex: 1 }}>
                    <Row gap={4}><Txt weight="600" style={{ flexShrink: 1 }} numberOfLines={1}>{m.userId === myId ? tr('common.you') : nameOfMember(m)}</Txt><VerifiedMark userId={m.userId} size={BADGE_SIZE.list} /></Row>
                    {(() => {
                      const p = m.userId === myId ? null : presenceOf.get(m.userId)
                      const line = p ? presenceLine(p.online, p.lastSeenAt, px, currentLocale()) : null
                      return line ? <Txt size="xs" color={p?.online ? FEATURE.calls : t.colors.textMuted} numberOfLines={1}>{line}</Txt> : null
                    })()}
                  </View>
                  {m.role !== 'MEMBER' && (
                    <View style={{ paddingHorizontal: 10, paddingVertical: 3, borderRadius: 8, backgroundColor: m.role === 'OWNER' ? FEATURE.circles : t.colors.surfaceAlt }}>
                      <Txt size="xs" weight="700" color={m.role === 'OWNER' ? '#fff' : t.colors.textMuted}>{m.role === 'OWNER' ? tr('group.owner') : tr('group.admin')}</Txt>
                    </View>
                  )}
                </Row>
              </Pressable>
            </View>
          ))}
          {!!memberQ.trim() && view.shown.length === 0 && <Txt muted style={{ padding: t.spacing.md, textAlign: 'center' }}>{r5('r5.gi.noMatch')}</Txt>}
          {view.more > 0 && (
            <><Divider /><MenuItem icon="chevron-down" label={r5('r5.gi.viewAll', { n: view.more })} color={FEATURE.chats} onPress={() => setMembersExpanded(true)} /></>
          )}
          {membersExpanded && !memberQ.trim() && sorted.length > MEMBERS_PREVIEW && (
            <><Divider /><MenuItem icon="chevron-up" label={r5('r5.gi.showLess')} color={FEATURE.chats} onPress={() => setMembersExpanded(false)} /></>
          )}
        </Card>

        <Card style={{ marginHorizontal: t.spacing.lg, marginTop: t.spacing.lg, padding: 0, overflow: 'hidden' }}>
          <MenuItem icon="exit-outline" label={tr('group.leave')} color={t.colors.danger} onPress={() => void leave()} />
          <Divider />
          <MenuItem icon="flag-outline" label={par('par.reportGroup')} color={t.colors.danger} onPress={() => setReporting(true)} />
          {isOwner && <><Divider /><MenuItem icon="trash-outline" label={tr('group.delete')} color={t.colors.danger} onPress={deleteGroup} /></>}
        </Card>
      </ScrollView>

      <ReportSheet target={reporting && id ? { kind: 'group', groupId: id, name: group.data?.name ?? '' } : null} onClose={() => setReporting(false)} onDone={({ exited }) => { if (exited) { refresh(); router.dismissAll?.(); router.replace('/(tabs)') } }} />
      <EditGroupModal
        visible={editing}
        name={group.data?.name ?? ''}
        description={group.data?.description ?? ''}
        onClose={() => setEditing(false)}
        onSave={async (name, description) => {
          await groupsApi.update(id!, { name, description, expectedVersion: group.data?.version })
          setEditing(false); refresh()
        }}
      />
      <AddMembersModal
        visible={adding}
        existing={new Set(data.map((m) => m.userId))}
        onClose={() => setAdding(false)}
        onAdd={async (ids) => { const r = await groupsApi.invite(id!, ids); setAdding(false); members.refetch(); refresh(); if ((r as { invited?: number }).invited) Alert.alert(par('par.invites.title'), par('par.addedInvited', { n: (r as { invited?: number }).invited ?? 0 })) }}
      />
      <MemberActionSheet title={actionsFor ? nameOfMember(actionsFor) : null} actions={actionsOf(actionsFor)} onClose={() => setActionsFor(null)} />
      <MuteDurationSheet chatKey={chatKey} visible={muting} onClose={() => setMuting(false)} />
      <PhotoCropper source={cropSource} onCancel={() => setCropSource(null)} onDone={(p) => void uploadCropped(p)} />
    </Screen>
  )
}

const QUICK_ICON: Record<QuickAction, keyof typeof Ionicons.glyphMap> = { audio: 'call-outline', video: 'videocam-outline', add: 'person-add-outline', message: 'chatbubble-outline' }

/** A round quick-action button with its label underneath (under the group photo). */
function QuickButton({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [{ width: 76, paddingVertical: 10, borderRadius: 14, alignItems: 'center', gap: 4, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Ionicons name={icon} size={22} color={FEATURE.chats} />
      <Txt size="sm" weight="600">{label}</Txt>
    </Pressable>
  )
}

function rank(role: GroupRole): number { return role === 'OWNER' ? 0 : role === 'ADMIN' ? 1 : 2 }

function MenuItem({ icon, label, color, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; color?: string; onPress: () => void }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [{ paddingHorizontal: t.spacing.lg, paddingVertical: 14 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Row gap={14}><Ionicons name={icon} size={22} color={color ?? t.colors.text} /><Txt weight="600" color={color}>{label}</Txt></Row>
    </Pressable>
  )
}

function EditGroupModal({ visible, name, description, onClose, onSave }:
  { visible: boolean; name: string; description: string; onClose: () => void; onSave: (name: string, description: string) => Promise<void> }) {
  const t = useTheme()
  const tr = useT()
  const [n, setN] = useState('')
  const [d, setD] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} onShow={() => { setN(name); setD(description); setErr(null) }}>
      <Screen padded>
        <Row style={{ paddingVertical: t.spacing.md }}><Txt size="xl" weight="800" style={{ flex: 1 }}>{tr('group.edit')}</Txt><IconButton name="close" onPress={onClose} /></Row>
        <Field label={tr('group.name')} value={n} onChangeText={setN} maxLength={80} autoFocus />
        <Field label={tr('group.description')} value={d} onChangeText={setD} maxLength={200} style={{ marginTop: t.spacing.md }} />
        {err && <Txt color={t.colors.danger} size="sm" style={{ marginTop: 8 }}>{err}</Txt>}
        <Button title={tr('common.save')} variant="gradient" style={{ marginTop: t.spacing.lg }} loading={busy} disabled={n.trim().length < 1}
          onPress={async () => { setBusy(true); setErr(null); try { await onSave(n.trim(), d.trim()) } catch (e) { setErr(errorMessage(e)) } finally { setBusy(false) } }} />
      </Screen>
    </Modal>
  )
}

function AddMembersModal({ visible, existing, onClose, onAdd }:
  { visible: boolean; existing: Set<string>; onClose: () => void; onAdd: (ids: string[]) => Promise<void> }) {
  const tr = useT()
  // 21 Dec (tester row 1): tick boxes, search and "Select all"; everyone picked is added together.
  return <PeoplePicker visible={visible} exclude={existing} title={tr('group.addMembers')} onClose={onClose} onDone={onAdd} />
}
