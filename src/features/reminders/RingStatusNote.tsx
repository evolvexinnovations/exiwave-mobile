import { useEffect, useState } from 'react'
import { View, Pressable, AppState, Platform } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { useR23MT, type R23MKey } from '../../core/i18n/extra/r1123Misc'
import { currentRingIssue, fixRingIssue } from './ringPermissions'
import type { RingIssue } from './ringReadiness'

export const RING_ISSUE_TEXT: Record<RingIssue, R23MKey> = {
  old: 'r23m.ring.old', notifications: 'r23m.ring.notifications', exact: 'r23m.ring.exact', fullScreen: 'r23m.ring.fullScreen'
}

/** Keeps the current ring issue up to date (re-checked when the person comes back from Settings). */
export function useRingIssue(enabled = true): RingIssue | null | undefined {
  const [issue, setIssue] = useState<RingIssue | null | undefined>(undefined)
  useEffect(() => {
    if (!enabled || Platform.OS !== 'android') return
    let alive = true
    const check = () => { void currentRingIssue().then((i) => { if (alive) setIssue(i) }) }
    check()
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') check() })
    return () => { alive = false; sub.remove() }
  }, [enabled])
  return issue
}

/**
 * Under a reminder Exi just set (tester row 41): "Rings like a call at this time", or — when the phone
 * would only show a plain notification — what's missing, with one "Allow" button to the right switch.
 */
export function RingStatusNote() {
  const t = useTheme()
  const m = useR23MT()
  const issue = useRingIssue()
  if (Platform.OS !== 'android' || issue === undefined) return null
  if (issue === null) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 2 }}>
        <Ionicons name="call" size={13} color={FEATURE.calls} style={{ marginTop: 2 }} />
        <Txt size="xs" muted style={{ flexShrink: 1 }}>{m('r23m.ring.ok')}</Txt>
      </View>
    )
  }
  return (
    <View style={{ gap: 4, marginTop: 2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6 }}>
        <Ionicons name="warning" size={13} color={t.colors.danger} style={{ marginTop: 2 }} />
        <Txt size="xs" color={t.colors.danger} style={{ flexShrink: 1 }}>{m(RING_ISSUE_TEXT[issue])}</Txt>
      </View>
      {issue !== 'old' && (
        <Pressable onPress={() => { void fixRingIssue(issue) }} accessibilityRole="button" accessibilityLabel={m('r23m.ring.allow')} hitSlop={6}
          style={({ pressed }) => [{ alignSelf: 'flex-start', paddingHorizontal: 12, minHeight: 32, justifyContent: 'center', borderRadius: 8, backgroundColor: FEATURE.calls }, pressed && { opacity: 0.8 }]}>
          <Txt size="xs" weight="700" color="#fff">{m('r23m.ring.allow')}</Txt>
        </Pressable>
      )}
    </View>
  )
}
