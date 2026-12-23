import { useState } from 'react'
import { View, Pressable, TextInput, Modal, Image, Alert, ScrollView } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import * as ImagePicker from 'expo-image-picker'
import { useQueryClient } from '@tanstack/react-query'
import { Screen, Txt, Row } from '../ui/components'
import { useTheme, BRAND } from '../ui/theme'
import { useSpT } from '../core/i18n/extra/space1223'
import { useT } from '../core/i18n'
import { channelsApi, type ChannelCategory } from '../modules/round5'
import { errorMessage } from '../shared/errors'
import { PhotoCropper, type CroppedPhoto } from '../ui/PhotoCropper'
import { base64ToBytes } from '../features/chat/attachments'
import { useSpacePrefs } from '../features/spaces/spacePrefs'
import { CREATE_CATS, createPrivacy } from '../features/spaces/spaceModel'
import { SaveBar, Radio } from '../features/spaces/SpaceParts'

/**
 * 23 Dec (owner mockup "Create Channel"): photo, name*, description, category, Public / Private (invite only), and
 * the Create Channel button. Replaces the small sheet on the Channels screen.
 */
export default function NewChannel() {
  const t = useTheme()
  const sp = useSpT()
  const tr = useT()
  const router = useRouter()
  const qc = useQueryClient()
  const saved = useSpacePrefs((s) => s.channels)
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [cat, setCat] = useState<ChannelCategory | null>(null)
  const [catOpen, setCatOpen] = useState(false)
  const [privacy, setPrivacy] = useState<'public' | 'private'>(saved.follow === 'INVITE' ? 'private' : 'public')
  const [photo, setPhoto] = useState<CroppedPhoto | null>(null)
  const [cropSource, setCropSource] = useState<{ uri: string; width: number; height: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function pickPhoto() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!perm.granted) { Alert.alert(tr('common.permissionNeeded'), tr('group.permPhoto')); return }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsEditing: false })
    if (r.canceled || !r.assets?.[0]) return
    const a = r.assets[0]
    setCropSource({ uri: a.uri, width: a.width, height: a.height })
  }

  async function create() {
    setBusy(true); setErr(null)
    try {
      const c = await channelsApi.create(name.trim(), desc.trim(), { category: cat ?? 'OTHER', ...createPrivacy(privacy, saved) })
      if (photo) {
        try {
          const bytes = base64ToBytes(photo.base64)
          if (bytes.length <= 1_048_576) await channelsApi.setAvatar(c.id, bytes, photo.mime)
          else Alert.alert(sp('sp.ch.photo'), tr('common.imageUnder1MB'))
        } catch { Alert.alert(sp('sp.ch.photo'), sp('sp.ch.photoFailed')) }
      }
      await qc.invalidateQueries({ queryKey: ['channels'] })
      router.replace({ pathname: '/channel/[id]', params: { id: c.id } } as never)
    } catch (e) { setErr(errorMessage(e)) } finally { setBusy(false) }
  }

  const input = { color: t.colors.text, fontSize: t.font.md, paddingHorizontal: 14, minHeight: 46, borderRadius: 12, borderWidth: 1, borderColor: t.colors.glassBorder, backgroundColor: t.colors.glassCard } as const
  return (
    <Screen>
      <Row style={{ paddingHorizontal: t.spacing.lg, paddingVertical: 8 }}>
        <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel={tr('common.back')}><Ionicons name="chevron-back" size={26} color={t.colors.text} /></Pressable>
        <Txt size="xl" weight="800" style={{ flex: 1, textAlign: 'center', marginRight: 26 }} accessibilityRole="header">{sp('sp.ch.newTitle')}</Txt>
      </Row>
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: 12, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
        <Pressable onPress={() => void pickPhoto()} accessibilityRole="button" accessibilityLabel={sp('sp.ch.photo')} style={{ alignSelf: 'center', marginBottom: 6 }}>
          {photo
            ? <Image source={{ uri: photo.uri }} style={{ width: 104, height: 104, borderRadius: 52 }} />
            : <View style={{ width: 104, height: 104, borderRadius: 52, backgroundColor: BRAND.violet + '55', alignItems: 'center', justifyContent: 'center', shadowColor: BRAND.violet, shadowOpacity: 0.7, shadowRadius: 16, elevation: 6 }}>
                <Ionicons name="image-outline" size={44} color="#E9D5FF" />
              </View>}
          <View style={{ position: 'absolute', right: -2, bottom: 2, width: 34, height: 34, borderRadius: 17, backgroundColor: BRAND.violet, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: t.colors.bg }}>
            <Ionicons name="camera" size={17} color="#fff" />
          </View>
        </Pressable>

        <Txt weight="700">{sp('sp.ch.name')} *</Txt>
        <TextInput value={name} onChangeText={setName} maxLength={100} placeholder={sp('sp.ch.namePh')} placeholderTextColor={t.colors.textMuted} accessibilityLabel={sp('sp.ch.name')} style={input} />
        <Txt weight="700">{sp('sp.ch.desc')}</Txt>
        <TextInput value={desc} onChangeText={setDesc} maxLength={500} multiline placeholder={sp('sp.ch.descPh')} placeholderTextColor={t.colors.textMuted} accessibilityLabel={sp('sp.ch.desc')} style={[input, { paddingVertical: 12, textAlignVertical: 'top' }]} />
        <Txt weight="700">{sp('sp.ch.category')}</Txt>
        <Pressable onPress={() => setCatOpen(true)} accessibilityRole="button" accessibilityLabel={`${sp('sp.ch.category')}, ${cat ? sp(`sp.cat.${cat}`) : sp('sp.ch.categoryPh')}`}
          style={[input, { flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
          <Ionicons name="grid-outline" size={18} color={t.colors.textMuted} />
          <Txt style={{ flex: 1 }} color={cat ? t.colors.text : t.colors.textMuted}>{cat ? sp(`sp.cat.${cat}`) : sp('sp.ch.categoryPh')}</Txt>
          <Ionicons name="chevron-down" size={18} color={t.colors.text} />
        </Pressable>

        <Row gap={6}>
          <Txt weight="700">{sp('sp.ch.privacy')}</Txt>
          <Pressable onPress={() => Alert.alert(sp('sp.ch.privacy'), sp('sp.ch.privacyInfo'))} hitSlop={10} accessibilityRole="button" accessibilityLabel={sp('sp.ch.privacyInfo')}>
            <Ionicons name="information-circle-outline" size={18} color={t.colors.textMuted} />
          </Pressable>
        </Row>
        <View style={{ borderRadius: 12, borderWidth: 1, borderColor: t.colors.glassBorder, backgroundColor: t.colors.glassCard, overflow: 'hidden' }}>
          {(['public', 'private'] as const).map((k, i) => (
            <Pressable key={k} onPress={() => setPrivacy(k)} accessibilityRole="radio" accessibilityState={{ checked: privacy === k }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderTopWidth: i ? 1 : 0, borderTopColor: t.colors.border }}>
              <Radio on={privacy === k} />
              <View style={{ flex: 1 }}>
                <Txt weight="700">{sp(k === 'public' ? 'sp.ch.public' : 'sp.ch.private')}</Txt>
                <Txt size="sm" muted>{sp(k === 'public' ? 'sp.ch.publicSub' : 'sp.ch.privateSub')}</Txt>
              </View>
            </Pressable>
          ))}
        </View>
        {!!err && <Txt size="sm" color={t.colors.danger}>{err}</Txt>}
      </ScrollView>
      <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.lg }}>
        <SaveBar title={sp('sp.ch.newTitle')} onPress={() => void create()} busy={busy} disabled={!name.trim()} />
      </View>

      <Modal visible={catOpen} transparent animationType="fade" onRequestClose={() => setCatOpen(false)}>
        <Pressable onPress={() => setCatOpen(false)} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'center', padding: 28 }}>
          <View style={{ borderRadius: 16, backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.glassBorder, paddingVertical: 6, maxHeight: '80%' }}>
            <ScrollView>
              {CREATE_CATS.map((k) => (
                <Pressable key={k} onPress={() => { setCat(k); setCatOpen(false) }} accessibilityRole="radio" accessibilityState={{ checked: cat === k }}
                  style={({ pressed }) => [{ paddingHorizontal: 16, paddingVertical: 13 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                  <Row gap={12}><Txt weight="600" style={{ flex: 1 }}>{sp(`sp.cat.${k}`)}</Txt><Radio on={cat === k} /></Row>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
      <PhotoCropper source={cropSource} onCancel={() => setCropSource(null)} onDone={(p) => { setCropSource(null); setPhoto(p) }} />
    </Screen>
  )
}
