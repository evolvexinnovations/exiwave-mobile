import { useState } from 'react'
import { useR5T } from '../../core/i18n/extra/r1205'
import { presenceApi } from '../../modules/presence'
import { optionsAlert } from '../../ui/OptionsAlert'
import { useMessageStore } from '../../features/chat/messageStore'
import { useMediaVisibility, type MediaVisibility } from '../../features/chat/mediaVisibility'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { mediaCountOf } from '../../features/contacts/contactInfoExtras'
import { usePhotoUi } from '../../features/contacts/ProfilePhoto'
import { exportConversation } from '../../features/chat/exportConversation'
import { ReportSheet } from '../../features/chat/ReportSheet'
import { useParT } from '../../core/i18n/extra/parity'
import { View, ScrollView, Pressable, Alert, Switch, KeyboardAvoidingView, Platform } from 'react-native'
import { Modal } from '../../ui/SheetModal'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useScreenGuard } from '../../core/screenGuard'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Header, Card, Divider, IconButton, Field, Button } from '../../ui/components'
import { PhotoAvatar, GroupAvatar } from '../../ui/PhotoAvatar'
import { useTheme, FEATURE } from '../../ui/theme'
import { FEATURES } from '../../core/config'
import { usersApi } from '../../modules/users'
import { contactsApi } from '../../modules/contacts'
import { useContacts } from '../../hooks/useMe'
import { useAuthStore } from '../../core/auth/authStore'
import { useCallStore } from '../../core/calls/callStore'
import { authenticateForChat } from '../../core/chatLock'
import { errorMessage } from '../../shared/errors'
import { useT } from '../../core/i18n'
import { useFxhT } from '../../core/i18n/extra/fixesHome'
import { useRConT } from '../../core/i18n/extra/r1123Contacts'
import { useNotif1215T } from '../../core/i18n/extra/notif1215'
import { useChatPrefs, disappearLabel } from '../../features/chat/chatPrefs'
import { useSavedContacts } from '../../features/contacts/savedContacts'
import { usePhonebook } from '../../features/contacts/phonebook'
import { useCommonGroups } from '../../features/contacts/commonGroups'
import { saveContactEverywhere } from '../../features/contacts/addContact'
import { showSaveOutcome } from '../../features/contacts/saveOutcomeAlert'
import { contactTitle, isUnknownNumber } from '../../features/contacts/contactInfoModel'
import { VerifiedMark, VerifiedBadge, BADGE_SIZE } from '../../features/verified/VerifiedBadge'
import { useBusinessOf } from '../../features/business/useBusiness'
import { useT1229 } from '../../core/i18n/extra/tester1229'

/**
 * Contact Info (WhatsApp-style), reached from the chat header's name/photo. Holds the chat options that
 * used to crowd the chat's ⋮ menu (row 53, 23 Nov): Media, links and docs · Notifications (per-contact
 * tones, row 50) · Mute · Pin · Favorites · Lock chat (row 51) · Disappearing messages · Groups in common.
 * A number you never saved shows "Add to Contacts" (not "Edit name", rows 77–78); saving writes the
 * name to ExiWave and the phone's Contacts app (rows 79–80).
 */
