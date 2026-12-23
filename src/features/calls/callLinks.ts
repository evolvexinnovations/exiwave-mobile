import * as Notifications from 'expo-notifications'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { APP_CONFIG } from '../../core/config'
import { CHANNELS, createAndroidChannels } from '../../core/push/push'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { styledChannel } from '../notifications/notifStyle'
import { parNow } from '../../core/i18n/extra/parity'
import type { CallLink } from '../../modules/round5'

/** The shareable web link; the app opens exiwave://call/<token> and the site hands phones to the app. */
export function callLinkUrl(token: string): string {
  return `${APP_CONFIG.inviteUrl.replace(/\/+$/, '')}/call/${token}`
}

const KEY = 'exiwave-call-reminders'
type Map = Record<string, string[]>
async function read(): Promise<Map> { try { return JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}') as Map } catch { return {} } }
async function write(m: Map) { await AsyncStorage.setItem(KEY, JSON.stringify(m)).catch(() => {}) }

/** Scheduled calls: a local reminder 15 minutes before and one at the start (like WhatsApp's event reminders). */
export async function scheduleCallReminders(link: CallLink): Promise<void> {
  await cancelCallReminders(link.id)
  if (!link.scheduledAt) return
  const at = new Date(link.scheduledAt).getTime()
  const name = link.title || parNow(link.media === 'video' ? 'par.cl.videoCall' : 'par.cl.voiceCall')
  const ids: string[] = []
  try {
    await createAndroidChannels()
    for (const [when, body] of [[at - 15 * 60_000, parNow('par.cl.remindSoon')], [at, parNow('par.cl.remindNow')]] as const) {
      if (when <= Date.now() + 5_000) continue
      ids.push(await Notifications.scheduleNotificationAsync({
        content: { title: name, body, data: { type: 'call.link', token: link.token, local: true } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(when), channelId: styledChannel(CHANNELS.default, useAppPrefs.getState().notifStyle) }
      }))
    }
  } catch { /* reminders are best-effort; the call still shows in the Calls tab */ }
  const m = await read(); m[link.id] = ids; await write(m)
}

export async function cancelCallReminders(linkId: string): Promise<void> {
  const m = await read()
  for (const id of m[linkId] ?? []) await Notifications.cancelScheduledNotificationAsync(id).catch(() => {})
  if (m[linkId]) { delete m[linkId]; await write(m) }
}

/** Time checks kept out of render bodies (the compiler wants renders pure). */
export const isPast = (d: Date): boolean => d.getTime() < Date.now()
export const startsLater = (iso: string | null, minutes: number): boolean => !!iso && new Date(iso).getTime() > Date.now() + minutes * 60_000
export const notOverYet = (iso: string | null): boolean => !!iso && new Date(iso).getTime() > Date.now() - 60 * 60_000
