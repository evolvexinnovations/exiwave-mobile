import { useEffect, useState } from 'react'
import { View, Pressable } from 'react-native'
import { useRouter } from 'expo-router'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../ui/components'
import { useTheme, BRAND } from '../../ui/theme'
import { useAuthStore } from '../../core/auth/authStore'
import { useW8T } from '../../core/i18n/extra/wave8'
import { hasBackupPassword } from './backup'
import { useBackupStore } from './backupStore'
import { backupNudgeState } from './nudge'

const SNOOZE_KEY = 'exiwave.backup.nudgeSnoozedUntil'
export const NO_BACKUP_FOUND_KEY = 'exiwave.backup.noneFoundOnInstall'

/**
 * Chats are end-to-end encrypted and stored only on the phone, so uninstalling loses them unless a backup
 * exists. Until the user turns backup on, the chat list shows this card (snoozable for a week). After a
 * reinstall where no backup existed, it says so plainly.
 */
export function BackupNudge() {
  const t = useTheme()
  const w = useW8T()
  const router = useRouter()
  const userId = useAuthStore((s) => s.userId)
  const lastBackupAt = useBackupStore((s) => s.lastBackupAt)
  const [show, setShow] = useState<null | 'setup' | 'noneFound'>(null)

  useEffect(() => {
    if (!userId) return
    let alive = true
    void (async () => {
      const [hasPwd, snooze, noneFound] = await Promise.all([
        hasBackupPassword(userId), AsyncStorage.getItem(SNOOZE_KEY).catch(() => null), AsyncStorage.getItem(NO_BACKUP_FOUND_KEY).catch(() => null)
      ])
      if (alive) setShow(backupNudgeState({ hasPassword: hasPwd, snoozedUntil: snooze ? Number(snooze) : 0, noneFoundOnInstall: noneFound === '1', now: Date.now() }))
    })()
    return () => { alive = false }
  }, [userId, lastBackupAt])

  if (!show) return null
  const snooze = () => {
    setShow(null)
    void AsyncStorage.setItem(SNOOZE_KEY, String(Date.now() + 7 * 24 * 3600_000)).catch(() => {})
    void AsyncStorage.removeItem(NO_BACKUP_FOUND_KEY).catch(() => {})
  }
  return (
    <View style={{ marginHorizontal: t.spacing.lg, marginBottom: t.spacing.sm, padding: 14, borderRadius: 16, backgroundColor: t.colors.accentSoft, borderWidth: 1, borderColor: `rgba(${BRAND.accentRgb},0.35)`, gap: 10 }}>
      <Row gap={10} style={{ alignItems: 'flex-start' }}>
        <Ionicons name={show === 'noneFound' ? 'alert-circle' : 'cloud-upload'} size={22} color={t.colors.primary} />
        <View style={{ flex: 1, gap: 2 }}>
          <Txt weight="800">{w('w8.bk.title')}</Txt>
          <Txt size="sm" muted>{show === 'noneFound' ? w('w8.bk.none') : w('w8.bk.body')}</Txt>
        </View>
      </Row>
      <Row gap={16} style={{ justifyContent: 'flex-end' }}>
        <Pressable onPress={snooze} hitSlop={8} accessibilityRole="button"><Txt weight="700" muted>{w('w8.bk.later')}</Txt></Pressable>
        <Pressable onPress={() => router.push('/settings/backup')} hitSlop={8} accessibilityRole="button"><Txt weight="800" color={t.colors.primary}>{w('w8.bk.cta')}</Txt></Pressable>
      </Row>
    </View>
  )
}
