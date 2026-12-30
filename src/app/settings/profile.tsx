import { useT28 } from '../../core/i18n/extra/tester1228'
import { Modal } from '../../ui/SheetModal'
import { useEffect, useState, type ReactNode } from 'react'
import { View, Pressable, Alert, ActivityIndicator } from 'react-native'
import { KeyboardAwareScroll } from '../../ui/KeyboardAwareScroll'
import { errorMessage } from '../../shared/errors'
import { displayPhone } from '../../shared/phone'
import { useUsernameEdit, UsernameField } from '../../features/profile/usernameEdit'
import { useRouter } from 'expo-router'
import { useScreenGuard } from '../../core/screenGuard'
import { useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import * as ImagePicker from 'expo-image-picker'
import * as FS from 'expo-file-system/legacy'
import { GIF_MAX_BYTES, isGifAsset, useGifT } from '../../features/profile/gifAvatar'
import { Screen, Header, Field, Button, Txt } from '../../ui/components'
import { MAX_LANGUAGES, normalizeLanguages } from '../../features/chat/languages'
import { LanguagePicker } from '../../features/chat/LanguagePicker'
import { usePhotoUi } from '../../features/contacts/ProfilePhoto'
import { useProfile1215T } from '../../core/i18n/extra/profile1215'
import { useParT } from '../../core/i18n/extra/parity'
import { PhotoAvatar } from '../../ui/PhotoAvatar'
import { AppVersionCard } from '../../ui/AppVersionCard'
import { AboutPicker } from '../../features/profile/AboutPicker'
import { useTheme, FEATURE } from '../../ui/theme'
import { usersApi } from '../../modules/users'
import { useMe } from '../../hooks/useMe'
import { useAuthStore } from '../../core/auth/authStore'
import { base64ToBytes } from '../../features/chat/attachments'
import { useT } from '../../core/i18n'
import { useUiT } from '../../core/i18n/extra/ui'
import { PhotoCropper, type CroppedPhoto } from '../../ui/PhotoCropper'
import { fixNow as fxT } from '../../core/i18n/extra/fixes1102'
import { rConNow } from '../../core/i18n/extra/r1123Contacts'
import { useU1222T } from '../../core/i18n/extra/ui1222'

export default function EditProfile() {
  const t28 = useT28()
  const gifT = useGifT()
  const t = useTheme()
  const tr = useT()
  useScreenGuard('profile')
  const router = useRouter()
  const qc = useQueryClient()
  const me = useMe()
  const userId = useAuthStore((s) => s.userId) ?? 'me'
  const [name, setName] = useState('')
  const [about, setAbout] = useState('')
  const [langs, setLangs] = useState<string[] | null>(null)
  const par = useParT()
  const [busy, setBusy] = useState(false)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [cropSource, setCropSource] = useState<{ uri: string; width: number; height: number } | null>(null)
  const u = useUiT()
  const pf = useProfile1215T()
  const u22 = useU1222T()

  // eslint-disable-next-line react-hooks/set-state-in-effect -- sync server profile into editable form state
  useEffect(() => { if (me.data) { setName(me.data.displayName ?? ''); setAbout(me.data.about ?? '') } }, [me.data])

  /**
   * Save, then leave. Before: no error handling (a failed request left an unhandled rejection), the
   * component set state after it had already navigated away, and `router.back()` had nowhere to go when
   * this screen was the first one in the stack — the app closed instead of returning to Settings.
   */
  const unEdit = useUsernameEdit()
  async function save() {
    if (busy) return
    // A changed username must be valid and free before anything is saved.
    if (unEdit.dirty && !unEdit.canSave) { Alert.alert(tr('common.notSaved'), par(unEdit.issue ? 'par.un.rules' : unEdit.check?.state === 'checking' ? 'par.un.checking' : 'par.un.taken')); return }
    setBusy(true)
    let saved = false
    try {
      if (unEdit.dirty) {
        try { await unEdit.save() } catch (e) { Alert.alert(tr('common.notSaved'), errorMessage(e)); setBusy(false); return }
      }
      const updated = await usersApi.updateProfile({ displayName: (name ?? '').trim(), about: (about ?? '').trim(), ...(langs ? { languages: langs } : {}) })
      qc.setQueryData(['me'], updated)
      saved = true
    } catch {
      Alert.alert(tr('common.notSaved'), u('ui.profileSaveFailed'))
    } finally {
      if (!saved) setBusy(false)
    }
    if (saved) {
      void qc.invalidateQueries({ queryKey: ['me'] })
      if (router.canGoBack()) router.back(); else router.replace('/settings')
    }
  }

  async function changePhoto() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!perm.granted) { Alert.alert(tr('common.permissionNeeded'), tr('profile.permPhoto')); return }
    // Our own crop screen (clear Cancel / Done) instead of the system cropper.
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsEditing: false })
    if (r.canceled || !r.assets?.[0]) return
    const a = r.assets[0]
    // 23 Dec (owner mockup "GIF ▶"): an animated GIF is uploaded as it is — cropping would flatten it to one frame.
    if (isGifAsset(a)) { await uploadGif(a.uri); return }
    setCropSource({ uri: a.uri, width: a.width, height: a.height })
  }

  async function uploadGif(uri: string) {
    setPhotoBusy(true)
    try {
      const b64 = await FS.readAsStringAsync(uri, { encoding: FS.EncodingType.Base64 })
      const bytes = base64ToBytes(b64)
      if (bytes.length > GIF_MAX_BYTES) { Alert.alert(tr('common.tooLarge'), gifT('gif.tooBig')); return }
      await usersApi.uploadAvatar(bytes, 'image/gif')
      await qc.invalidateQueries({ queryKey: ['me'] })
      void qc.invalidateQueries({ queryKey: ['profile', userId] })
    } catch { Alert.alert(tr('common.notSaved'), tr('profile.uploadFailed')) }
    finally { setPhotoBusy(false) }
  }

  async function uploadCropped(p: CroppedPhoto) {
    setCropSource(null)
    const bytes = base64ToBytes(p.base64)
    if (bytes.length > 1_048_576) { Alert.alert(tr('common.tooLarge'), tr('common.imageUnder1MB')); return }
    const mime = p.mime
    setPhotoBusy(true)
    try {
      await usersApi.uploadAvatar(bytes, mime)
      // New photo version: every avatar of mine (Settings, self-chat, my other screens) refetches it.
      await qc.invalidateQueries({ queryKey: ['me'] })
      void qc.invalidateQueries({ queryKey: ['profile', userId] })
    } catch { Alert.alert(tr('common.notSaved'), tr('profile.uploadFailed')) }
    finally { setPhotoBusy(false) }
  }

  function removePhoto() {
    Alert.alert(fxT('fx.photo.removeTitle'), fxT('fx.photo.removeBody'), [
      { text: fxT('fx.cancel'), style: 'cancel' },
      { text: fxT('fx.photo.remove'), style: 'destructive', onPress: () => { void doRemovePhoto() } }
    ])
  }
  async function doRemovePhoto() {
    setPhotoBusy(true)
    try { await usersApi.deleteAvatar(); await qc.invalidateQueries({ queryKey: ['me'] }); void qc.invalidateQueries({ queryKey: ['profile', userId] }) }
    catch { Alert.alert(tr('common.notSaved'), rConNow('rcon.photo.removeFailed')) }
    finally { setPhotoBusy(false) }
  }

  const hasPhoto = !!me.data?.avatarUpdatedAt
  const [photoSheet, setPhotoSheet] = useState(false)
  const back = () => (router.canGoBack() ? router.back() : router.replace('/settings'))

  return (
    <Screen>
      <Header title={tr('settings.editProfile')} onBack={back} />
      {/* 21 Dec (tester row 7): keeps Name / About visible above the keyboard. */}
      <KeyboardAwareScroll contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.lg }}>
        <View style={{ alignItems: 'center', gap: 10 }}>
          {/* 15 Dec (owner): tap the photo to SEE it (full screen); the camera button changes it. No photo yet → choose one. */}
          {/* 24 Dec (crash 1.1.24, "addViewAt: failed to insert view … at index 1 … already has a parent"): this
              wrapper had no style, so the new renderer flattened it away; the GIF badge then appeared as child 1 when
              the profile loaded and Android crashed. The wrapper stays a real view, and the badge is always there
              (hidden when the photo isn't animated), so nothing is inserted or removed. */}
          {/* 28 Dec (tester row 28 + owner's picture): tapping the photo opens View / Change / Remove (no photo yet → choose one). */}
          <View collapsable={false}>
            <Pressable onPress={() => (hasPhoto ? setPhotoSheet(true) : void changePhoto())}
              disabled={photoBusy} accessibilityRole="imagebutton" accessibilityLabel={hasPhoto ? t28('t28.pf.view') : t28('t28.pf.change')}>
              <PhotoAvatar name={name || '?'} id={userId} size={104} avatarUpdatedAt={me.data?.avatarUpdatedAt} />
            </Pressable>
            <View pointerEvents="none" collapsable={false} accessibilityElementsHidden={!(hasPhoto && me.data?.avatarAnimated)} importantForAccessibility={hasPhoto && me.data?.avatarAnimated ? 'yes' : 'no-hide-descendants'}
              accessibilityLabel={gifT('gif.badge')} style={{ position: 'absolute', bottom: -4, alignSelf: 'center', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: 'rgba(10,8,24,0.85)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)', opacity: hasPhoto && me.data?.avatarAnimated ? 1 : 0 }}>
              <Txt size="xs" weight="700" style={{ color: '#fff' }}>GIF ▶</Txt>
            </View>
            <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: 104, height: 104, borderRadius: 52, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)', opacity: photoBusy ? 1 : 0 }}>
              <ActivityIndicator color="#fff" />
            </View>
          </View>
          {/* 22 Dec (owner mockup): name and @username under the photo. */}
          <View style={{ alignItems: 'center', gap: 2 }}>
            <Txt weight="800" size="xl" numberOfLines={1}>{name.trim() || me.data?.displayName || tr('settings.yourName')}</Txt>
            {!!me.data?.username && <Txt muted numberOfLines={1}>@{me.data.username}</Txt>}
          </View>
        </View>
        {photoSheet && (
          <Modal visible transparent animationType="slide" onRequestClose={() => setPhotoSheet(false)} statusBarTranslucent>
            <Pressable onPress={() => setPhotoSheet(false)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' }}>
              <Pressable onPress={() => {}} style={{ backgroundColor: t.dark ? '#1A1236' : t.colors.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: t.spacing.lg, paddingBottom: 32, gap: 14 }}>
                <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: t.colors.border }} />
                <View style={{ alignSelf: 'center' }}><PhotoAvatar name={name || '?'} id={userId} size={96} avatarUpdatedAt={me.data?.avatarUpdatedAt} /></View>
                <View style={{ borderRadius: 18, borderWidth: 1, borderColor: 'rgba(139,92,246,0.45)', overflow: 'hidden' }}>
                  {([
                    ['eye-outline', t28('t28.pf.view'), t.colors.text, () => usePhotoUi.getState().openFull({ kind: 'direct', id: userId, name: name || me.data?.displayName || tr('common.you') })],
                    ['image-outline', t28('t28.pf.change'), t.colors.text, () => { void changePhoto() }],
                    ['trash-outline', t28('t28.pf.remove'), t.colors.danger, removePhoto],
                  ] as const).map(([icon, label, color, run], i) => (
                    <Pressable key={label} onPress={() => { setPhotoSheet(false); setTimeout(run, 250) }} accessibilityRole="button"
                      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 16, paddingVertical: 16, borderTopWidth: i ? 1 : 0, borderTopColor: 'rgba(139,92,246,0.25)' }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                      <Ionicons name={icon} size={24} color={color} />
                      <Txt weight="700" style={{ flex: 1 }} color={color}>{label}</Txt>
                      <Ionicons name="chevron-forward" size={20} color={t.colors.textMuted} />
                    </Pressable>
                  ))}
                </View>
              </Pressable>
            </Pressable>
          </Modal>
        )}
        {/* 22 Dec (owner mockup): each field with its icon on the left. */}
        <FieldRow icon="person-outline"><Field label={tr('profile.name')} value={name} onChangeText={setName} maxLength={80} /></FieldRow>
        {/* 21 Dec (tester row 13): the @username right below Name, saved with the rest. */}
        <FieldRow icon="at"><UsernameField edit={unEdit} /></FieldRow>
        <FieldRow icon="information-circle-outline">
          {/* 29 Dec (tester row 47): ready statuses in a dropdown, plus Custom status. */}
          <AboutPicker value={about} onChange={setAbout} />
        </FieldRow>
        {/* 30 Dec (owner, WhatsApp's Profile): my phone number; tap to change it. */}
        {!!me.data?.phoneNumber && (
          <Pressable onPress={() => router.push('/settings/change-number' as never)} accessibilityRole="button"
            accessibilityLabel={`${tr('common.phoneNumber')}: ${displayPhone(me.data.phoneNumber)}`}
            style={({ pressed }) => [pressed && { opacity: 0.7 }]}>
            <FieldRow icon="call-outline">
              <View style={{ marginTop: 22, minHeight: 40, justifyContent: 'center' }}>
                <Txt weight="600" size="sm" muted>{tr('common.phoneNumber')}</Txt>
                <Txt size="md" style={{ marginTop: 2 }}>{displayPhone(me.data.phoneNumber)}</Txt>
              </View>
            </FieldRow>
          </Pressable>
        )}
        <FieldRow icon="globe-outline">
          <View style={{ gap: 6 }}>
            <Txt weight="600" size="sm" muted>{par('par.lang.title')} <Txt size="sm" faint>{u22('u22.optional')}</Txt></Txt>
            <Txt size="xs" faint>{par('par.lang.hint', { n: MAX_LANGUAGES })}</Txt>
            {/* 15 Dec (owner): search with suggestions instead of all 39 chips. */}
            <LanguagePicker value={langs ?? normalizeLanguages(me.data?.languages)} onChange={setLangs} />
          </View>
        </FieldRow>
        <Button title={tr('common.save')} variant="gradient" onPress={save} loading={busy} disabled={(name ?? '').trim().length < 1} />
        <AppVersionCard />
      </KeyboardAwareScroll>
      <PhotoCropper source={cropSource} onCancel={() => setCropSource(null)} onDone={(p) => void uploadCropped(p)} />
    </Screen>
  )
}

/** A form field with its round icon on the left (Edit profile, 22 Dec mockup). */
function FieldRow({ icon, children }: { icon: keyof typeof Ionicons.glyphMap; children: ReactNode }) {
  const t = useTheme()
  return (
    <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center', marginTop: 22 }}>
        <Ionicons name={icon} size={20} color={t.colors.primary} />
      </View>
      <View style={{ flex: 1 }}>{children}</View>
    </View>
  )
}
