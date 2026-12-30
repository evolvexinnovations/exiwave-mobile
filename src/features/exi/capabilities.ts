import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, AppState, Linking, Platform } from 'react-native'
import * as Notifications from 'expo-notifications'
import * as Contacts from 'expo-contacts'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition'
import { withSystemDialog } from '../security/systemDialogs'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { memoryApi } from '../../modules/memory'
import { assistantApi } from '../../modules/assistant'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { exiNow } from '../../core/i18n/extra/exi'
import { ExiWake } from '../../../modules/exi-wake'
import { enableHeyExi, disableHeyExi, HEY_EXI_OFFERED } from './wake'
import { exactAlarmSettingNeeded, openExactAlarmSettings } from './alarms'
import type { ExiCapabilityView } from '../../modules/types'

/**
 * The central capability registry (spec §13). A capability is ON only when the user setting is on
 * AND the OS permission is granted AND the server says it is implemented + available — the three
 * are tracked separately so the UI never shows an "enabled" switch for something that cannot work.
 *
 *   memory        Personal memory + conversation history (server setting: PUT /memory/setting)
 *   reminders     Reminders & alarms (server; needs notifications, exact alarms on Android 12+)
 *   dates         Birthdays & important dates (server; needs notifications to remind)
 *   voice         Voice conversations (microphone + "Speak replies")
 *   notifications OS notification permission
 *   contacts      Contacts & calling (contacts permission; in-app ExiWave calls)
 *   chats         Exi may read chats on this phone (local only)
 *   heyExi        Always-on wake word (Android service)
 */
export type CapId = 'memory' | 'reminders' | 'dates' | 'voice' | 'notifications' | 'contacts' | 'chats' | 'heyExi'
export const CAP_ORDER: CapId[] = ['memory', 'reminders', 'dates', 'voice', 'notifications', 'contacts']

export type Permission = 'granted' | 'denied' | 'blocked' | 'none'
export interface CapState {
  id: CapId
  /** User setting (local pref or server setting). */
  setting: boolean
  permission: Permission
  implemented: boolean
  available: boolean
  /** setting && permission ok && implemented && available */
  enabled: boolean
  /** Something still to do (e.g. exact-alarm page not visited yet). */
  setupIncomplete?: boolean
}

/** Server capability ids → the panel's rows. */
export function capFromServer(id: string | null | undefined): CapId | null {
  switch (id) {
    case 'memory': case 'conversation_history': return 'memory'
    case 'reminders': return 'reminders'
    case 'important_dates': return 'dates'
    case 'voice': return 'voice'
    case 'calling': case 'contacts': return 'contacts'
    case 'notifications': return 'notifications'
    default: return null
  }
}

const EXACT_ASKED = 'exiwave.exi.exactAlarmAsked'

function toPerm(p: { granted: boolean; canAskAgain?: boolean } | null | undefined): Permission {
  if (!p) return 'denied'
  if (p.granted) return 'granted'
  return p.canAskAgain === false ? 'blocked' : 'denied'
}

async function readPermissions(): Promise<{ notifications: Permission; mic: Permission; contacts: Permission; exactAsked: boolean }> {
  const [n, m, c, asked] = await Promise.all([
    Notifications.getPermissionsAsync().catch(() => null),
    ExpoSpeechRecognitionModule.getPermissionsAsync().catch(() => null),
    Contacts.getPermissionsAsync().catch(() => null),
    AsyncStorage.getItem(EXACT_ASKED).catch(() => null)
  ])
  return { notifications: toPerm(n), mic: toPerm(m), contacts: toPerm(c), exactAsked: !!asked }
}