export default function ContactInfo() {
  const t = useTheme()
  const tr = useT()
  const rc = useRConT()
  const nt = useNotif1215T()
  const par = useParT()
  const [reporting, setReporting] = useState(false)
  useScreenGuard('contact')
  const router = useRouter()
  const qc = useQueryClient()
  const { id } = useLocalSearchParams<{ id: string }>()
  const key = `direct:${id}`
  // 2 Dec: your own info (from Message yourself) — no calling, blocking or reporting yourself (seen on the phone).
  const isSelf = useAuthStore((s) => !!id && s.userId === id)
  const business = useBusinessOf(isSelf ? null : id)
  const t9 = useT1229()
  const { byId } = useContacts()
  const contact = id ? byId.get(id) : undefined
  const startCall = useCallStore((s) => s.startOutgoing)
  const [renaming, setRenaming] = useState(false)
  const saved = useSavedContacts((st) => st.items.find((x) => x.userId === id))
  const pbName = usePhonebook((s) => (id ? s.names[id] : undefined))
  const common = useCommonGroups(id)

  // Chat options (same on-device prefs the chat screen uses).
  const prefs = useChatPrefs()
  const locked = prefs.locked.includes(key)
  const ttl = prefs.disappearing[key] ?? 0

  const profile = useQuery({ queryKey: ['profile', id], queryFn: () => usersApi.profile(id!), enabled: !!id })
  const number = profile.data?.phoneNumber ?? null
  const names = { alias: contact?.alias, phonebook: pbName, saved: saved?.name }
  const unknown = !isSelf && isUnknownNumber(names)
  // Phone-number-first: the name you saved (ExiWave, phone book, or saved in ExiWave), else the number.
  // 30 Dec (owner: a workflow/business showed "ExiWave user"): a business shows its business name (the one ExiWave
  // verifies), unless you saved it under a name of your own — same as the chat list and chat header (names.ts).
  const name = business && !names.alias && !names.phonebook && !names.saved
    ? (business.displayName || tr('common.exiUser'))
    : contactTitle(names, number, business?.displayName || tr('common.exiUser'))
  const about = contact?.about || profile.data?.about
  // 5 Dec (owner mockup): online dot on the photo, the count on "Media, links & docs", Media visibility, Kept messages.
  const r5 = useR5T()
  const presence = useQuery({ queryKey: ['presence', id], queryFn: () => presenceApi.of(id!), enabled: !!id, refetchInterval: 30_000, staleTime: 15_000 })
  const online = !!presence.data?.online
  const mediaCount = useMessageStore((s) => mediaCountOf(s.byConversation[`direct:${id}`]))
  const keptCount = useMessageStore((s) => (s.byConversation[`direct:${id}`] ?? []).filter((m) => m.kept && !m.deleted).length)
  const visibility: MediaVisibility = useMediaVisibility((s) => s.byChat[`direct:${id}`] ?? 'default')
  const globalSave = useAppPrefs((s) => s.saveToGallery)
  function chooseVisibility() {
    const setV = (v: MediaVisibility) => useMediaVisibility.getState().set(`direct:${id}`, v)
    // 28 Dec (tester row 10): a plain 3-button alert can't be dismissed on Android, so swiping back looked frozen.
    // The options sheet (4 choices incl. Cancel) closes on back / swipe / tapping outside.
    optionsAlert(r5('r5.ci.visibility'), r5('r5.ci.visibilityHint'), [
      { text: r5('r5.ci.default', { v: globalSave ? r5('r5.ci.on') : r5('r5.ci.off') }), onPress: () => setV('default') },
      { text: r5('r5.ci.on'), onPress: () => setV('on') },
      { text: r5('r5.ci.off'), onPress: () => setV('off') },
      { text: tr('common.cancel'), style: 'cancel' },
    ])
  }

  const fx = useFxhT()
  // Blocking someone who isn't a saved contact never showed up in the contacts list, so the button kept
  // saying "Block". The block list is the source of truth; the last action shows at once until it reloads.
  const blocks = useQuery({ queryKey: ['blocks'], queryFn: async () => (await contactsApi.blocks(0, 200)).items, enabled: !!id })
  const [blockedNow, setBlockedNow] = useState<boolean | null>(null)
  // 12 Dec: only MY block list counts (contact.blocked is true in either direction - the person I'm looking at may
  // have blocked me, which must never show here as "Unblock").
  const blocked = blockedNow ?? (blocks.data ? blocks.data.some((b) => b.userId === id) : false)

  const refresh = () => { qc.invalidateQueries({ queryKey: ['contacts'] }); qc.invalidateQueries({ queryKey: ['profile', id] }); qc.invalidateQueries({ queryKey: ['blocks'] }) }
  const failed = (e: unknown) => Alert.alert(fx('fxh.actionFailed'), errorMessage(e))

  function addToContacts() {
    if (!id) return
    if (!number) { setRenaming(true); return }
    router.push({ pathname: '/contact/save', params: { mode: 'add', userId: id, phones: JSON.stringify([number]) } })
  }
  async function saveName(v: string) {
    if (!id) return
    if (!number) { await contactsApi.add(id, v); setRenaming(false); refresh(); return }
    const o = await saveContactEverywhere({ name: v, phone: number, userId: id })
    setRenaming(false)
    refresh()
    showSaveOutcome(o)
  }
  async function removeContact() { if (id) { try { await contactsApi.remove(id); refresh() } catch (e) { failed(e) } } }
  function toggleBlock() {
    if (!id) return
    // 17 Dec (tester TC46): the block popup says what blocking does (ExiWave popup design).
    Alert.alert(blocked ? `${tr('common.unblock')} ${name}?` : `${tr('common.block')} ${name}?`, blocked ? undefined : tr('chat.blockHint'), [
      { text: tr('common.cancel'), style: 'cancel' },
      {
        text: blocked ? tr('common.unblock') : tr('common.block'), style: blocked ? 'default' : 'destructive',
        onPress: async () => {
          try {
            if (blocked) await contactsApi.unblock(id); else await contactsApi.block(id)
            setBlockedNow(!blocked)
            refresh()
          } catch (e) { failed(e) }
        }
      }
    ])
  }
  // Same rule as the chat's own lock: unlocking or locking needs the phone's biometrics / screen lock.
  async function toggleLock() {
    if (locked) { if (await authenticateForChat(name)) prefs.toggleLock(key); return }
    if (await authenticateForChat(name, true)) prefs.toggleLock(key)
    else Alert.alert(tr('chat.lockTitle'), rc('rcon.info.lockNeedsScreenLock'))
  }

  return (
    <Screen>
      <Header title={tr('contact.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ paddingBottom: t.spacing.xl * 2 }}>
        <View style={{ alignItems: 'center', paddingVertical: t.spacing.lg, paddingHorizontal: t.spacing.lg, gap: 6 }}>
          {/* 5 Dec (owner): the photo opens full screen, the name above it. */}
          {/* About, as a speech bubble above the photo (5 Dec mockup). */}
          {!!about && (
            <View style={{ alignItems: 'center', marginBottom: 4, maxWidth: '86%' }}>
              <View style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.border, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 }}>
                <Txt size="sm" style={{ textAlign: 'center' }} numberOfLines={3} selectable>{about}</Txt>
              </View>
              <View style={{ width: 12, height: 12, marginTop: -7, backgroundColor: t.colors.card, borderRightWidth: 1, borderBottomWidth: 1, borderColor: t.colors.border, transform: [{ rotate: '45deg' }] }} />
            </View>
          )}
          <Pressable onPress={() => usePhotoUi.getState().openFull({ kind: 'direct', id: id!, name })} accessibilityRole="imagebutton" accessibilityLabel={name}>
            <PhotoAvatar name={name} id={id!} size={110} avatarUpdatedAt={profile.data?.avatarUpdatedAt} />
            {online && !isSelf && <View accessibilityLabel={r5('r5.ci.online')} style={{ position: 'absolute', right: 8, bottom: 8, width: 20, height: 20, borderRadius: 10, backgroundColor: '#22C55E', borderWidth: 3, borderColor: t.colors.bg }} />}
          </Pressable>
          {/* 11 Dec: blue verified badge (server-driven, see features/verified) next to the name, profile size. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 8, maxWidth: '100%' }}>
            <Txt size="xl" weight="800" style={{ textAlign: 'center', flexShrink: 1 }} numberOfLines={2} selectable>{name}</Txt>
            {business?.verified ? <VerifiedBadge size={BADGE_SIZE.profile} /> : <VerifiedMark userId={id} size={BADGE_SIZE.profile} />}
          </View>
          {/* 29 Dec (tester row 62): a business shows "Business account" and, when ExiWave verified it, the blue "Verified business". */}
          {!!business && (
            <Row gap={8} style={{ flexWrap: 'wrap', justifyContent: 'center', marginTop: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 28, borderRadius: 14, backgroundColor: t.colors.accentSoft, borderWidth: 1, borderColor: t.colors.glassBorder }}>
                <Ionicons name="briefcase-outline" size={14} color={t.colors.primary} />
                <Txt size="sm" weight="700" color={t.colors.primary}>{t9('ci.bizAccount')}</Txt>
              </View>
              {business.verified && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 28, borderRadius: 14, backgroundColor: 'rgba(29,124,242,0.10)' }}>
                  <VerifiedBadge size={15} />
                  <Txt size="sm" weight="700" color="#1D7CF2">{t9('ci.verifiedBiz')}</Txt>
                </View>
              )}
            </Row>
          )}
          {!!number && name !== number && !business && <Txt muted selectable>{number}</Txt>}
          {unknown && <Txt size="sm" faint>{rc('rcon.info.notSaved')}</Txt>}
          {/* Your private note, from "Save contact" (kept on this phone). */}
          {!!saved?.note && <Row gap={6} style={{ marginTop: 4, paddingHorizontal: t.spacing.xl }}><Ionicons name="document-text-outline" size={14} color={t.colors.textFaint} /><Txt muted size="sm" style={{ flexShrink: 1 }}>{saved.note}</Txt></Row>}
        </View>

        {/* Quick actions — 17 Dec (tester TC13): Message · Audio · Video only (Search removed; search stays in the chat's ⋮ menu). */}
        <Row style={{ justifyContent: 'center', gap: t.spacing.xl * 1.5, paddingBottom: t.spacing.lg, flexWrap: 'wrap' }}>
          <Action icon="chatbubble" label={tr('common.message')} color={FEATURE.chats} onPress={() => router.dismissTo({ pathname: '/chat/[id]', params: { id: id!, kind: 'direct' } })} />
          {/* 29 Dec (tester row 62): a business can't be called or saved as a contact. */}
          {!isSelf && !business && <Action icon="call" label={tr('contact.audio')} color={FEATURE.calls} onPress={() => startCall(id!, 'AUDIO')} />}
          {FEATURES.videoCalls && !isSelf && !business && <Action icon="videocam" label={tr('contact.video')} color={FEATURE.calls} onPress={() => startCall(id!, 'VIDEO')} />}
          {unknown && !isSelf && !business && <Action icon="person-add" label={rc('rcon.info.addToContacts')} color={FEATURE.circles} onPress={addToContacts} />}
        </Row>

        <Card style={{ marginHorizontal: t.spacing.lg, padding: 0, overflow: 'hidden', marginBottom: t.spacing.md }}>
          <MenuItem icon="images-outline" label={rc('rcon.info.media')} value={mediaCount > 0 ? String(mediaCount) : undefined} onPress={() => router.push({ pathname: '/media/[id]', params: { id: id!, kind: 'direct' } })} />
          <Divider />
          {/* 5 Dec: Starred and Export moved here from the chat's ⋮ menu. */}
          <MenuItem icon="star-outline" label={par('par.starred')} onPress={() => router.push({ pathname: '/starred', params: { key } } as never)} />
          <Divider />
          <MenuItem icon="share-outline" label={par('par.export')} onPress={() => { void exportConversation(key, name, () => name) }} />
          <Divider />
          {/* 29 Dec (tester): no "Storage used" on info pages — it lives in Settings → Storage. */}
          <MenuItem icon="image-outline" label={r5('r5.ci.visibility')} value={visibility === 'on' ? r5('r5.ci.on') : visibility === 'off' ? r5('r5.ci.off') : r5('r5.ci.default', { v: globalSave ? r5('r5.ci.on') : r5('r5.ci.off') })} onPress={chooseVisibility} />
          <Divider />
          <MenuItem icon="bookmark-outline" label={r5('r5.ci.kept')} value={keptCount > 0 ? String(keptCount) : undefined} onPress={() => router.push({ pathname: '/starred', params: { key, kept: '1' } } as never)} />
        </Card>

        {/* 15 Dec (tester TC10, owner mockup): Notifications in its own highlighted card — this contact's notification
            tone, caller tone and vibration. Mute / pin / favourite stay on the chat list. */}
        {!isSelf && (
          <Pressable onPress={() => router.push({ pathname: '/contact/notifications', params: { id: id!, name, kind: 'direct', ...(number ? { number } : {}) } } as never)}
            accessibilityRole="button" accessibilityLabel={nt('nt15.row')} accessibilityHint={nt('nt15.rowHint')}
            style={({ pressed }) => [{ marginHorizontal: t.spacing.lg, marginBottom: t.spacing.md, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 14, borderRadius: 20, borderWidth: 1.5, borderColor: t.colors.primary, backgroundColor: t.colors.card }, pressed && { opacity: 0.8 }]}>
            <Ionicons name="notifications-outline" size={24} color={t.colors.text} />
            <View style={{ flex: 1 }}>
              <Txt weight="800">{nt('nt15.row')}</Txt>
              <Txt size="sm" muted>{nt('nt15.rowHint')}</Txt>
            </View>
            <Ionicons name="chevron-forward" size={20} color={t.colors.textFaint} />
          </Pressable>
        )}

        {/* 12 Dec (owner): the Notifications / Mute / Pin / Favorites box is removed from Contact info. Mute, pin and
            favourite stay on the chat list (long-press a chat, or select it). */}
        {/* 5 Dec (owner mockup): the chat's privacy, together and outlined — Lock chat, Disappearing messages, Encryption. */}
        <Card style={{ marginHorizontal: t.spacing.lg, padding: 0, overflow: 'hidden', marginBottom: t.spacing.md, borderWidth: 1.5, borderColor: t.colors.primary }}>
          <ToggleItem icon={locked ? 'lock-closed' : 'lock-closed-outline'} label={rc('rcon.info.lock')} hint={rc('rcon.info.lockHint')} value={locked} onToggle={() => { void toggleLock() }} />
          {!isSelf && <>
          <Divider />
          <MenuItem icon="timer-outline" label={rc('rcon.info.disappearing')} value={ttl > 0 ? disappearLabel(ttl) : rc('rcon.info.off')}
            onPress={() => router.push({ pathname: '/chat/disappearing', params: { id: id!, kind: 'direct' } })} />
          <Divider />
          <MenuItem icon="shield-checkmark-outline" label={tr('chat.menu.encryption')} color={FEATURE.calls} onPress={() => router.push({ pathname: '/verify/[id]', params: { id: id! } })} />
          </>}
        </Card>
        {!isSelf && <>

        {/* 29 Dec (tester row 64): no Groups in common for a business account. */}
        {!business && (<>
        {/* Groups in common (row 72): "Evolve X Innovations" or "No common groups". */}
        <Txt muted weight="700" size="sm" style={{ paddingHorizontal: t.spacing.lg + 4, paddingBottom: 6 }}>{rc('rcon.info.commonTitle')}</Txt>
        <Card style={{ marginHorizontal: t.spacing.lg, padding: 0, overflow: 'hidden', marginBottom: t.spacing.md }}>
          {common.groups === null
            ? <Txt muted size="sm" style={{ padding: t.spacing.lg }}>…</Txt>
            : common.groups.length === 0
              ? <Txt muted size="sm" style={{ padding: t.spacing.lg }}>{rc('rcon.info.noCommon')}</Txt>
              : common.groups.map((g, i) => (
                <View key={g.id}>
                  {i > 0 && <Divider />}
                  <Pressable onPress={() => router.push({ pathname: '/chat/[id]', params: { id: g.id, kind: 'group' } })} accessibilityRole="button"
                    style={({ pressed }) => [{ paddingHorizontal: t.spacing.lg, paddingVertical: 10 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                    <Row gap={12}>
                      <GroupAvatar groupId={g.id} size={36} />
                      <Txt weight="600" numberOfLines={1} style={{ flex: 1 }}>{g.name}</Txt>
                    </Row>
                  </Pressable>
                </View>
              ))}
        </Card>
        </>)}

        <Card style={{ marginHorizontal: t.spacing.lg, padding: 0, overflow: 'hidden' }}>
          {unknown
            ? <MenuItem icon="person-add-outline" label={rc('rcon.info.addToContacts')} color={FEATURE.chats} onPress={addToContacts} />
            : <MenuItem icon="create-outline" label={rc('rcon.info.editName')} onPress={() => setRenaming(true)} />}
          <Divider />
          <MenuItem icon={blocked ? 'checkmark-circle-outline' : 'ban-outline'} label={blocked ? tr('common.unblock') : tr('common.block')} color={t.colors.danger} onPress={toggleBlock} />
          <Divider />
          <MenuItem icon="flag-outline" label={par('par.reportUser')} color={t.colors.danger} onPress={() => setReporting(true)} />
          {contact && <><Divider /><MenuItem icon="trash-outline" label={tr('contact.remove')} color={t.colors.danger} onPress={removeContact} /></>}
        </Card>
        </>}
      </ScrollView>

      <ReportSheet target={reporting && id ? { kind: 'user', userId: id, name } : null} onClose={() => setReporting(false)} onDone={({ blocked: b }) => { if (b) { setBlockedNow(true); refresh() } }} />
      <RenameModal visible={renaming} current={unknown ? '' : name} title={unknown ? rc('rcon.info.addToContacts') : rc('rcon.info.editName')} onClose={() => setRenaming(false)} onSave={saveName} />
    </Screen>
  )
}

function Action({ icon, label, color, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; color: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={{ alignItems: 'center', gap: 6, maxWidth: 88 }}>
      <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={24} color="#fff" />
      </View>
      <Txt size="sm" weight="600" color={color} numberOfLines={2} style={{ textAlign: 'center' }}>{label}</Txt>
    </Pressable>
  )
}

function MenuItem({ icon, label, color, value, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; color?: string; value?: string; onPress: () => void }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ paddingHorizontal: t.spacing.lg, paddingVertical: 14 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Row gap={14}>
        <Ionicons name={icon} size={22} color={color ?? t.colors.text} />
        <Txt weight="600" color={color} style={{ flex: 1 }} numberOfLines={2}>{label}</Txt>
        {!!value && <Txt size="sm" muted numberOfLines={1} style={{ maxWidth: '40%' }}>{value}</Txt>}
      </Row>
    </Pressable>
  )
}

