/** Which backup reminder (if any) the chat list shows. Pure, so it is unit-tested. */
export function backupNudgeState(s: { hasPassword: boolean; snoozedUntil: number; noneFoundOnInstall: boolean; now: number }): null | 'setup' | 'noneFound' {
  if (s.hasPassword) return null                 // backup is on — nothing to nag about
  if (s.noneFoundOnInstall) return 'noneFound'   // just reinstalled and there was nothing to restore: always explain once
  if (s.snoozedUntil > s.now) return null
  return 'setup'
}