export function useCapabilities() {
  const qc = useQueryClient()
  const prefs = useAppPrefs()
  const [perm, setPerm] = useState<{ notifications: Permission; mic: Permission; contacts: Permission; exactAsked: boolean }>({ notifications: 'denied', mic: 'denied', contacts: 'denied', exactAsked: false })
  const refreshPerms = useCallback(() => { readPermissions().then(setPerm).catch(() => {}) }, [])
  useEffect(() => {
    refreshPerms()
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') refreshPerms() })
    return () => sub.remove()
  }, [refreshPerms])
  const memory = useQuery({ queryKey: ['memory', 'setting'], queryFn: memoryApi.setting, staleTime: 30_000 })
  // Older servers have no /assistant/capabilities: everything is then assumed implemented + available.
  const server = useQuery({ queryKey: ['exi', 'capabilities'], queryFn: assistantApi.capabilities, retry: false, staleTime: 60_000 })
  const srv = useCallback((id: string): Pick<CapState, 'implemented' | 'available'> & { enabled?: boolean } => {
    const row: ExiCapabilityView | undefined = server.data?.find((c) => c.id === id)
    if (!row) return { implemented: true, available: true }
    return { implemented: row.implemented !== false, available: row.available !== false, enabled: row.enabled }
  }, [server.data])

  const caps = useMemo<Record<CapId, CapState>>(() => {
    const mk = (id: CapId, setting: boolean, permission: Permission, s: Pick<CapState, 'implemented' | 'available'>, setupIncomplete = false): CapState =>
      ({ id, setting, permission, implemented: s.implemented, available: s.available, enabled: setting && (permission === 'granted' || permission === 'none') && s.implemented && s.available, setupIncomplete })
    const memOn = memory.data?.enabled ?? srv('memory').enabled ?? false
    const sm = srv('memory'), sr = srv('reminders'), sd = srv('important_dates'), sv = srv('voice'), sc = srv('contacts'), scall = srv('calling')
    return {
      memory: mk('memory', memOn, 'none', sm),
      reminders: mk('reminders', sr.enabled ?? true, perm.notifications, sr, exactAlarmSettingNeeded(!!perm.exactAsked)),
      dates: mk('dates', prefs.exiDates && (sd.enabled ?? true), perm.notifications, sd),
      voice: mk('voice', prefs.exiSpeak, perm.mic, sv),
      notifications: mk('notifications', true, perm.notifications, { implemented: true, available: true }),
      contacts: mk('contacts', true, perm.contacts, { implemented: sc.implemented && scall.implemented, available: sc.available && scall.available }),
      chats: mk('chats', prefs.exiChatAccess, 'none', { implemented: true, available: true }),
      heyExi: mk('heyExi', prefs.heyExi, perm.mic, { implemented: HEY_EXI_OFFERED && ExiWake.isSupported(), available: HEY_EXI_OFFERED && ExiWake.isSupported() })
    }
  }, [memory.data, srv, perm, prefs.exiDates, prefs.exiSpeak, prefs.exiChatAccess, prefs.heyExi])

  const ensureNotifications = useCallback(async (): Promise<boolean> => {
    const cur = await Notifications.getPermissionsAsync()
    if (cur.granted) return true
    if (cur.canAskAgain) { const r = await Notifications.requestPermissionsAsync(); if (r.granted) return true }
    Alert.alert(exiNow('exi.cap.notifications.title'), exiNow('exi.cap.blocked'), [{ text: exiNow('exi.cap.later'), style: 'cancel' }, { text: exiNow('exi.cap.openSettings'), onPress: () => { void Linking.openSettings() } }])
    return false
  }, [])

  /** Performs the real action for a capability. Resolves true only when it is now usable. */
  const enable = useCallback(async (id: CapId, onProgress?: (pct: number) => void): Promise<boolean> => {
    try {
      switch (id) {
        case 'memory': {
          await memoryApi.setEnabled(true)
          await qc.invalidateQueries({ queryKey: ['memory'] }); await qc.invalidateQueries({ queryKey: ['exi', 'capabilities'] })
          return true
        }
        case 'notifications': { const ok = await ensureNotifications(); refreshPerms(); return ok }
        case 'reminders': {
          const ok = await ensureNotifications()
          if (!ok) { refreshPerms(); return false }
          if (exactAlarmSettingNeeded(!!perm.exactAsked)) {
            await AsyncStorage.setItem(EXACT_ASKED, '1').catch(() => {})
            await new Promise<void>((resolve) => Alert.alert(exiNow('exi.cap.exact.title'), exiNow('exi.cap.exact.body'), [
              { text: exiNow('exi.cap.later'), style: 'cancel', onPress: () => resolve() },
              { text: exiNow('exi.cap.exact.allow'), onPress: () => { void openExactAlarmSettings().finally(resolve) } }
            ]))
          }
          refreshPerms()
          return true
        }
        case 'dates': { const ok = await ensureNotifications(); prefs.setExiDates(true); refreshPerms(); return ok }
        case 'voice': {
          const p = await ExpoSpeechRecognitionModule.requestPermissionsAsync()
          if (!p.granted) {
            Alert.alert(exiNow('exi.cap.voice.title'), exiNow('exi.cap.blocked'), [{ text: exiNow('exi.cap.later'), style: 'cancel' }, { text: exiNow('exi.cap.openSettings'), onPress: () => { void Linking.openSettings() } }])
            refreshPerms(); return false
          }
          prefs.setExiSpeak(true); refreshPerms(); return true
        }
        case 'contacts': {
          const p = await withSystemDialog(() => Contacts.requestPermissionsAsync())
          if (!p.granted) {
            Alert.alert(exiNow('exi.cap.contacts.title'), exiNow('exi.cap.blocked'), [{ text: exiNow('exi.cap.later'), style: 'cancel' }, { text: exiNow('exi.cap.openSettings'), onPress: () => { void Linking.openSettings() } }])
            refreshPerms(); return false
          }
          refreshPerms(); return true
        }
        case 'chats': prefs.setExiChatAccess(true); return true
        case 'heyExi': return await enableHeyExi(onProgress)
      }
    } catch { return false }
    return false
  }, [qc, ensureNotifications, refreshPerms, perm.exactAsked, prefs])

  const disable = useCallback(async (id: CapId): Promise<void> => {
    switch (id) {
      case 'memory':
        await new Promise<void>((resolve) => Alert.alert(exiNow('exi.cap.memory.offQ'), exiNow('exi.cap.memory.offHint'), [
          { text: exiNow('exi.cap.later'), style: 'cancel', onPress: () => resolve() },
          { text: exiNow('exi.cap.memory.offDo'), style: 'destructive', onPress: async () => { try { await memoryApi.setEnabled(false); await qc.invalidateQueries({ queryKey: ['memory'] }); await qc.invalidateQueries({ queryKey: ['exi', 'capabilities'] }) } finally { resolve() } } }
        ]))
        return
      case 'voice': prefs.setExiSpeak(false); return
      case 'dates': prefs.setExiDates(false); return
      case 'chats': prefs.setExiChatAccess(false); return
      case 'heyExi': disableHeyExi(); return
      // OS-level permissions can only be revoked in the system settings.
      case 'notifications': case 'contacts': case 'reminders': void Linking.openSettings(); return
    }
  }, [qc, prefs])

  return { caps, enable, disable, refresh: () => { refreshPerms(); void memory.refetch(); void server.refetch() }, loading: memory.isLoading, platform: Platform.OS }
}
