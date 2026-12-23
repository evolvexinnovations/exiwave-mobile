import { useMemo } from 'react'
import { View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useGuardT, type GuardKey } from '../../core/i18n/extra/guard1204'
import { assessLink } from './linkGuardian'
import { useGuard, openPlain } from './linkGuardStore'
import { cachedPolicy } from './sipPolicyCache'

/**
 * Link Guardian for QR codes (EXI-SIP, 4 Dec pm), for ExiScan. ExiScan promises that nothing about a scan
 * leaves the phone, so QR links get ONLY the phone's own checks (look-alike banks, hidden "@", short links,
 * app downloads, odd endings…) — no lookup in ExiWave's list. No network code in this file or what it imports
 * (test/exiscan.test.ts checks). The Super Admin's "QR code checks" switch is followed from the last-known policy.
 */
export function QrLinkVerdict({ url }: { url: string }) {
  const t = useTheme()
  const g = useGuardT()
  const a = useMemo(() => assessLink(url), [url])
  if (!a || !cachedPolicy().qrCheck) return null
  const danger = a.risk === 'HIGH' || a.risk === 'CRITICAL'
  const tone = danger ? t.colors.danger : a.risk === 'MEDIUM' ? '#B7791F' : '#16A34A'
  return (
    <View accessibilityRole={danger ? 'alert' : undefined} style={{ borderRadius: 14, padding: 12, gap: 4, borderWidth: 1,
      borderColor: danger ? 'rgba(229,72,77,0.35)' : a.risk === 'MEDIUM' ? 'rgba(245,158,11,0.35)' : t.colors.border,
      backgroundColor: danger ? 'rgba(229,72,77,0.08)' : a.risk === 'MEDIUM' ? 'rgba(245,158,11,0.10)' : t.colors.surfaceAlt }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Ionicons name={danger ? 'shield' : 'shield-checkmark-outline'} size={18} color={tone} />
        <Txt weight="700" color={tone}>{g('lg.threat')}: {g(`lg.risk.${a.risk}` as GuardKey)}</Txt>
      </View>
      {a.signals.filter((s) => s !== 'NOT_HTTPS' || a.signals.length === 1).map((s) => (
        <Txt key={s} size="sm" color={t.colors.textMuted}>• {g(`lg.sig.${s}` as GuardKey, { brand: a.imitates ?? '' })}</Txt>
      ))}
      <Txt size="sm" weight="600" color={a.recommendation === 'DO_NOT_OPEN' ? t.colors.danger : undefined}>{g(`lg.rec.${a.recommendation}` as GuardKey)}</Txt>
      <Txt size="xs" muted>{g('lg.qr')}</Txt>
    </View>
  )
}

/** "Open" on a scanned web link: anything odd shows the full warning first (same sheet as chat links). */
export async function openQrLink(url: string): Promise<void> {
  const a = cachedPolicy().qrCheck ? assessLink(url) : null
  if (!a || a.risk === 'LOW') { await openPlain(url); return }
  useGuard.getState().show({ a, blocked: false, offline: false, qr: true })
}
