import { create } from 'zustand'
import { Platform, PermissionsAndroid, AppState } from 'react-native'
import * as Notifications from 'expo-notifications'
import { LiveKitSession, type AudioRoute } from '../../core/calls/livekitSession'
import { useCallStore } from '../../core/calls/callStore'
import { groupVoiceChatApi } from '../../modules/round8more'
import { groupsApi } from '../../modules/groups'
import { queryClient } from '../../core/query'
import { realtime, type RealtimeFrame } from '../../core/realtime/ws'
import { useAuthStore } from '../../core/auth/authStore'
import { CHANNELS } from '../../core/push/push'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { styledChannel } from '../notifications/notifStyle'
import { r8Now } from '../../core/i18n/extra/round8more'
import type { GroupView } from '../../modules/types'
import { bannerFor, withMe, VOICE_CHAT_STARTED } from './voiceChatModel'

/**
 * Group voice chat on this phone (contract §2): audio-only LiveKit room `vchat-<groupId>`, joined with
 * the same LiveKitSession the calls use. One voice chat at a time; a 1:1 or group call takes over the
 * microphone, so starting/answering one leaves the voice chat.
 */
export type VoiceChatPhase = 'idle' | 'connecting' | 'live'

interface VoiceChat {
  groupId: string | null
  phase: VoiceChatPhase
  participants: string[]
  speakers: string[]
  muted: boolean
  speaker: boolean
  error: string | null
  lk: LiveKitSession | null
  /** Non-ringing "Voice chat started in …" banner (app in front). */
  banner: { groupId: string; startedBy: string; name: string } | null
  join: (groupId: string) => Promise<'ok' | 'busy' | 'other' | 'mic' | 'failed'>
  leave: () => Promise<void>
  toggleMute: () => void
  toggleSpeaker: () => void
  dismissBanner: () => void
}

async function micAllowed(): Promise<boolean> {
  if (Platform.OS !== 'android') return true
  try { return (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) === PermissionsAndroid.RESULTS.GRANTED } catch { return false }
}

export async function groupName(groupId: string): Promise<string> {
  const list = queryClient.getQueryData<GroupView[]>(['groups'])
  const hit = list?.find((g) => g.id === groupId)?.name
  if (hit) return hit
  try { return ((await queryClient.fetchQuery({ queryKey: ['group', groupId], queryFn: () => groupsApi.get(groupId), staleTime: 10 * 60_000 })) as GroupView).name || '' } catch { return '' }
}

let bannerTimer: ReturnType<typeof setTimeout> | null = null

