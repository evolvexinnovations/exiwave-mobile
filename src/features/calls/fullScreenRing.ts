import { AppState } from 'react-native'
import { ExiCalls } from '../../../modules/exi-calls'
import { useCallStore } from '../../core/calls/callStore'
import { queryClient } from '../../core/query'
import { usersApi } from '../../modules/users'
import { APP_CONFIG } from '../../core/config'
import { callerNamesJson, groupNamesJson } from './callerNames'
import { usePhonebook } from '../contacts/phonebook'
import { useGroupDirectory } from '../home/groupDirectory'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { useContactNotify } from '../contacts/contactNotify'
import { nativeRingJson } from '../contacts/contactNotifyModel'
import { callShowsOverLock } from './callConnectModel'

/** Who's calling, from the contacts already on the phone (falls back to their ExiWave name). */
async function callerName(id: string, isGroup: boolean): Promise<string> {
  if (isGroup) return 'ExiWave'
  const list = queryClient.getQueryData<{ userId: string; alias?: string | null; displayName?: string | null }[]>(['contacts']) ?? []
  const c = list.find((x) => x.userId === id)
  if (c?.alias || c?.displayName) return (c.alias || c.displayName) as string
  try { return (await Promise.race([usersApi.profile(id), new Promise<null>((r) => setTimeout(() => r(null), 1500))]))?.displayName || 'ExiWave' } catch { return 'ExiWave' }
}

/**
 * Full-screen ringing (Android): while a call is ringing and ExiWave isn't on screen, post a phone-style
 * call notification that takes over the lock screen, with Answer / Decline. Removed as soon as the call
 * is answered, declined or ends.
 */
export function installFullScreenRinging(): () => void {
  let shown: string | null = null
  let overLock = false
  const sync = () => {
    const s = useCallStore.getState()
    // 18 Dec (owner: "show the call in the app like WhatsApp"): while a call rings or is on, ExiWave's call screen
    // shows over the lock screen (and turns the screen on); back to normal once the call is over.
    const lockOn = callShowsOverLock(s.phase)
    if (lockOn !== overLock) { overLock = lockOn; ExiCalls.setCallOverLock(lockOn) }
    const id = s.phase === 'incoming' ? (s.call?.id ?? s.group?.callId ?? null) : null
    if (shown && shown !== id) { ExiCalls.cancelIncomingCall(shown); shown = null }
    if (!id || shown === id || AppState.currentState === 'active') return
    shown = id
    const from = s.peerId ?? s.group?.starterId ?? ''
    const isVideo = s.media === 'VIDEO'
    const q = new URLSearchParams({ callId: id, from, media: s.media, ...(s.group ? { group: s.group.groupId } : {}) })
    void callerName(from, !!s.group).then((name) => { if (shown === id) ExiCalls.showIncomingCall(id, name, isVideo, `exiwave://call-action?${q.toString()}`) })
  }
  const off1 = useCallStore.subscribe(sync)
  const sub = AppState.addEventListener('change', sync)
  // When the app is closed, the phone rings from the push itself: give it the server address (to say
  // "busy" during a phone call) and contact names (who's calling), refreshed whenever contacts change.
  // The same names title chat banners while ExiWave is closed (TC-287): saved name, else their ExiWave name.
  const saveConfig = () => ExiCalls.setCallConfig(APP_CONFIG.apiV1, callerNamesJson(queryClient.getQueryData(['contacts']), usePhonebook.getState().names))
  const saveGroups = () => ExiCalls.setGroupNames(groupNamesJson(useGroupDirectory.getState().groups))
  // TC-322: the ringtone the closed app rings with — the app-wide choice and each contact's own.
  const saveRing = () => { try { ExiCalls.setRingPrefs(nativeRingJson({ tone: useAppPrefs.getState().callRingtone, vibrate: useAppPrefs.getState().callVibrate }, useContactNotify.getState().byKey)) } catch { /* older build */ } }
  saveConfig(); saveGroups(); saveRing()
  const off5 = useAppPrefs.subscribe((st, prev) => { if (st.callRingtone !== prev.callRingtone || st.callVibrate !== prev.callVibrate) saveRing() })
  const off6 = useContactNotify.subscribe((st, prev) => { if (st.byKey !== prev.byKey) saveRing() })
  const off2 = queryClient.getQueryCache().subscribe((e) => { if (e.type === 'updated' && e.query.queryKey[0] === 'contacts') saveConfig() })
  const off3 = usePhonebook.subscribe((st, prev) => { if (st.names !== prev.names) saveConfig() })
  const off4 = useGroupDirectory.subscribe((st, prev) => { if (st.groups !== prev.groups) saveGroups() })
  return () => { off1(); off2(); off3(); off4(); off5(); off6(); sub.remove(); if (shown) ExiCalls.cancelIncomingCall(shown) }
}
