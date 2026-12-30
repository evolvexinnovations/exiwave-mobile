import { create } from 'zustand'
import { Modal, View, Image, Pressable, StatusBar, useWindowDimensions } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Txt } from '../../ui/components'
import { useTheme, BRAND } from '../../ui/theme'
import { useAvatarMeta, useGroupAvatarMeta, useGroupAvatarUri } from '../../hooks/useAvatar'
import { useFreshAvatarUri } from './avatarFresh'
import { useCallStore } from '../../core/calls/callStore'
import { useR5T } from '../../core/i18n/extra/r1205'
import { FEATURES } from '../../core/config'

/**
 * 5 Dec (owner): profile photos open, like WhatsApp.
 *  - Tap a photo in the chat list → a quick card: the photo with the name above it, and Message / Audio / Video /
 *    Info under it.
 *  - Tap the photo (in that card, Contact info, Group info or the chat header) → the photo full screen, the name
 *    shown above it.
 * Only what the person lets you see is shown (the server already hides a photo that isn't shared with you).
 */
export type PhotoTarget = { kind: 'direct' | 'group'; id: string; name: string }

export const usePhotoUi = create<{ quick: PhotoTarget | null; full: PhotoTarget | null; openQuick: (t: PhotoTarget) => void; openFull: (t: PhotoTarget) => void; close: () => void }>((set) => ({
  quick: null,
  full: null,
  openQuick: (t) => set({ quick: t, full: null }),
  openFull: (t) => set({ full: t, quick: null }),
  close: () => set({ quick: null, full: null }),
}))

/** The photo's data URI for a person or a group (null = no photo / not shared / not loaded yet). */
function usePhotoUri(t: PhotoTarget | null): string | null {
  const userMeta = useAvatarMeta(t?.kind === 'direct' ? t.id : null)
  const groupMeta = useGroupAvatarMeta(t?.kind === 'group' ? t.id : null)
  const userUri = useFreshAvatarUri(t?.kind === 'direct' ? t.id : null, userMeta)
  const groupUri = useGroupAvatarUri(t?.kind === 'group' ? t.id : null, groupMeta)
  return t?.kind === 'group' ? groupUri : userUri
}

/** Mounted once at the root. */
export function ProfilePhotoHost() {
  const quick = usePhotoUi((s) => s.quick)
  const full = usePhotoUi((s) => s.full)
  return (
    <>
      {quick && <QuickProfile target={quick} />}
      {full && <FullPhoto target={full} />}
    </>
  )
}

function Placeholder({ size, group }: { size: number; group: boolean }) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', backgroundColor: '#5B4BC4' }}>
      <Ionicons name={group ? 'people' : 'person'} size={size * 0.45} color="rgba(255,255,255,0.9)" />
    </View>
  )
}

function QuickProfile({ target }: { target: PhotoTarget }) {
  const t = useTheme()
  const r5 = useR5T()
  const router = useRouter()
  const close = usePhotoUi((s) => s.close)
  const openFull = usePhotoUi((s) => s.openFull)
  const startCall = useCallStore((s) => s.startOutgoing)
  const startGroupCall = useCallStore((s) => s.startGroupCall)
  const { width } = useWindowDimensions()
  const side = Math.min(300, width - 80)
  const uri = usePhotoUri(target)
  const group = target.kind === 'group'
  const go = (fn: () => void) => { close(); fn() }
  const actions: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }[] = [
    { icon: 'chatbubble', label: r5('r5.pp.message'), onPress: () => go(() => router.push({ pathname: '/chat/[id]', params: { id: target.id, kind: target.kind } } as never)) },
    { icon: 'call', label: r5('r5.pp.audio'), onPress: () => go(() => { void (group ? startGroupCall(target.id, 'AUDIO') : startCall(target.id, 'AUDIO')) }) },
    ...(FEATURES.videoCalls ? [{ icon: 'videocam' as const, label: r5('r5.pp.video'), onPress: () => go(() => { void (group ? startGroupCall(target.id, 'VIDEO') : startCall(target.id, 'VIDEO')) }) }] : []),
    { icon: 'information-circle', label: r5('r5.pp.info'), onPress: () => go(() => router.push((group ? { pathname: '/group/[id]', params: { id: target.id } } : { pathname: '/contact/[id]', params: { id: target.id } }) as never)) },
  ]
  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <Pressable onPress={close} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={r5('r5.pp.close')}>
        <Pressable onPress={() => {}} style={{ width: side, borderRadius: 6, overflow: 'hidden', backgroundColor: t.colors.card }}>
          <Pressable onPress={() => openFull(target)} accessibilityRole="imagebutton" accessibilityLabel={r5('r5.pp.view', { name: target.name })}>
            {uri ? <Image source={{ uri }} style={{ width: side, height: side }} resizeMode="cover" /> : <Placeholder size={side} group={group} />}
            {/* The name above the photo (WhatsApp). */}
            <View style={{ position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: 'rgba(0,0,0,0.35)' }}>
              <Txt weight="700" color="#fff" numberOfLines={1}>{target.name}</Txt>
            </View>
          </Pressable>
          <View style={{ flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 6 }}>
            {actions.map((a) => (
              <Pressable key={a.label} onPress={a.onPress} accessibilityRole="button" accessibilityLabel={a.label} hitSlop={6}
                style={({ pressed }) => [{ padding: 10, alignItems: 'center' }, pressed && { opacity: 0.5 }]}>
                <Ionicons name={a.icon} size={24} color={BRAND.purple} />
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

function FullPhoto({ target }: { target: PhotoTarget }) {
  const r5 = useR5T()
  const close = usePhotoUi((s) => s.close)
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const uri = usePhotoUri(target)
  return (
    <Modal visible animationType="fade" onRequestClose={close} statusBarTranslucent>
      <StatusBar barStyle="light-content" />
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <View style={{ paddingTop: insets.top + 6, paddingHorizontal: 8, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Pressable onPress={close} accessibilityRole="button" accessibilityLabel={r5('r5.pp.close')} hitSlop={10} style={{ padding: 8 }}>
            <Ionicons name="arrow-back" size={24} color="#fff" />
          </Pressable>
          <Txt weight="700" size="lg" color="#fff" numberOfLines={1} style={{ flex: 1 }}>{target.name}</Txt>
        </View>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          {uri
            ? <Image source={{ uri }} style={{ width, height: width }} resizeMode="contain" accessibilityLabel={r5('r5.pp.view', { name: target.name })} />
            : <View style={{ alignItems: 'center', gap: 12 }}><Ionicons name={target.kind === 'group' ? 'people' : 'person-circle-outline'} size={120} color="rgba(255,255,255,0.4)" /><Txt color="rgba(255,255,255,0.7)">{r5('r5.pp.none')}</Txt></View>}
        </View>
      </View>
    </Modal>
  )
}
