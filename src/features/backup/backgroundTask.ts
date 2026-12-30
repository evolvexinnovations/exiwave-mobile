import * as TaskManager from 'expo-task-manager'
import * as BackgroundTask from 'expo-background-task'
import { useAuthStore } from '../../core/auth/authStore'
import { bootstrapSession } from '../../core/auth/session'
import { useBackupStore } from './backupStore'
import { maybeAutoBackup } from './backup'

/**
 * Scheduled backups while the app is CLOSED — Android WorkManager / iOS BGTaskScheduler via
 * expo-background-task. The OS decides the exact moment (it batches work to save battery; on
 * Android roughly every `minimumInterval` minutes, on iOS typically overnight), and we only do
 * anything if a backup is actually due per the user's Daily/Weekly/Monthly choice. The task body
 * runs headless, so it restores the signed-in session itself before working.
 */
export const BACKUP_TASK = 'exiwave-chat-backup'
const EVERY_MINUTES = 6 * 60 // check a few times a day; the schedule decides whether to back up

TaskManager.defineTask(BACKUP_TASK, async () => {
  try {
    if (useAuthStore.getState().status === 'switching') return BackgroundTask.BackgroundTaskResult.Success
    if (useAuthStore.getState().status !== 'signedIn') await bootstrapSession()
    const uid = useAuthStore.getState().userId
    if (!uid || useAuthStore.getState().status !== 'signedIn') return BackgroundTask.BackgroundTaskResult.Success
    await maybeAutoBackup(uid)
    return BackgroundTask.BackgroundTaskResult.Success
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed
  }
})

/** Keep the OS registration in sync with the user's preference (idempotent; safe to call often). */
export async function syncBackgroundBackupRegistration(): Promise<void> {
  try {
    const wantOn = useBackupStore.getState().frequency !== 'manual'
    const status = await BackgroundTask.getStatusAsync()
    const registered = await TaskManager.isTaskRegisteredAsync(BACKUP_TASK)
    if (wantOn && status === BackgroundTask.BackgroundTaskStatus.Available && !registered) {
      await BackgroundTask.registerTaskAsync(BACKUP_TASK, { minimumInterval: EVERY_MINUTES })
    } else if (!wantOn && registered) {
      await BackgroundTask.unregisterTaskAsync(BACKUP_TASK)
    }
  } catch { /* background execution unavailable on this device/OS — foreground schedule still runs */ }
}

/** For the settings screen: is background backup actually possible here? */
export async function backgroundBackupAvailable(): Promise<boolean> {
  try { return (await BackgroundTask.getStatusAsync()) === BackgroundTask.BackgroundTaskStatus.Available } catch { return false }
}
