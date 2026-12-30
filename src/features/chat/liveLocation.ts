import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as Location from 'expo-location'
import * as TaskManager from 'expo-task-manager'
import { useMessageStore } from './messageStore'
import { shouldSend, LIVE_MIN_INTERVAL_MS } from './liveLocationModel'
import { parNow } from '../../core/i18n/extra/parity'

/**
 * Live location (WhatsApp): while a share is active this phone sends an end-to-end encrypted 'liveloc'
 * update to the chat whenever it moves (at most every 15 s, plus a heartbeat every 2 min). With
 * "Allow all the time" it keeps going in the background (Android shows a "Sharing live location"
 * notification); otherwise it updates while ExiWave is open. Shares end on their own at `until`.
 */
export type LiveShare = { key: string; msgId: string; until: string; seq: number; last: { lat: number; lng: number; at: number } | null }

interface LiveState {
  shares: LiveShare[]
  upsert: (s: LiveShare) => void
  remove: (msgId: string) => void
}
export const useLiveShares = create<LiveState>()(persist((set) => ({
  shares: [],
  upsert: (s) => set((st) => ({ shares: [...st.shares.filter((x) => x.msgId !== s.msgId), s] })),
  remove: (id) => set((st) => ({ shares: st.shares.filter((x) => x.msgId !== id) }))
}), { name: 'exiwave-live-location', storage: createJSONStorage(() => AsyncStorage) }))

export const LIVE_TASK = 'exiwave-live-location'

async function pushFix(lat: number, lng: number, accuracy: number | undefined) {
  const now = Date.now()
  const st = useLiveShares.getState()
  for (const s of st.shares) {
    if (Date.parse(s.until) <= now) { st.remove(s.msgId); continue }
    if (!shouldSend(s.last, { lat, lng }, now)) continue
    const seq = s.seq + 1
    st.upsert({ ...s, seq, last: { lat, lng, at: now } })
    await useMessageStore.getState().liveLocationUpdate(s.key, s.msgId, { lat, lng, accuracy: accuracy != null ? Math.round(accuracy) : undefined, seq, at: new Date(now).toISOString() }).catch(() => {})
  }
  if (!useLiveShares.getState().shares.length) await stopWatching()
}

// Background updates (only when the person chose "Allow all the time").
if (!TaskManager.isTaskDefined(LIVE_TASK)) {
  TaskManager.defineTask(LIVE_TASK, async ({ data, error }) => {
    if (error || !data) return
    const locs = (data as { locations?: Location.LocationObject[] }).locations ?? []
    const l = locs[locs.length - 1]
    if (l) await pushFix(l.coords.latitude, l.coords.longitude, l.coords.accuracy ?? undefined)
  })
}

let fg: Location.LocationSubscription | null = null

async function startWatching() {
  const bg = await Location.getBackgroundPermissionsAsync().catch(() => null)
  if (bg?.granted) {
    const running = await Location.hasStartedLocationUpdatesAsync(LIVE_TASK).catch(() => false)
    if (!running) {
      await Location.startLocationUpdatesAsync(LIVE_TASK, {
        accuracy: Location.Accuracy.High, timeInterval: LIVE_MIN_INTERVAL_MS, distanceInterval: 10, pausesUpdatesAutomatically: false,
        showsBackgroundLocationIndicator: true,
        foregroundService: { notificationTitle: parNow('par.live.notifTitle'), notificationBody: parNow('par.live.notifBody'), killServiceOnDestroy: false }
      }).catch(() => {})
    }
    return
  }
  if (fg) return
  fg = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, timeInterval: LIVE_MIN_INTERVAL_MS, distanceInterval: 10 },
    (p) => { void pushFix(p.coords.latitude, p.coords.longitude, p.coords.accuracy ?? undefined) }).catch(() => null)
}

async function stopWatching() {
  fg?.remove(); fg = null
  if (await Location.hasStartedLocationUpdatesAsync(LIVE_TASK).catch(() => false)) await Location.stopLocationUpdatesAsync(LIVE_TASK).catch(() => {})
}

/** Start sharing in a chat. Asks for location (and, optionally, background) permission. */
export async function startLiveShare(key: string, minutes: number): Promise<'ok' | 'denied' | 'failed'> {
  const perm = await Location.requestForegroundPermissionsAsync()
  if (!perm.granted) return 'denied'
  await Location.requestBackgroundPermissionsAsync().catch(() => null) // optional: keeps sharing with the app closed
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null)
  if (!pos) return 'failed'
  const msgId = await useMessageStore.getState().sendLiveLocation(key, { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy ?? undefined }, minutes)
  if (!msgId) return 'failed'
  useLiveShares.getState().upsert({ key, msgId, until: new Date(Date.now() + minutes * 60_000).toISOString(), seq: 0, last: { lat: pos.coords.latitude, lng: pos.coords.longitude, at: Date.now() } })
  await startWatching()
  return 'ok'
}

/** Stop sharing (from the bubble or the chat banner). Everyone sees "Live location ended". */
export async function stopLiveShare(msgId: string): Promise<void> {
  const s = useLiveShares.getState().shares.find((x) => x.msgId === msgId)
  useLiveShares.getState().remove(msgId)
  if (s) await useMessageStore.getState().liveLocationUpdate(s.key, msgId, { lat: s.last?.lat ?? 0, lng: s.last?.lng ?? 0, seq: s.seq + 1, at: new Date().toISOString(), stopped: true }).catch(() => {})
  if (!useLiveShares.getState().shares.length) await stopWatching()
}

/** On app start: drop expired shares and resume watching the rest. */
export async function resumeLiveShares(): Promise<void> {
  const now = Date.now()
  for (const s of useLiveShares.getState().shares) if (Date.parse(s.until) <= now) useLiveShares.getState().remove(s.msgId)
  if (useLiveShares.getState().shares.length) await startWatching()
}