export const useVoiceChat = create<VoiceChat>((set, get) => ({
  groupId: null,
  phase: 'idle',
  participants: [],
  speakers: [],
  muted: false,
  speaker: true,
  error: null,
  lk: null,
  banner: null,

  async join(groupId) {
    const cur = get()
    if (cur.groupId === groupId && cur.phase !== 'idle') return 'ok'
    if (cur.groupId && cur.phase !== 'idle') return 'other'
    if (useCallStore.getState().phase !== 'idle') return 'busy'
    if (!(await micAllowed())) return 'mic'
    const myId = useAuthStore.getState().userId
    set({ groupId, phase: 'connecting', participants: withMe([], myId), speakers: [], muted: false, speaker: true, error: null, banner: get().banner?.groupId === groupId ? null : get().banner })
    let lk: LiveKitSession | null = null
    try {
      const access = await groupVoiceChatApi.join(groupId)
      if (get().groupId !== groupId) return 'failed' // left while the request was in flight
      set({ participants: withMe(access.participants, myId) })
      lk = new LiveKitSession('AUDIO', {
        onLocalVideo: () => {}, onRemoteVideo: () => {}, onRemoteJoined: () => {}, onRemoteLeft: () => {},
        onFailed: (reason) => { if (get().lk === lk) set({ error: reason }) },
        onReconnecting: () => {},
        onParticipants: (ids) => { if (get().lk === lk) set({ participants: withMe(ids, myId) }) },
        onSpeakers: (ids) => { if (get().lk === lk) set({ speakers: ids }) }
      })
      set({ lk })
      await lk.connect(access.url, access.token)
      if (get().lk !== lk) { lk.close(); return 'failed' }
      // Drop-in rooms are usually heard on the loudspeaker (phone on the table); one tap switches back.
      void lk.setOutput('speaker')
      set({ phase: 'live' })
      void queryClient.invalidateQueries({ queryKey: ['voicechat', groupId] })
      return 'ok'
    } catch (e) {
      lk?.close()
      void groupVoiceChatApi.leave(groupId).catch(() => {})
      if (get().groupId === groupId) set({ groupId: null, phase: 'idle', lk: null, participants: [], speakers: [], error: e instanceof Error ? e.message : null })
      return 'failed'
    }
  },

  async leave() {
    const { lk, groupId } = get()
    lk?.close()
    set({ groupId: null, phase: 'idle', lk: null, participants: [], speakers: [], muted: false, error: null })
    if (groupId) {
      await groupVoiceChatApi.leave(groupId).catch(() => {})
      void queryClient.invalidateQueries({ queryKey: ['voicechat', groupId] })
    }
  },

  toggleMute() { const m = !get().muted; get().lk?.setMuted(m); set({ muted: m }) },
  toggleSpeaker() {
    const on = !get().speaker
    const lk = get().lk
    if (lk) void lk.outputs().then((routes) => lk.setOutput(on ? 'speaker' : ((['bluetooth', 'headset', 'earpiece'] as AudioRoute[]).find((r) => routes.includes(r)) ?? 'earpiece')))
    set({ speaker: on })
  },
  dismissBanner() { if (bannerTimer) { clearTimeout(bannerTimer); bannerTimer = null } set({ banner: null }) }
}))

/** A call needs the microphone: leave the voice chat when one starts or is answered. */
useCallStore.subscribe((s, prev) => {
  if (s.phase === prev.phase) return
  if ((s.phase === 'outgoing' || s.phase === 'active') && useVoiceChat.getState().groupId) void useVoiceChat.getState().leave()
})

/** Realtime `group.voicechat.started`: a quiet banner in the app, or a normal (non-ringing) notification when it's in the background. */
export function installVoiceChatListener(): () => void {
  const off = realtime.on((frame: RealtimeFrame) => {
    if (frame.type !== VOICE_CHAT_STARTED && !frame.type.startsWith('group.voicechat.')) return
    const gid = typeof frame.data?.groupId === 'string' ? frame.data.groupId : null
    if (gid) void queryClient.invalidateQueries({ queryKey: ['voicechat', gid] })
    if (frame.type !== VOICE_CHAT_STARTED) return
    const b = bannerFor(frame.data, useAuthStore.getState().userId, useVoiceChat.getState().groupId)
    if (!b) return
    void groupName(b.groupId).then(async (name) => {
      if (AppState.currentState === 'active') {
        if (bannerTimer) clearTimeout(bannerTimer)
        useVoiceChat.setState({ banner: { ...b, name } })
        bannerTimer = setTimeout(() => { bannerTimer = null; useVoiceChat.setState({ banner: null }) }, 10_000)
      } else {
        try {
          await Notifications.scheduleNotificationAsync({
            identifier: `vchat-${b.groupId}`,
            content: { title: r8Now('r8.vc.title'), body: r8Now('r8.vc.started', { group: name || r8Now('r8.vc.title') }), data: { type: VOICE_CHAT_STARTED, groupId: b.groupId }, ...(Platform.OS === 'android' ? { channelId: styledChannel(CHANNELS.group, useAppPrefs.getState().notifStyle) } : {}) },
            // 28 Dec: Android reads the channel from the trigger (see notifier.immediate).
            trigger: Platform.OS === 'android' ? { channelId: styledChannel(CHANNELS.group, useAppPrefs.getState().notifStyle) } : null
          })
        } catch { /* notifications off */ }
      }
    })
  })
  return () => { off() }
}

// 28 Dec: keep the socket open in the background while in a voice chat.
realtime.setKeepAlive('voicechat', () => useVoiceChat.getState().phase !== 'idle')
