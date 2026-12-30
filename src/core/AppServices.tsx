import { installTypingListener } from '../features/chat/typing'
import { selfPublished } from '../features/chat/keyStatus'
import { devicesApi } from '../modules/devices'
import { ensureOwnCountry } from '../features/contacts/ownCountry'
import { notifyStatusLike } from '../features/status/likeNotice'
import { installChatSync } from '../features/chat/chatSync'
import { installStickerSync } from '../features/stickers/stickerSync'
import { installMembershipEvents } from '../features/groups/membershipEvents'
import { useEffect, useRef } from 'react'
import { reportDeviceIdentity } from '../features/devices/identity'
import { askLoginLocationOnce } from '../features/devices/loginLocation'
// Media encryption uses the native secretbox when this build has it (side-effect import; see secretboxCore).
import './crypto/secretboxFast'
import { AppState, Platform, ToastAndroid } from 'react-native'
import * as Notifications from 'expo-notifications'
import { router } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { realtime, type RealtimeFrame } from './realtime/ws'
import { openFromPush, keepPushRegistered, type PushData } from './push/push'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useIncomingShare } from '../features/share/shareIntent'
import { NO_BACKUP_FOUND_KEY } from '../features/backup/BackupNudge'
import { useCallStore } from './calls/callStore'
import { ExiCalls } from '../../modules/exi-calls'
import { callNow } from './i18n/extra/call1130'
import { useMessageStore, resendNetworkFailed } from '../features/chat/messageStore'
import { handleHistoryRequest } from '../features/chat/historySync'
import { reconcileTray } from '../features/chat/notifier'
import { onConnectivityRestored } from './network/connectivity'
import { countPersistedMessages } from '../features/chat/persistence'
import { maybeAutoBackup } from '../features/backup/backup'
import { syncBackgroundBackupRegistration } from '../features/backup/backgroundTask' // also defines the headless task
import { useBackupStore } from '../features/backup/backupStore'
import { subscribeGamesRealtime } from '../features/games/store'
import { subscribeRoomsRealtime } from '../features/games/roomStore'
import { backupsApi } from '../modules/backups'
import { restoreSkipKey, shouldOfferRestore } from '../features/backup/restoreOffer'
import { isGoogleDriveLinked, driveTarget } from '../features/backup/googleDrive'
import { useAuthStore } from './auth/authStore'
import { useAppPrefs } from './prefs/appPrefs'
import { ensureKeys } from './crypto/keystore'
import { syncHeyExi } from '../features/exi/wake'
import { setOwnPhone } from '../shared/phone'
import { hydratePhonebook, syncPhonebook, setOnContactsChanged } from '../features/contacts/phonebook'
import { sharePhonebook } from '../features/contacts/phonebookShare'
import { useMe } from '../hooks/useMe'
import { reconcileAlarms } from '../features/exi/alarms'
import { ExiWake } from '../../modules/exi-wake'
import { resumeLiveShares } from '../features/chat/liveLocation'
import { startScheduledSync } from '../features/chat/scheduledSync'
import { installFullScreenRinging } from '../features/calls/fullScreenRing'
import { handleChatNotificationResponse, registerChatActionTask } from '../features/chat/notificationActions'
import { installVoiceChatListener, useVoiceChat } from '../features/voicechat/voiceChatStore'

// Coalesce bursts of message frames into a single sync so we pull once, not per-frame.
let syncScheduled = false
function scheduleSync() {
  if (syncScheduled) return
  syncScheduled = true
  setTimeout(() => {
    syncScheduled = false
    void useMessageStore.getState().sync().catch(() => {})
  }, 120)
}

/**
 * Everything that runs while signed in: the realtime connection (turning frames into cache
 * invalidations and call events), push registration, and push-tap handling.
 */
/** Notification taps already routed in this app run (see the cold-start handler below). */
const handledTaps = new Set<string>()

