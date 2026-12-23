import { useState } from 'react'
import { PhotoCropper, type CroppedPhoto } from '../../ui/PhotoCropper'
import { View, Pressable, KeyboardAvoidingView, Platform, Alert, ActivityIndicator } from 'react-native'
import { useRouter } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import * as ImagePicker from 'expo-image-picker'
import { Screen, Txt, Field, Button } from '../../ui/components'
import { PhotoAvatar } from '../../ui/PhotoAvatar'
import { useTheme, FEATURE } from '../../ui/theme'
import { usersApi } from '../../modules/users'
import { useAuthStore } from '../../core/auth/authStore'
import { errorMessage } from '../../shared/errors'
import { base64ToBytes } from '../../features/chat/attachments'
import { useT } from '../../core/i18n'

export default function ProfileScreen() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.userId) ?? 'me'
  const [name, setName] = useState('')
  const [about, setAbout] = useState('')
  const [avatarAt, setAvatarAt] = useState<string | null>(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [cropSource, setCropSource] = useState<{ uri: string; width: number; height: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function pickPhoto() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!perm.granted) { Alert.alert(tr('common.permissionNeeded'), tr('onb.profile.permPhoto')); return }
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
    try { await usersApi.uploadAvatar(bytes, mime); setAvatarAt(new Date().toISOString()) }
    catch { Alert.alert(tr('common.notSaved'), tr('onb.profile.uploadFailed')) }
    finally { setPhotoBusy(false) }
  }

  async function save() {
    setBusy(true)
    setError(null)
    try {
      await usersApi.updateProfile({ displayName: name.trim(), about: about.trim() })
      await qc.invalidateQueries({ queryKey: ['me'] })
      router.replace({ pathname: '/onboarding/ready', params: { name: name.trim() } })
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }

  return (
    <Screen padded>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={{ flex: 1, justifyContent: 'center', gap: t.spacing.xl }}>
          <View style={{ alignItems: 'center', gap: t.spacing.md }}>
            <Pressable onPress={pickPhoto} disabled={photoBusy}>
              <PhotoAvatar name={name || '?'} id={userId} size={100} avatarUpdatedAt={avatarAt} />
              <View style={{ position: 'absolute', right: -2, bottom: -2, width: 32, height: 32, borderRadius: 16, backgroundColor: FEATURE.chats, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: t.colors.bg }}>
                {photoBusy ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="camera" size={16} color="#fff" />}
              </View>
            </Pressable>
            <Txt size="xxl" weight="800">{tr('onb.profile.title')}</Txt>
            <Txt muted style={{ textAlign: 'center' }}>{tr('onb.profile.hint')}</Txt>
          </View>
          <View style={{ gap: t.spacing.md }}>
            <Field label={tr('settings.yourName')} value={name} onChangeText={setName} placeholder={tr('settings.yourName')} autoFocus maxLength={80} />
            <Field label={tr('onb.profile.aboutLabel')} value={about} onChangeText={setAbout} placeholder={tr('onb.profile.aboutPlaceholder')} maxLength={200} />
            {error && <Txt color={t.colors.danger} size="sm">{error}</Txt>}
          </View>
          <Button title={tr('common.continue')} variant="gradient" onPress={save} loading={busy} disabled={name.trim().length < 1} />
        </View>
      </KeyboardAvoidingView>
      <PhotoCropper source={cropSource} onCancel={() => setCropSource(null)} onDone={(p) => void uploadCropped(p)} />
    </Screen>
  )
}
