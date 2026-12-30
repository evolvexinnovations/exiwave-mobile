import { useEffect, useState } from 'react'
import { Modal, Pressable, View, ActivityIndicator } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Txt, Button } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useGuardT, reasonText, type GuardKey } from '../../core/i18n/extra/guard1204'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { lookupForward, type ForwardCheck } from './sipClient'
import { riskAtLeast } from './sipModel'

/**
 * "Forwarding information" (EXI-SIP, 4 Dec pm): tap "Forwarded" on a message. What the person can know without
 * anyone's privacy being given away: forwarded once or many times (from the message itself), and how widely
 * ExiWave has seen it spread (counted by keyed fingerprint, never by its text). Who wrote or forwarded it is
 * never shown here — that record exists only for Super Admin investigations (trace module).
 */
export function ForwardInfoSheet({ text, many, onClose, onReport }: { text?: string | null; many: boolean; onClose: () => void; onReport?: () => void }) {
  const t = useTheme()
  const g = useGuardT()
  const insets = useSafeAreaInsets()
  const lang = useAppPrefs((s) => s.language)
  const [check, setCheck] = useState<ForwardCheck | null | 'loading'>(text ? 'loading' : null)
  useEffect(() => {
    let alive = true
    if (text) void lookupForward(text).then((c) => { if (alive) setCheck(c) })
    return () => { alive = false }
  }, [text])
  const c = check === 'loading' ? null : check
  const high = !!c && riskAtLeast(c.risk, 'HIGH')
  const medium = !!c && riskAtLeast(c.risk, 'MEDIUM')
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'flex-end' }} accessibilityLabel={g('fi.close')}>
        <Pressable onPress={() => {}} style={{ backgroundColor: t.colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 12, paddingBottom: 20 + insets.bottom }}>
          <View accessibilityRole="header" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Ionicons name="arrow-redo" size={22} color={t.colors.primary} />
            <Txt weight="800" size="lg" style={{ flex: 1 }}>{g('fi.title')}</Txt>
          </View>
          <View style={{ gap: 4 }}>
            <Txt weight="700">{many ? g('fi.many') : g('fi.once')}</Txt>
            <Txt size="sm" color={t.colors.textMuted}>{many ? g('fi.manyHint') : g('fi.onceHint')}</Txt>
          </View>
          {check === 'loading' && (
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <ActivityIndicator size="small" color={t.colors.primary} /><Txt size="sm" muted>{g('fi.checking')}</Txt>
            </View>
          )}
          {c && (
            <View accessibilityRole={high ? 'alert' : undefined} style={{ borderRadius: 14, padding: 12, gap: 4,
              backgroundColor: high ? 'rgba(229,72,77,0.08)' : medium ? 'rgba(245,158,11,0.10)' : t.colors.surfaceAlt }}>
              <Txt size="sm" weight="600">{c.circulation > 0 ? g('fi.circulation', { n: c.circulation }) : g('fi.circulationNone')}</Txt>
              {medium && <Txt size="sm" weight="700" color={high ? t.colors.danger : '#B7791F'}>{g('fi.risk', { level: g(`lg.risk.${c.risk}` as GuardKey) })}</Txt>}
              {c.reasons.map((r) => <Txt key={r.code} size="sm" color={t.colors.textMuted}>• {reasonText(lang, r)}</Txt>)}
            </View>
          )}
          <Txt size="xs" muted>{g('fi.privacy')}</Txt>
          {onReport && <Button title={g('fi.report')} variant="secondary" icon="flag-outline" onPress={() => { onClose(); onReport() }} />}
          <Button title={g('fi.close')} variant="ghost" onPress={onClose} />
        </Pressable>
      </Pressable>
    </Modal>
  )
}