function ToggleItem({ icon, label, hint, value, onToggle }: { icon: keyof typeof Ionicons.glyphMap; label: string; hint?: string; value: boolean; onToggle: () => void }) {
  const t = useTheme()
  return (
    <Pressable onPress={onToggle} accessibilityRole="switch" accessibilityState={{ checked: value }} accessibilityLabel={label}
      style={({ pressed }) => [{ paddingHorizontal: t.spacing.lg, paddingVertical: 10 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Row gap={14}>
        <Ionicons name={icon} size={22} color={value ? FEATURE.chats : t.colors.text} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt weight="600" numberOfLines={2}>{label}</Txt>
          {!!hint && <Txt size="xs" muted numberOfLines={2}>{hint}</Txt>}
        </View>
        <Switch value={value} onValueChange={onToggle} trackColor={{ true: FEATURE.chats }} accessibilityLabel={label} />
      </Row>
    </Pressable>
  )
}

function RenameModal({ visible, current, title, onClose, onSave }: { visible: boolean; current: string; title: string; onClose: () => void; onSave: (v: string) => Promise<void> }) {
  const t = useTheme()
  const tr = useT()
  const rc = useRConT()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} onShow={() => { setName(current); setError(null) }}>
      <Screen padded>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <Row style={{ paddingVertical: t.spacing.md }}>
            <Txt size="xl" weight="800" style={{ flex: 1 }}>{title}</Txt>
            <IconButton name="close" onPress={onClose} label={rc('rcon.cancel')} />
          </Row>
          <Txt muted>{rc('rcon.info.editHint')}</Txt>
          <Field label={rc('rcon.info.name')} value={name} onChangeText={setName} autoFocus maxLength={80} autoCapitalize="words" style={{ marginTop: t.spacing.md }} />
          {error && <Txt color={t.colors.danger} size="sm">{error}</Txt>}
          <Button title={rc('rcon.info.save')} variant="gradient" style={{ marginTop: t.spacing.lg }} loading={busy} disabled={busy || name.trim().length < 1}
            onPress={async () => { setBusy(true); setError(null); try { await onSave(name.trim()) } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) } }} />
          {!current && <Txt size="xs" faint style={{ marginTop: t.spacing.sm }}>{tr('contact.nameHint')}</Txt>}
        </KeyboardAvoidingView>
      </Screen>
    </Modal>
  )
}
