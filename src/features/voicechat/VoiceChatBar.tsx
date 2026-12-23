import { View, Pressable, Alert } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { Txt } from '../../ui/components'
import { BRAND, useTheme } from '../../ui/theme'
import { useCallStore } from '../../core/calls/callStore'
import { useAuthStore } from '../../core/auth/authStore'
import { useContacts } from '../../hooks/useMe'
import { groupsApi } from '../../modules/groups'
import { useR8T, r8Now, type R8Key } from '../../core/i18n/extra/round8more'
import { useT } from '../../core/i18n'
import { groupVoiceChatApi } from '../../modules/round8more'
import { useVoiceChat } from './voiceChatStore'
import { talkingLine } from './voiceChatModel'

/** Ask to join (or start) a group's voice chat, with plain-language errors. */
export async function joinVoiceChat(groupId: string): Promise<boolean> {
  const r = await useVoiceChat.getState().join(groupId)
  const msg: Partial<Record<typeof r, R8Key>> = { busy: 'r8.vc.busy', other: 'r8.vc.inOther', mic: 'r8.vc.mic', failed: 'r8.vc.failed' }
  if (r !== 'ok' && msg[r]) Alert.alert(r8Now('r8.vc.title'), r8Now(msg[r]!))
  return r === 'ok'
}

/**
 * Compact bar over the app while you're in a group voice chat: group, who's talking, mute, speaker, leave.
 * Hidden while a call screen/bar is up (a call ends the voice chat anyway). Also shows the quiet
 * "Voice chat started in …" banner.
 */
export function VoiceChatBar() {
  const groupId = useVoiceChat((s) => s.groupId)
  const callIdle = useCallStore((s) => s.phase === 'idle')
  if (!callIdle) return null
  if (groupId) return <LiveBar groupId={groupId} />
  return <StartedBanner />
}

function LiveBar({ groupId }: { groupId: string }) {
  const r8 = useR8T()
  const tr = useT()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { phase, participants, speakers, muted, speaker, toggleMute, toggleSpeaker, leave } = useVoiceChat()
  const myId = useAuthStore((s) => s.userId)
  const { nameOf } = useContacts()
  const g = useQuery({ queryKey: ['group', groupId], queryFn: () => groupsApi.get(groupId), staleTime: 10 * 60_000 })
  const line = talkingLine(speakers, myId, nameOf, r8('r8.vc.you'))
  const status = phase === 'connecting' ? r8('r8.vc.connecting')
    : line.key === 'none' ? r8('r8.vc.people', { n: participants.length })
    : line.key === 'one' ? r8('r8.vc.one', { name: line.name }) : r8('r8.vc.many', { name: line.name, n: line.n })
  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 999, elevation: 19, backgroundColor: BRAND.green, paddingTop: insets.top + 4, paddingBottom: 6, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Pressable onPress={() => router.push({ pathname: '/group/[id]', params: { id: groupId } } as never)} accessibilityRole="button" style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Ionicons name={line.key === 'none' ? 'headset' : 'mic'} size={18} color="#fff" />
        <View style={{ flex: 1 }}>
          <Txt size="sm" weight="800" color="#fff" numberOfLines={1}>{g.data?.name ?? r8('r8.vc.title')}</Txt>
          <Txt size="xs" weight="600" color="rgba(255,255,255,0.92)" numberOfLines={1}>{status}</Txt>
        </View>
      </Pressable>
      <BarButton icon={muted ? 'mic-off' : 'mic'} label={r8(muted ? 'r8.vc.unmute' : 'r8.vc.mute')} active={muted} onPress={toggleMute} />
      <BarButton icon={speaker ? 'volume-high' : 'volume-low'} label={tr('call.speaker')} active={!speaker} onPress={toggleSpeaker} />
      <Pressable onPress={() => { void leave() }} accessibilityRole="button" accessibilityLabel={r8('r8.vc.leave')}
        style={({ pressed }) => [{ height: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: '#EF4444', alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.7 }]}>
        <Txt size="xs" weight="800" color="#fff">{r8('r8.vc.leave')}</Txt>
      </Pressable>
    </View>
  )
}

