import { useEffect } from 'react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Loader, Screen } from '../ui/components'
import { useCallStore } from '../core/calls/callStore'
import { ExiCalls } from '../../modules/exi-calls'
import { callAudio } from '../core/calls/callAudio'

/**
 * Target of the full-screen call notification's buttons (exiwave://call-action?…&action=answer|decline|show).
 * Brings the call up (if this cold-started the app), then answers / declines / just shows it.
 */
export default function CallAction() {
  const { callId, from, media, group, action } = useLocalSearchParams<{ callId: string; from: string; media: string; group?: string; action: string }>()
  const router = useRouter()
  useEffect(() => {
    if (!callId) { router.replace('/(tabs)'); return }
    ExiCalls.cancelIncomingCall(callId)
    const st = useCallStore.getState()
    const m = media === 'VIDEO' ? 'VIDEO' : 'AUDIO'
    if (st.phase === 'idle') {
      if (group) st.presentGroupIncoming(callId, group, from ?? '', m)
      else st.presentIncoming(callId, from ?? '', m)
    } else if (st.phase === 'incoming' && action !== 'answer' && action !== 'decline') {
      // 18 Dec (owner): the line above stopped the phone's ringer, which the app's own ringtone uses — ring again.
      callAudio.ensureRinging()
    }
    const s = useCallStore.getState()
    if (action === 'answer' && s.phase === 'incoming') void s.acceptIncoming()
    else if (action === 'decline' && s.phase === 'incoming') void s.declineIncoming()
    if (router.canGoBack()) router.back(); else router.replace('/(tabs)')
  }, [callId, from, media, group, action, router])
  return <Screen><Loader /></Screen>
}
