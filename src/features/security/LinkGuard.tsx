import { Modal, Platform, Pressable, ScrollView, ToastAndroid, View, Alert } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Txt, Button } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useGuardT, guardNow, type GuardKey } from '../../core/i18n/extra/guard1204'
import { assessLink, guardAction } from './linkGuardian'
import { checkLinks, clientPolicy, cachedPolicy } from './sipClient'
import { useGuard, openPlain } from './linkGuardStore'

export { openPlain }

/**
 * ExiWave Link Guardian, the part people see (EXI-SIP, 4 Dec). Every link tapped in a chat (and every web
 * link in a scanned QR code) comes through `guardAndOpen`: a link with nothing odd about it opens at once;
 * anything else shows the "ExiWave security warning" first. The Super Admin's policy can turn link checks off,
 * and can make listed-malicious links unopenable.
 */

const SERVER_WAIT_MS = 2500

/** ExiWave's list for this one link, but never keep someone waiting long for it: offline = couldn't ask. */
async function listedVerdicts(url: string): Promise<{ verdicts: { verdict: string }[]; offline: boolean }> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), SERVER_WAIT_MS) })
  try {
    const r = await Promise.race([checkLinks(url).catch(() => null), late])
    return r ? { verdicts: r, offline: false } : { verdicts: [], offline: true }
  } finally { if (timer) clearTimeout(timer) }
}


/**
 * Judge a link (server list + this phone's checks) and open it, or show the warning. `qr`: the link came from a
 * scanned QR code, which has its own Super Admin switch ("QR code checks").
 */
export async function guardAndOpen(url: string, opts?: { qr?: boolean }): Promise<void> {
  const policy = await clientPolicy().catch(() => cachedPolicy())
  if (!(opts?.qr ? policy.qrCheck : policy.urlCheck)) { await openPlain(url); return }
  const { verdicts, offline } = await listedVerdicts(url)
  const a = assessLink(url, verdicts)
  const action = guardAction(a, policy.urlBlockMalicious)
  if (!a || action === 'open') { await openPlain(url); return }
  useGuard.getState().show({ a, blocked: action === 'block', offline, qr: !!opts?.qr })
}

function Fact({ label, value, color }: { label: string; value: string; color?: string }) {
  const t = useTheme()
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 6 }}>
      <Txt size="sm" muted>{label}</Txt>
      <Txt size="sm" weight="700" color={color ?? t.colors.text} style={{ flexShrink: 1, textAlign: 'right' }}>{value}</Txt>
    </View>
  )
}

/** Mounted once at the root (app/_layout). */
export function LinkGuardHost() {
  const t = useTheme()
  const g = useGuardT()
  const insets = useSafeAreaInsets()
  const pending = useGuard((s) => s.pending)
  const close = useGuard((s) => s.close)
  if (!pending) return null
  const { a, blocked, offline, qr } = pending
  const danger = a.risk === 'HIGH' || a.risk === 'CRITICAL'
  const tone = danger ? t.colors.danger : a.risk === 'MEDIUM' ? '#B7791F' : '#16A34A'
  const brand = a.imitates ?? ''
  const copy = () => {
    void Clipboard.setStringAsync(a.url).then(() => {
      if (Platform.OS === 'android') ToastAndroid.show(g('lg.copied'), ToastAndroid.SHORT)
      else Alert.alert(g('lg.copied'))
    })
  }
  return (
    <Modal visible transparent animationType="slide" onRequestClose={close}>
      <Pressable onPress={close} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'flex-end' }} accessibilityLabel={g('lg.dontOpen')}>
        <Pressable onPress={() => {}} style={{ backgroundColor: t.colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '88%', paddingBottom: 16 + insets.bottom }}>
          <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
            <View accessibilityRole="header" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Ionicons name={danger ? 'shield' : qr && a.risk === 'LOW' ? 'qr-code-outline' : 'shield-half'} size={28} color={tone} />
              <Txt weight="800" size="lg" style={{ flex: 1, letterSpacing: 0.3 }}>{g('lg.title')}</Txt>
            </View>
            <Txt weight="700" color={tone}>{blocked ? g('lg.blocked') : danger ? g('lg.unsafe') : qr && a.risk === 'LOW' ? g('lg.qr') : g('lg.check')}</Txt>
            <View style={{ borderRadius: 14, backgroundColor: t.colors.surfaceAlt, paddingHorizontal: 14, paddingVertical: 6 }}>
              <Fact label={g('lg.site')} value={a.domain} />
              <Fact label={g('lg.reputation')} value={g(`lg.rep.${a.reputation}` as GuardKey)} color={a.reputation === 'MALICIOUS' || a.reputation === 'SUSPICIOUS' ? t.colors.danger : undefined} />
              <Fact label={g('lg.threat')} value={g(`lg.risk.${a.risk}` as GuardKey)} color={tone} />
              <Fact label={g('lg.recommendation')} value={g(`lg.rec.${a.recommendation}` as GuardKey)} color={a.recommendation === 'DO_NOT_OPEN' ? t.colors.danger : undefined} />
            </View>
            <Txt size="xs" muted selectable numberOfLines={3}>{a.url}</Txt>
            {a.signals.length > 0 && (
              <View style={{ gap: 4 }}>
                <Txt size="sm" weight="700">{g('lg.why')}</Txt>
                {a.signals.map((s) => <Txt key={s} size="sm" color={t.colors.textMuted}>• {g(`lg.sig.${s}` as GuardKey, { brand })}</Txt>)}
              </View>
            )}
            {offline && <Txt size="xs" muted>{g('lg.offline')}</Txt>}
            {a.risk !== 'LOW' && <Txt size="sm" weight="600">{g('lg.advice')}</Txt>}
            <Button title={g('lg.dontOpen')} variant="gradient" icon="close-circle-outline" onPress={close} />
            {!blocked && (
              <Button title={a.risk === 'LOW' ? g('lg.open') : g('lg.openAnyway')} variant={danger ? 'danger' : 'secondary'}
                onPress={() => { close(); void openPlain(a.url) }} />
            )}
            <Button title={g('lg.copy')} variant="ghost" icon="copy-outline" onPress={copy} />
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

/** Test hook. */
export const linkGuardStore = useGuard
export { guardNow }