export function AppServices() {
  const qc = useQueryClient()
  const onCallFrame = useCallStore((s) => s.onFrame)
  // Files / text shared to ExiWave from other apps open "Share to…" (TC-301: Wave and shake-to-Wave are gone).
  useIncomingShare()

  useEffect(() => { void resumeLiveShares().catch(() => {}) }, [])
  // 3 Dec: scheduled messages sent by the server show up in this phone's chat; needs-phone ones go out from here.
  useEffect(() => { startScheduledSync() }, [])
  // TC-129-03: opening ExiWave during a normal phone call says at once that ExiWave calls must wait
  // (a held ExiWave call shows "Call On Hold" on its own screen instead).
  useEffect(() => {
    const check = () => {
      if (Platform.OS !== 'android' || useCallStore.getState().phase !== 'idle') return
      if (ExiCalls.phoneCallState() === 'offhook') { try { ToastAndroid.show(callNow('phone.openNotice'), ToastAndroid.LONG) } catch { /* no toast */ } }
    }
    check()
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') check() })
    return () => sub.remove()
  }, [])
  // Connection back (TC-09 D/F): messages that failed only for lack of internet go out on their own, once,
  // after the radio has had a moment to carry traffic. Same clientMessageId → never a duplicate.
  useEffect(() => onConnectivityRestored(() => { setTimeout(() => { void resendNetworkFailed().catch(() => {}) }, 1500) }), [])
  // 30 Dec (owner: messages waiting for the net must go out by themselves): also when the app comes back to the front
  // (the connection may have returned while it was in the background).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') setTimeout(() => { void resendNetworkFailed().catch(() => {}) }, 1500) })
    return () => sub.remove()
  }, [])
  useEffect(() => installFullScreenRinging(), [])
  // Group voice chats: quiet "voice chat started" banners; leave the room on sign-out.
  useEffect(() => { const off = installVoiceChatListener(); return () => { off(); void useVoiceChat.getState().leave() } }, [])

  useEffect(() => {
    installTypingListener()
    installMembershipEvents()
    installChatSync() // pins, archive, mute, favourites, unread, starred, clear: same on web and linked devices
    installStickerSync() // 24 Dec: My stickers are the same on the phone and ExiWave Web
    realtime.start()
    const off = realtime.on((frame: RealtimeFrame) => {
      const type = frame.type
      if (handleHistoryRequest(frame as never)) return
      if (type === 'realtime.connected') {
        // Catch up on anything that arrived while we were disconnected.
        scheduleSync()
      } else if (type.startsWith('message.')) {
        // The chat view is driven by the message store, not react-query: pull the new envelope(s) in.
        scheduleSync()
      } else if (type.startsWith('call.')) {
        onCallFrame(frame)
        qc.invalidateQueries({ queryKey: ['calls'] })
        // 5 Dec: group calls in Calls and inside the group.
        if (type.startsWith('call.group')) {
          qc.invalidateQueries({ queryKey: ['group-calls'] })
          const gid = (frame as { data?: { groupId?: string } }).data?.groupId
          if (gid) qc.invalidateQueries({ queryKey: ['group', gid, 'calls'] })
        }
      } else if (type.startsWith('group.') || type.startsWith('circle.')) {
        qc.invalidateQueries({ queryKey: ['groups'] })
        qc.invalidateQueries({ queryKey: ['circles'] })
        // Badge / verification changes: drop every cached copy of that community so no stale "verified" survives.
        qc.invalidateQueries({ queryKey: ['circle'] })
        qc.invalidateQueries({ queryKey: ['verification'] })
      } else if (type === 'status.new' || type === 'status.like' || type === 'status.live') {
        qc.invalidateQueries({ queryKey: ['status'] })
        if (type === 'status.like') {
          // Online: the server sends no push, only this frame — raise "Neetha liked your status" here (row 33).
          const d = frame.data ?? {}
          const likerId = typeof d.likerId === 'string' ? d.likerId : ''
          if (likerId) void notifyStatusLike(likerId, typeof d.statusId === 'string' ? d.statusId : null, typeof d.likerName === 'string' ? d.likerName : null)
        }
      } else if (type === 'list.changed') {
        qc.invalidateQueries({ queryKey: ['lists'] })
      } else if (type.startsWith('reminder.')) {
        qc.invalidateQueries({ queryKey: ['reminders'] })
      } else if (type === 'policy.changed') {
        qc.invalidateQueries({ queryKey: ['policy'] })
      }
    })
    const tidyTray = () => {
      const st = useMessageStore.getState()
      const byKey: Record<string, number> = {}
      for (const c of st.conversations()) byKey[c.key] = c.unread
      void reconcileTray(byKey, st.unreadTotal())
    }
    const sub = AppState.addEventListener('change', (s) => {
      // 5 Dec: also tidy the tray (and the icon number) for chats already read.
      if (s === 'active') { scheduleSync(); setTimeout(tidyTray, 2500) }
    })
    const firstTidy = setTimeout(tidyTray, 6000)
    return () => { off(); sub.remove(); clearTimeout(firstTidy); void realtime.stop() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Generate + (re)publish this device's E2E keys whenever we're signed in. Reacting to the auth
  // state — not just reading it once on mount — is essential: a user who signs in AFTER this provider
  // mounts (fresh registration/login) would otherwise never publish keys, and no one could send to
  // them (senders would have nothing to encrypt to). ensureKeys is idempotent and self-healing.
  const keysUserId = useAuthStore((s) => s.userId)
  const keysDeviceId = useAuthStore((s) => s.deviceId)
  const keysStatus = useAuthStore((s) => s.status)
  useEffect(() => {
    if (keysStatus === 'signedIn' && keysUserId) {
      // Device-aware: a new sign-in = a new server device row, which needs its own key publish.
      // 11 Dec: if secure storage can't be read yet (start-up / unlock), try again shortly instead of giving up
      // for this whole run (and never generate replacement keys - see keystore.loadStrict).
      let alive = true
      const attempt = (n: number) => {
        ensureKeys(keysUserId, keysDeviceId)
          // 5 Dec: the phone's own "already published" note can be wrong (server row reset, restore). Ask the
          // server once per start; if this device has no keys there, publish again.
          .then(() => devicesApi.list())
          .then((list) => selfPublished(list, keysDeviceId) === false ? ensureKeys(keysUserId, keysDeviceId, { force: true }) : undefined)
          .catch((e) => {
            if (__DEV__) console.warn('[e2ee] key setup failed', e)
            if (alive && n < 5) setTimeout(() => { if (alive) attempt(n + 1) }, 3000 * (n + 1))
          })
      }
      attempt(0)
      return () => { alive = false }
    }
  }, [keysStatus, keysUserId, keysDeviceId])
  // 2 Dec: note which phone this sign-in is on (Android ID / model / OS — IMEI is not readable on Android 10+).
  useEffect(() => {
    if (keysStatus === 'signedIn' && keysUserId) {
      reportDeviceIdentity(keysDeviceId).catch(() => {})
      // 3 Dec: where this sign-in happened — once, only if the person agrees.
      const h = setTimeout(() => { void askLoginLocationOnce(keysDeviceId) }, 4000)
      return () => clearTimeout(h)
    }
  }, [keysStatus, keysUserId, keysDeviceId])

  // Chat backup: (1) run a scheduled backup if one is due, on sign-in and whenever the app returns to
  // the foreground; (2) once per session, if this phone has no chats but the account has a cloud
  // backup (= a new phone), offer to restore it.
  const offeredRestore = useRef(false)
  const backupFrequency = useBackupStore((s) => s.frequency)
  useEffect(() => {
    if (keysStatus !== 'signedIn' || !keysUserId) return
    void syncBackgroundBackupRegistration() // OS-level schedule (runs while the app is closed)
  }, [keysStatus, keysUserId, backupFrequency])
  useEffect(() => {
    if (keysStatus !== 'signedIn' || !keysUserId) return
    const uid = keysUserId
    void maybeAutoBackup(uid)
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void maybeAutoBackup(uid) })
    if (!offeredRestore.current) {
      offeredRestore.current = true
      ;(async () => {
        try {
          if ((await countPersistedMessages()) > 0) return
          // ExiWave cloud is checked for every account; Google Drive only if this phone linked it.
          const [cloudInfo, drive, skipped] = await Promise.all([
            backupsApi.info().catch(() => null),
            isGoogleDriveLinked().then((linked) => (linked ? driveTarget.info().then((i) => i.exists) : false)).catch(() => false),
            AsyncStorage.getItem(restoreSkipKey(uid)).catch(() => null)
          ])
          const cloud = !!cloudInfo?.exists
          // Phone test 2 Dec: after "Skip for now" the same backup was offered again on every launch.
          if (shouldOfferRestore(cloud || drive, cloudInfo?.updatedAt, skipped)) router.push('/restore')
          // Skipped earlier: Settings → Chat backup can still restore it.
          else if (cloud || drive) return
          // Fresh install with nothing to restore: the chat list explains why and offers to turn backup on.
          else void AsyncStorage.setItem(NO_BACKUP_FOUND_KEY, '1').catch(() => {})
        } catch { /* offline or no backup — nothing to offer */ }
      })()
    }
    return () => sub.remove()
  }, [keysStatus, keysUserId])

  // Address-book names for everyone on ExiWave (WhatsApp-style), refreshed on sign-in and foreground.
  useEffect(() => {
    if (keysStatus !== 'signedIn') return
    setOnContactsChanged(() => qc.invalidateQueries({ queryKey: ['contacts'] }))
    // Own country first, so numbers saved without +91 match the right people.
    // Saved names also go (end-to-end encrypted) to my linked ExiWave Web, so it shows them too.
    void ensureOwnCountry().catch(() => {}).then(() => hydratePhonebook()).then(() => syncPhonebook()).then(() => sharePhonebook())
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void syncPhonebook().then(() => sharePhonebook()) })
    return () => sub.remove()
  }, [keysStatus])

  // Contact-number normalisation defaults to the user's own country (from their registered number).
  const me = useMe()
  useEffect(() => { setOwnPhone(me.data?.phoneNumber) }, [me.data?.phoneNumber])

  // Games: keep challenge state/badges live from app start (ref-counted; returns an unsubscribe).
  useEffect(() => subscribeGamesRealtime(), [])
  // Multiplayer rooms (Ludo / Chess / Sudoku): invites, lobby and match updates via `game.room` frames.
  useEffect(() => subscribeRoomsRealtime(), [])

  // "Hey Exi": (re)start the wake-word service whenever the app comes forward (Android can't start a
  // mic service from the background, e.g. after a reboot), and keep it off the microphone during calls.
  const heyExi = useAppPrefs((s) => s.heyExi)
  const callPhase = useCallStore((s) => s.phase)
  useEffect(() => {
    if (keysStatus !== 'signedIn') return
    syncHeyExi()
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') syncHeyExi() })
    return () => sub.remove()
  }, [keysStatus, heyExi])
  useEffect(() => {
    if (!heyExi) return
    if (callPhase === 'idle') ExiWake.resume(); else ExiWake.pause()
  }, [callPhase, heyExi])

  // Exi alarms ring from the phone: keep the exact local notifications in step with the server's list.
  useEffect(() => {
    if (keysStatus !== 'signedIn') return
    void reconcileAlarms()
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void reconcileAlarms() })
    return () => sub.remove()
  }, [keysStatus])

  // Disappearing messages: sweep elapsed timers every minute and whenever the app comes forward.
  useEffect(() => {
    const sweep = () => useMessageStore.getState().sweepExpired()
    sweep()
    const id = setInterval(sweep, 60_000)
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') sweep() })
    return () => { clearInterval(id); sub.remove() }
  }, [])

  // 18 Dec: registered for pushes until it sticks (retries, foreground, token change) - not just once at start.
  useEffect(() => keepPushRegistered(), [])
  useEffect(() => {
    // Warm taps (app already running).
    const signedInAt = Date.now()
    void registerChatActionTask()
    const tap = Notifications.addNotificationResponseReceivedListener((r) => {
      handledTaps.add(`${r.notification.request.identifier}:${r.notification.date}`)
      // "Reply" / "Mark as read" on a message notification: done in place, the app doesn't open the chat.
      if (handleChatNotificationResponse(r)) return
      openFromPush(r.notification.request.content.data as PushData)
    })
    // Cold start: a tap that launched the app isn't delivered to the listener above, so route from
    // the last response once. Guarded so we don't double-handle the same tap on a warm start.
    // The "last response" survives sign-out, so it is remembered per launch: signing in again (this
    // component remounts) must not replay a tap from before.
    Notifications.getLastNotificationResponseAsync()
      .then((r) => {
        if (!r) return
        const id = `${r.notification.request.identifier}:${r.notification.date}`
        if (handledTaps.has(id)) return
        handledTaps.add(id)
        // Older than this launch's sign-in? It was for whoever was signed in then.
        if (r.notification.date && r.notification.date < signedInAt - 60_000) return
        if (handleChatNotificationResponse(r)) return
        openFromPush(r.notification.request.content.data as PushData)
      })
      .catch(() => { /* ignore */ })
    return () => tap.remove()
  }, [])

  return null
}