function BarButton({ icon, label, active, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: active }} hitSlop={4}
      style={({ pressed }) => [{ width: 34, height: 34, borderRadius: 17, backgroundColor: active ? '#fff' : 'rgba(255,255,255,0.22)', alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={17} color={active ? BRAND.green : '#fff'} />
    </Pressable>
  )
}

function StartedBanner() {
  const r8 = useR8T()
  const insets = useSafeAreaInsets()
  const banner = useVoiceChat((s) => s.banner)
  const dismiss = useVoiceChat((s) => s.dismissBanner)
  if (!banner) return null
  return (
    <View style={{ position: 'absolute', top: insets.top + 6, left: 12, right: 12, zIndex: 999, elevation: 19, borderRadius: 16, backgroundColor: '#14532D', padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Ionicons name="headset" size={20} color="#fff" />
      <Txt size="sm" weight="700" color="#fff" style={{ flex: 1 }} numberOfLines={2}>{r8('r8.vc.started', { group: banner.name || r8('r8.vc.title') })}</Txt>
      <Pressable onPress={() => { const id = banner.groupId; dismiss(); void joinVoiceChat(id) }} accessibilityRole="button"
        style={({ pressed }) => [{ height: 32, paddingHorizontal: 14, borderRadius: 16, backgroundColor: BRAND.green, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.7 }]}>
        <Txt size="xs" weight="800" color="#fff">{r8('r8.vc.joinShort')}</Txt>
      </Pressable>
      <Pressable onPress={dismiss} accessibilityRole="button" accessibilityLabel={r8('r8.mc.close')} hitSlop={8}>
        <Ionicons name="close" size={18} color="#fff" />
      </Pressable>
    </View>
  )
}

/** Group info: "Start voice chat" / "Voice chat in progress · Join" / "Leave". */
export function VoiceChatCard({ groupId }: { groupId: string }) {
  const t = useTheme()
  const r8 = useR8T()
  const mine = useVoiceChat((s) => s.groupId === groupId && s.phase !== 'idle')
  const leave = useVoiceChat((s) => s.leave)
  const q = useQuery({ queryKey: ['voicechat', groupId], queryFn: () => groupVoiceChatApi.get(groupId), refetchInterval: 20_000, retry: false })
  const active = !!q.data?.active
  const n = q.data?.participants.length ?? 0
  return (
    <View style={{ padding: t.spacing.md, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: BRAND.green, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="headset" size={20} color="#fff" />
      </View>
      <View style={{ flex: 1 }}>
        <Txt weight="700">{r8(mine ? 'r8.vc.title' : active ? 'r8.vc.join' : 'r8.vc.start')}</Txt>
        <Txt size="xs" muted numberOfLines={2}>{active ? r8('r8.vc.inProgress', { n }) : r8('r8.vc.hint')}</Txt>
      </View>
      <Pressable onPress={() => { if (mine) void leave(); else void joinVoiceChat(groupId).then(() => q.refetch()) }} accessibilityRole="button"
        style={({ pressed }) => [{ height: 36, paddingHorizontal: 16, borderRadius: 18, backgroundColor: mine ? t.colors.danger : BRAND.green, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.7 }]}>
        <Txt size="sm" weight="800" color="#fff">{r8(mine ? 'r8.vc.leave' : 'r8.vc.joinShort')}</Txt>
      </Pressable>
    </View>
  )
}

/** Header shortcut on the group screen: one tap joins (or starts) the voice chat. */
export function VoiceChatHeaderButton({ groupId }: { groupId: string }) {
  const t = useTheme()
  const r8 = useR8T()
  const mine = useVoiceChat((s) => s.groupId === groupId && s.phase !== 'idle')
  const q = useQuery({ queryKey: ['voicechat', groupId], queryFn: () => groupVoiceChatApi.get(groupId), refetchInterval: 20_000, retry: false })
  const label = r8(q.data?.active ? 'r8.vc.join' : 'r8.vc.start')
  return (
    <Pressable onPress={() => { if (!mine) void joinVoiceChat(groupId).then(() => q.refetch()) }} accessibilityRole="button" accessibilityLabel={label} hitSlop={8}
      style={({ pressed }) => [{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: q.data?.active || mine ? BRAND.green : 'transparent' }, pressed && { opacity: 0.6 }]}>
      <Ionicons name="headset" size={22} color={q.data?.active || mine ? '#fff' : t.colors.text} />
    </Pressable>
  )
}
