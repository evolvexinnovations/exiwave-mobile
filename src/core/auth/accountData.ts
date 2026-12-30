import AsyncStorage from '@react-native-async-storage/async-storage'
import { queryClient } from '../query'

/**
 * What belongs to ONE signed-in account on this phone, beyond chats and keys. Loaded lazily so the
 * auth layer doesn't import feature screens at start-up (and to avoid import cycles).
 */

/** A different account is signing in: nothing of the previous one may show through. */
export async function wipePreviousAccountData(): Promise<void> {
  // Exi conversation history (kept in the Exi tab between launches).
  await AsyncStorage.multiRemove(['exiwave.exi.turns', 'exiwave.backup.nudgeSnoozedUntil']).catch(() => {})
  // Backup settings + "already uploaded" bookkeeping, and the previous user's Google Drive sign-in.
  try {
    const { useBackupStore } = require('../../features/backup/backupStore') as typeof import('../../features/backup/backupStore') // eslint-disable-line @typescript-eslint/no-require-imports
    useBackupStore.setState(useBackupStore.getInitialState(), true)
    await useBackupStore.persist.clearStorage()
  } catch { /* ignore */ }
  try {
    const { forgetGoogleDriveLocally } = require('../../features/backup/googleDrive') as typeof import('../../features/backup/googleDrive') // eslint-disable-line @typescript-eslint/no-require-imports
    await forgetGoogleDriveLocally()
  } catch { /* ignore */ }
  // Per-chat settings (locked, pinned, muted, wallpapers, timers) and who may see my status.
  try {
    const { useChatPrefs } = require('../../features/chat/chatPrefs') as typeof import('../../features/chat/chatPrefs') // eslint-disable-line @typescript-eslint/no-require-imports
    useChatPrefs.setState(useChatPrefs.getInitialState(), true)
    await useChatPrefs.persist.clearStorage()
  } catch { /* ignore */ }
  // Archived/unread marks, drafts, starred messages and remembered security codes.
  try {
    const { useChatExtras } = require('../../features/chat/chatExtras') as typeof import('../../features/chat/chatExtras') // eslint-disable-line @typescript-eslint/no-require-imports
    useChatExtras.setState(useChatExtras.getInitialState(), true)
    await useChatExtras.persist.clearStorage()
  } catch { /* ignore */ }
  try {
    const { useBroadcasts } = require('../../features/chat/broadcasts') as typeof import('../../features/chat/broadcasts') // eslint-disable-line @typescript-eslint/no-require-imports
    useBroadcasts.setState(useBroadcasts.getInitialState(), true)
    await useBroadcasts.persist.clearStorage()
  } catch { /* ignore */ }
  try {
    const { useKeyWatch } = require('../../features/chat/keyWatch') as typeof import('../../features/chat/keyWatch') // eslint-disable-line @typescript-eslint/no-require-imports
    useKeyWatch.setState(useKeyWatch.getInitialState(), true)
    await useKeyWatch.persist.clearStorage()
  } catch { /* ignore */ }
  try {
    const { useStatusPrivacy } = require('../../features/status/statusPrivacy') as typeof import('../../features/status/statusPrivacy') // eslint-disable-line @typescript-eslint/no-require-imports
    useStatusPrivacy.setState(useStatusPrivacy.getInitialState(), true)
    await useStatusPrivacy.persist.clearStorage()
  } catch { /* ignore */ }
}

/** The session on this phone ended (sign-out, revoked, suspended). */
export function onLocalSessionEnded(): void {
  // Server data cached by screens (contacts, groups, calls, status…) belongs to the old session.
  queryClient.cancelQueries().catch(() => {})
  queryClient.clear()
  // A call can't outlive the session: hang it up (best effort) and drop the call screen.
  try {
    const { useCallStore } = require('../calls/callStore') as typeof import('../calls/callStore') // eslint-disable-line @typescript-eslint/no-require-imports
    const c = useCallStore.getState()
    if (c.phase === 'incoming') void c.declineIncoming().catch(() => c.reset())
    else if (c.phase !== 'idle') void c.hangUp().catch(() => c.reset())
  } catch { /* ignore */ }
}
