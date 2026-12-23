import { useEffect, useState, type ReactNode } from 'react'
import { View, Pressable, Alert, ActivityIndicator } from 'react-native'
import { KeyboardAwareScroll } from '../../ui/KeyboardAwareScroll'
import { errorMessage } from '../../shared/errors'
import { useUsernameEdit, UsernameField } from '../../features/profile/usernameEdit'
import { useRouter } from 'expo-router'
import { useScreenGuard } from '../../core/screenGuard'
import { useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import * as ImagePicker from 'expo-image-picker'
import { Screen, Header, Field, Button, Txt } from '../../ui/components'
import { MAX_LANGUAGES, normalizeLanguages } from '../../features/chat/languages'
import { LanguagePicker } from '../../features/chat/LanguagePicker'
import { usePhotoUi } from '../../features/contacts/ProfilePhoto'
import { useProfile1215T } from '../../core/i18n/extra/profile1215'
import { useParT } from '../../core/i18n/extra/parity'
import { PhotoAvatar } from '../../ui/PhotoAvatar'
import { AppVersionCard } from '../../ui/AppVersionCard'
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
    setCropSource({ uri: a.uri, width: a.width, height: a.height })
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
  const back = () => (router.canGoBack() ? router.back() : router.replace('/settings'))

  return (
    <Screen>
      <Header title={tr('settings.editProfile')} onBack={back} />
      {/* 21 Dec (tester row 7): keeps Name / About visible above the keyboard. */}
      <KeyboardAwareScroll contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.lg }}>
        <View style={{ alignItems: 'center', gap: 10 }}>
          {/* 15 Dec (owner): tap the photo to SEE it (full screen); the camera button changes it. No photo yet → choose one. */}
          <View>
            <Pressable onPress={() => (hasPhoto ? usePhotoUi.getState().openFull({ kind: 'direct', id: userId, name: name || me.data?.displayName || tr('common.you') }) : void changePhoto())}
              disabled={photoBusy} accessibilityRole="imagebutton" accessibilityLabel={hasPhoto ? pf('pf15.viewPhoto') : pf('pf15.changePhoto')}>
              <PhotoAvatar name={name || '?'} id={userId} size={104} avatarUpdatedAt={me.data?.avatarUpdatedAt} />
            </Pressable>
            <Pressable onPress={changePhoto} disabled={photoBusy} accessibilityRole="button" accessibilityLabel={pf('pf15.changePhoto')} hitSlop={8}
              style={{ position: 'absolute', right: -2, bottom: -2, width: 34, height: 34, borderRadius: 17, backgroundColor: FEATURE.chats, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: t.colors.bg }}>
              {photoBusy ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="camera" size={17} color="#fff" />}
            </Pressable>
          </View>
          {/* 22 Dec (owner mockup): name and @username under the photo, then the two actions side by side. */}
          <View style={{ alignItems: 'center', gap: 2 }}>
            <Txt weight="800" size="xl" numberOfLines={1}>{name.trim() || me.data?.displayName || tr('settings.yourName')}</Txt>
            {!!me.data?.username && <Txt muted numberOfLines={1}>@{me.data.username}</Txt>}
          </View>
          <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
            <Pressable onPress={() => router.push({ pathname: '/contact/[id]', params: { id: userId } })} accessibilityRole="button" accessibilityHint={pf('pf15.viewProfileHint')}
              style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 36, borderRadius: 18, borderWidth: 1, borderColor: t.colors.primary }, pressed && { opacity: 0.7 }]}>
              <Ionicons name="eye-outline" size={16} color={t.colors.primary} />
              <Txt size="sm" weight="700" color={t.colors.primary}>{pf('pf15.viewProfile')}</Txt>
            </Pressable>
            {hasPhoto && !photoBusy && (
              <Pressable onPress={removePhoto} accessibilityRole="button"
                style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 36, borderRadius: 18, borderWidth: 1, borderColor: t.colors.danger }, pressed && { opacity: 0.7 }]}>
                <Ionicons name="trash-outline" size={16} color={t.colors.danger} />
                <Txt size="sm" weight="700" color={t.colors.danger}>{tr('common.removePhoto')}</Txt>
              </Pressable>
            )}
          </View>
        </View>
        {/* 22 Dec (owner mockup): each field with its icon on the left. */}
        <FieldRow icon="person-outline"><Field label={tr('profile.name')} value={name} onChangeText={setName} maxLength={80} /></FieldRow>
        {/* 21 Dec (tester row 13): the @username right below Name, saved with the rest. */}
        <FieldRow icon="at"><UsernameField edit={unEdit} /></FieldRow>
        <FieldRow icon="information-circle-outline">
          <Field label={tr('profile.about')} value={about} onChangeText={setAbout} maxLength={200} multiline style={{ height: undefined, minHeight: 64, paddingTop: 12, paddingBottom: 12, textAlignVertical: 'top' }} />
        </FieldRow>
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
