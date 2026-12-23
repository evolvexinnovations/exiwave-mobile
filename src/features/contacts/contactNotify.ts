import { Platform } from 'react-native'
import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as Notifications from 'expo-notifications'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { spaceOfChatNow, useSpacePrefs } from '../spaces/spacePrefs'
import { spaceNotify } from '../spaces/spaceModel'
import { callAlert, channelSpec, DEFAULT_NOTIFY, isCustomNotify, sanitizeNotify, type ChannelSpec, type ContactNotify } from './contactNotifyModel'

export type { ContactNotify, ChannelSpec }

/** Same ids as CHANNELS.personal / CHANNELS.group in core/push/push.ts (not imported: that module has start-up side effects). */
const BASE_IDS = { direct: 'messages-v2', group: 'groups-v2' } as const

type State = {
  /** chat key ("direct:<userId>" / "group:<groupId>") → custom settings; absent = default. */
  byKey: Record<string, ContactNotify>
  set: (key: string, patch: Partial<ContactNotify>) => void
  reset: (key: string) => void
}

/** Per-contact (and per-group) notification settings, kept on this phone (like WhatsApp's custom notifications). */
export const useContactNotify = create<State>()(persist((set) => ({
  byKey: {},
  set: (key, patch) => set((s) => {
    const next = sanitizeNotify({ ...(s.byKey[key] ?? DEFAULT_NOTIFY), ...patch })
    const byKey = { ...s.byKey }
    if (isCustomNotify(next)) byKey[key] = next; else delete byKey[key]
    return { byKey }
  }),
  reset: (key) => set((s) => { const byKey = { ...s.byKey }; delete byKey[key]; return { byKey } })
}), {
  name: 'exiwave.contactNotify',
  storage: createJSONStorage(() => AsyncStorage),
  partialize: (s) => ({ byKey: s.byKey })
}))

function keyOf(chatId: string): { key: string; kind: 'direct' | 'group' } {
  if (chatId.startsWith('group:')) return { key: chatId, kind: 'group' }
  if (chatId.startsWith('direct:')) return { key: chatId, kind: 'direct' }
  return { key: `direct:${chatId}`, kind: 'direct' }
}

/** Settings for a chat key or a bare user id (bare = direct chat). */
export function notifyFor(chatId: string): ContactNotify {
  return useContactNotify.getState().byKey[keyOf(chatId).key] ?? DEFAULT_NOTIFY
}

/**
 * The notification channel (and sound / vibration) a new-message notification for this chat must use.
 * Pure read of the saved settings: "direct:<id>", "group:<id>" or a bare user id.
 */
export function channelFor(chatId: string): ChannelSpec {
  const { key, kind } = keyOf(chatId)
  const own = useContactNotify.getState().byKey[key] ?? null
  // 23 Dec (Group / Circle settings → Notification Sound, Vibration): a group without its own settings follows its space.
  if (!isCustomNotify(own) && kind === 'group') {
    const space = spaceOfChatNow(key)
    const n = space ? spaceNotify(useSpacePrefs.getState()[space], space) : null
    if (n) return channelSpec(n, 'group', BASE_IDS)
  }
  return channelSpec(own, kind, BASE_IDS)
}

const made = new Set<string>()
/** Android: create the custom channel once before posting on it (no-op for the normal channels / iOS). */
export async function ensureChannel(spec: ChannelSpec, label: string): Promise<void> {
  if (Platform.OS !== 'android' || !spec.custom || made.has(spec.id)) return
  try {
    await Notifications.setNotificationChannelAsync(spec.id, {
      name: label,
      groupId: 'chats',
      importance: Notifications.AndroidImportance.HIGH,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      showBadge: true,
      sound: spec.sound,
      enableVibrate: spec.enableVibrate,
      ...(spec.vibrationPattern ? { vibrationPattern: spec.vibrationPattern } : {})
    })
    made.add(spec.id)
  } catch { /* the normal channel is used instead */ }
}

/** How an incoming call from this person should ring (for the ringer; 'default' = unchanged behaviour). */
export function ringFor(userId: string): { ring: 'default' | 'bundled' | 'none'; vibrate: boolean } {
  const p = useAppPrefs.getState()
  return callAlert(useContactNotify.getState().byKey[`direct:${userId}`] ?? null, { tone: p.callRingtone, vibrate: p.callVibrate })
}
