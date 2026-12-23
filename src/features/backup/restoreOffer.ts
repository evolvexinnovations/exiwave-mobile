/**
 * "Restore your chats" offer (pure; tested in test/phone-1202.test.ts). On a phone with no messages the app
 * offers the account's backup once per launch. After the person taps Skip, the same backup is not offered
 * again; a NEWER backup (a different updatedAt) is offered once more.
 */
export const restoreSkipKey = (userId: string) => `exiwave.restore.skipped.${userId}`

/** What to remember when the person skips (the backup they declined). */
export function skippedMarker(updatedAt: string | null | undefined): string {
  return updatedAt || 'any'
}

/** Offer the restore screen? `skipped` = what restoreSkipKey holds (null = never skipped). */
export function shouldOfferRestore(hasBackup: boolean, backupUpdatedAt: string | null | undefined, skipped: string | null): boolean {
  if (!hasBackup) return false
  if (!skipped) return true
  if (skipped === 'any') return false
  return !!backupUpdatedAt && backupUpdatedAt !== skipped
}

/** The newer of this phone's last backup time and the backup the cloud has (either may be missing). */
export function newestBackupAt(local: string | null | undefined, cloud: string | null | undefined): string | null {
  if (!local) return cloud || null
  if (!cloud) return local
  return Date.parse(cloud) > Date.parse(local) ? cloud : local
}
