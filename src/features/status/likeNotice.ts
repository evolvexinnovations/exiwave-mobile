import { Platform } from 'react-native'
import * as Notifications from 'expo-notifications'
import { notificationSenderName } from '../../core/push/senderName'
import { rStatusNow } from '../../core/i18n/extra/r1116Status'
import { isGenericLikeBanner, likeNoticeBody, likeNoticeId, type LikeNoticeData } from './likeNoticeModel'

/**
 * "Neetha liked your status" (tester row 33). The server's push can't carry a name — it passes through
 * Expo/FCM and the lock screen, and the server never knows your contact names — so the phone words it:
 * the name you saved for them (ExiWave alias or phone contacts), else their number, else their profile
 * name from the realtime frame. Takes down the server's generic banner for the same like.
 */
export async function notifyStatusLike(likerId: string, statusId: string | null, profileName?: string | null): Promise<void> {
  if (!likerId) return
  let name: string | null = null
  try { name = await notificationSenderName(likerId, '') } catch { name = null }
  if (!name?.trim()) name = profileName?.trim() || null
  await dismissGenericLike(likerId, statusId)
  try {
    await Notifications.scheduleNotificationAsync({
      identifier: likeNoticeId(statusId ?? 'any', likerId),
      content: {
        title: rStatusNow('rstatus.likeNotif.title'),
        body: likeNoticeBody(rStatusNow('rstatus.likeNotif.body'), name, rStatusNow('rstatus.likeNotif.someone')),
        sound: 'default',
        data: { type: 'status.like', likerId, local: '1', ...(statusId ? { statusId } : {}) }
      },
      // 28 Dec: on the general channel (was expo's silent fallback channel; Android reads it from the trigger).
      trigger: Platform.OS === 'android' ? { channelId: 'default' } : null
    })
  } catch { /* notifications unavailable */ }
}

/** Remove the server's "Someone liked your status." for this like, if it is showing. */
export async function dismissGenericLike(likerId: string, statusId: string | null): Promise<void> {
  try {
    for (const n of await Notifications.getPresentedNotificationsAsync()) {
      if (isGenericLikeBanner(n.request.content.data as LikeNoticeData, likerId, statusId)) {
        await Notifications.dismissNotificationAsync(n.request.identifier).catch(() => {})
      }
    }
  } catch { /* nothing shown / not available */ }
}
