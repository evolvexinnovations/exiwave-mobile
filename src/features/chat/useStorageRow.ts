import { useMemo } from 'react'
import { useMessageStore } from './messageStore'
import { usageFor, fmtBytes } from './storageUsage'
import { useT } from '../../core/i18n'

/** Label for the "Storage used" row on contact/group info: "Storage used · 12.4 MB · 230 messages". */
export function useStorageRow(key: string): string {
  const tr = useT()
  const msgs = useMessageStore((s) => s.byConversation[key])
  return useMemo(() => {
    const u = usageFor(key, msgs ?? [])
    return `${tr('storage.used')} · ${fmtBytes(u.bytes)} · ${u.messages} ${tr('storage.messages')}`
  }, [key, msgs, tr])
}
