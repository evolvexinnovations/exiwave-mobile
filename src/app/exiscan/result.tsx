import { useEffect, useRef, useState } from 'react'
import { View, ScrollView, Pressable, Image, AppState, ActivityIndicator, Linking, Platform, BackHandler } from 'react-native'
import { useRouter, type Href } from 'expo-router'
import * as Clipboard from 'expo-clipboard'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Header, Button, Card } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useExiScanT, type ExiScanKey } from '../../core/i18n/extra/exiscan'
import { QrLinkVerdict, openQrLink } from '../../features/security/qrGuard'
import { ExiCalls } from '../../../modules/exi-calls'
import { peekScanResult, clearScanResult, payPhaseAfterAppState, AWAY_FALLBACK_MS, defaultUpiChoice, launchErrorKey, type PayPhase } from '../../features/exiscan/scanSession'
import type { QrResult, LinkInfo } from '../../features/exiscan/qrParser'
import { formatInr, type UpiPayment } from '../../features/exiscan/upi'
import { upiLauncher, IOS_GENERIC_ID, type UpiApp } from '../../features/exiscan/upiLauncher'

type S = (k: ExiScanKey, v?: Record<string, string>) => string

/**
 * ExiScan result. Shows what the QR contains and offers the matching action — nothing happens without a tap.
 * The result is read from memory once and cleared when this screen closes; UPI details are also dropped the
 * moment the payment app has been opened.
 */
export default function ExiScanResult() {
  const s = useExiScanT()
  const router = useRouter()
  const [result, setResult] = useState<QrResult | null>(() => peekScanResult())
  const [returned, setReturned] = useState(false)
  const [away, setAway] = useState(false)
  const payPhase = useRef<PayPhase>('confirm')
  const leftApp = useRef(false)

  useEffect(() => () => clearScanResult(), [])

  // UPI hand-off lifecycle: back in front after the payment app → "Returned from payment application".
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      const r = payPhaseAfterAppState(payPhase.current, leftApp.current, next)
      payPhase.current = r.phase
      leftApp.current = r.leftApp
      if (r.phase === 'returned') setReturned(true)
    })
    return () => sub.remove()
  }, [])
  useEffect(() => {
    if (!away) return
    const id = setTimeout(() => { if (payPhase.current === 'away' && !leftApp.current) { payPhase.current = 'returned'; setReturned(true) } }, AWAY_FALLBACK_MS)
    return () => clearTimeout(id)
  }, [away])
  // Marked 'away' BEFORE the app opens so the background event that follows is caught.
  const beginLaunch = () => { payPhase.current = 'away'; leftApp.current = false }
  const launchDone = (launched: boolean) => {
    if (!launched) { payPhase.current = 'confirm'; return }
    // The payment app has the details now; ExiWave drops them from memory.
    clearScanResult()
    setResult(null)
    setAway(true)
  }

  const scanAnother = () => { clearScanResult(); setResult(null); if (router.canGoBack()) router.back(); else router.replace('/exiscan' as Href) }
  const goHome = () => { clearScanResult(); setResult(null); router.dismissAll?.(); router.replace('/(tabs)' as Href) }

  // After the payment app: back goes home, not to a payment screen that no longer has its details.
  useEffect(() => {
    if (!returned) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { goHome(); return true })
    return () => sub.remove()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returned])

  if (returned) {
    return (
      <Screen padded>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
          <Ionicons name="return-down-back-outline" size={52} color="#8B6CFF" />
          <Txt size="xl" weight="800" style={{ textAlign: 'center' }} accessibilityRole="header">{s('upi.returned')}</Txt>
          <Txt muted style={{ textAlign: 'center' }}>{s('upi.returnedBody')}</Txt>
        </View>
        <Footer s={s} onScan={scanAnother} onHome={goHome} />
      </Screen>
    )
  }

  if (away) {
    return <Screen padded><View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color="#8B6CFF" size="large" /></View></Screen>
  }

  const title = result?.kind === 'upi' || result?.kind === 'upiInvalid' ? s('upi.title') : s('res.title')
  return (
    <Screen padded>
      <Header title={title} onBack={scanAnother} />
      {result?.kind === 'upi'
        ? <UpiConfirm s={s} payment={result.payment} onCancel={scanAnother} beginLaunch={beginLaunch} launchDone={launchDone} />
        : (
          <>
            <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
              <ResultBody s={s} r={result} router={router} />
            </ScrollView>
            <Footer s={s} onScan={scanAnother} onHome={goHome} />
          </>
        )}
    </Screen>
  )
}

function Footer({ s, onScan, onHome }: { s: S; onScan: () => void; onHome: () => void }) {
  return (
    <View style={{ gap: 10, paddingVertical: 12 }}>
      <Button title={s('res.scanAnother')} variant="gradient" icon="scan-outline" onPress={onScan} />
      <Button title={s('res.home')} variant="secondary" onPress={onHome} />
    </View>
  )
}

function Line({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <View style={{ gap: 2 }}>
      <Txt size="sm" muted>{label}</Txt>
      <Txt weight="600" selectable style={mono ? { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' } : undefined}>{value}</Txt>
    </View>
  )
}

function Heading({ icon, text, color }: { icon: keyof typeof Ionicons.glyphMap; text: string; color?: string }) {
  const t = useTheme()
  return (
    <Row gap={10}>
      <Ionicons name={icon} size={22} color={color ?? t.colors.primary} />
      <Txt size="lg" weight="800" style={{ flex: 1 }}>{text}</Txt>
    </Row>
  )
}

function Notice({ text, tone }: { text: string; tone: 'warn' | 'info' | 'danger' }) {
  const t = useTheme()
  const color = tone === 'danger' ? t.colors.danger : tone === 'warn' ? '#F59E0B' : t.colors.textMuted
  return (
    <Row gap={8} style={{ alignItems: 'flex-start' }}>
      <Ionicons name={tone === 'info' ? 'information-circle-outline' : 'warning-outline'} size={18} color={color} style={{ marginTop: 2 }} />
      <Txt size="sm" color={tone === 'info' ? undefined : color} muted={tone === 'info'} style={{ flex: 1 }}>{text}</Txt>
    </Row>
  )
}

function useCopy(s: S) {
  const [copied, setCopied] = useState<string | null>(null)
  const copy = (key: string, text: string) => {
    void Clipboard.setStringAsync(text).then(() => { setCopied(key); setTimeout(() => setCopied(null), 1500) }).catch(() => undefined)
  }
  const label = (key: string, base: string) => (copied === key ? s('res.copied') : base)
  return { copy, label }
}

async function openExternal(url: string, s: S, setErr: (e: string | null) => void) {
  setErr(null)
  try { await Linking.openURL(url) } catch { setErr(s('res.openFailed')) }
}

function LinkWarnings({ s, link }: { s: S; link: LinkInfo }) {
  return (
    <>
      {link.warnings.map((w) => <Notice key={w} tone="warn" text={s(`res.warn.${w}` as ExiScanKey, { host: link.host })} />)}
    </>
  )
}

function ResultBody({ s, r, router }: { s: S; r: QrResult | null; router: ReturnType<typeof useRouter> }) {
  const t = useTheme()
  const { copy, label } = useCopy(s)
  const [err, setErr] = useState<string | null>(null)
  const [showPw, setShowPw] = useState(false)
  const [wifiMsg, setWifiMsg] = useState<string | null>(null)
  const errLine = err ? <Notice tone="danger" text={err} /> : null

  if (!r || r.kind === 'invalid') {
    return <Card style={{ gap: 10 }}><Heading icon="alert-circle-outline" color={t.colors.danger} text={s('res.invalid')} /><Txt muted>{s('res.invalidBody')}</Txt></Card>
  }
  switch (r.kind) {
    case 'upiInvalid':
      return <Card style={{ gap: 10 }}><Heading icon="close-circle-outline" color={t.colors.danger} text={s('upi.err.title')} /><Txt>{s(`upi.err.${r.error}` as ExiScanKey)}</Txt></Card>
    case 'url':
      return (
        <Card style={{ gap: 12 }}>
          <Heading icon="globe-outline" text={s('res.openQ')} />
          <Txt size="xl" weight="800" selectable accessibilityRole="header">{r.link.host}</Txt>
          <Txt size="sm" muted selectable numberOfLines={4}>{r.link.url}</Txt>
          <LinkWarnings s={s} link={r.link} />
          {/* 4 Dec: Link Guardian on the phone only (look-alikes, short links, app downloads…) — ExiScan sends nothing. */}
          <QrLinkVerdict url={r.link.url} />
          <Txt size="sm" muted>{s('res.openBody', { host: r.link.host })}</Txt>
          <Row gap={10}>
            <Button style={{ flex: 1 }} title={s('res.open')} icon="open-outline" variant="primary" onPress={() => void openQrLink(r.link.url)} />
            <Button style={{ flex: 1 }} title={label('url', s('res.copy'))} icon="copy-outline" variant="secondary" onPress={() => copy('url', r.link.url)} />
          </Row>
          {errLine}
        </Card>
      )
    case 'whatsapp':
      return (
        <Card style={{ gap: 12 }}>
          <Heading icon="logo-whatsapp" color="#25D366" text={r.groupInvite ? s('res.whatsappGroup') : s('res.whatsapp')} />
          {r.phone && <Txt size="lg" weight="700">{s('res.whatsappChat', { phone: r.phone })}</Txt>}
          <Txt size="sm" muted selectable numberOfLines={3}>{r.link.url}</Txt>
          <Button title={s('res.openWhatsapp')} icon="open-outline" onPress={() => void openExternal(r.link.url, s, setErr)} />
          {errLine}
        </Card>
      )
    case 'contact': {
      const c = r.contact
      return (
        <Card style={{ gap: 12 }}>
          <Heading icon="person-circle-outline" text={s('res.contact')} />
          {!!c.name && <Txt size="xl" weight="800" selectable>{c.name}</Txt>}
          {c.phones.map((p) => <Line key={p} label={s('res.phone')} value={p} />)}
          {c.emails.map((e) => <Line key={e} label={s('res.email')} value={e} />)}
          {c.org && <Line label="" value={c.org} />}
          {c.phones.length > 0 && (
            <Button title={s('res.saveContact')} icon="person-add-outline" onPress={() => router.push({ pathname: '/contact/save', params: { name: c.name, phones: JSON.stringify(c.phones), emails: JSON.stringify(c.emails), ...(c.org ? { org: c.org } : {}) } } as never)} />
          )}
        </Card>
      )
    }
    case 'wifi': {
      const w = r.wifi
      const connect = async () => {
        setWifiMsg(null)
        if (Platform.OS === 'android') {
          const res = ExiCalls.addWifi(w.ssid, w.password ?? '', w.security, w.hidden)
          if (res === 'opened') { setWifiMsg(s('res.wifiSheet')); return }
          if (res === 'invalid') { setWifiMsg(s('res.wifiInvalid')); return }
        }
        // Older Android / WEP / iOS: apps can't add the network — copy the password and open Wi-Fi settings.
        if (w.password) await Clipboard.setStringAsync(w.password).catch(() => undefined)
        setWifiMsg(s('res.wifiOld'))
        if (Platform.OS === 'android') { try { await Linking.sendIntent('android.settings.WIFI_SETTINGS') } catch { /* settings unavailable */ } }
      }
      return (
        <Card style={{ gap: 12 }}>
          <Heading icon="wifi-outline" text={s('res.wifi')} />
          <Line label={s('res.network')} value={w.ssid} />
          <Line label={s('res.security')} value={w.security === 'open' ? s('res.openNet') : w.security === 'SAE' ? 'WPA3' : w.security} />
          {w.hidden && <Txt size="sm" muted>{s('res.hiddenNet')}</Txt>}
          {w.password !== null && (
            <Row gap={8}>
              <View style={{ flex: 1 }}><Line label={s('res.password')} value={showPw ? w.password : '•'.repeat(Math.min(12, w.password.length || 8))} mono /></View>
              <Pressable onPress={() => setShowPw((v) => !v)} hitSlop={10} accessibilityRole="button" accessibilityLabel={s('res.password')}>
                <Ionicons name={showPw ? 'eye-off-outline' : 'eye-outline'} size={22} color={t.colors.textMuted} />
              </Pressable>
            </Row>
          )}
          <Row gap={10}>
            <Button style={{ flex: 1 }} title={s('res.connect')} icon="wifi" onPress={() => void connect()} />
            {w.password && <Button style={{ flex: 1 }} title={label('pw', s('res.copyPassword'))} variant="secondary" icon="copy-outline" onPress={() => copy('pw', w.password!)} />}
          </Row>
          {wifiMsg && <Notice tone="info" text={wifiMsg} />}
        </Card>
      )
    }
    case 'email':
      return (
        <Card style={{ gap: 12 }}>
          <Heading icon="mail-outline" text={s('res.email')} />
          <Line label={s('res.email')} value={r.to} />
          {r.subject && <Line label={s('res.subject')} value={r.subject} />}
          {r.body && <Line label={s('res.message')} value={r.body.slice(0, 500)} />}
          <Button title={s('res.sendEmail')} icon="create-outline" onPress={() => void openExternal(r.url, s, setErr)} />
          {errLine}
        </Card>
      )
    case 'tel':
      return (
        <Card style={{ gap: 12 }}>
          <Heading icon="call-outline" text={s('res.phone')} />
          <Txt size="xl" weight="800" selectable>{r.number}</Txt>
          <Row gap={10}>
            {/* The dialer opens with the number filled in; the person places the call there. */}
            <Button style={{ flex: 1 }} title={s('res.call')} icon="keypad-outline" onPress={() => void openExternal('tel:' + r.number, s, setErr)} />
            <Button style={{ flex: 1 }} title={label('tel', s('res.copy'))} variant="secondary" icon="copy-outline" onPress={() => copy('tel', r.number)} />
          </Row>
          {errLine}
        </Card>
      )
    case 'sms':
      return (
        <Card style={{ gap: 12 }}>
          <Heading icon="chatbox-outline" text={s('res.sms')} />
          <Line label={s('res.phone')} value={r.number} />
          {r.body && <Line label={s('res.message')} value={r.body.slice(0, 500)} />}
          <Button title={s('res.sendSms')} icon="chatbox-ellipses-outline" onPress={() => void openExternal(`sms:${r.number}${r.body ? (Platform.OS === 'ios' ? '&' : '?') + 'body=' + encodeURIComponent(r.body) : ''}`, s, setErr)} />
          {errLine}
        </Card>
      )
    case 'exiwaveLink':
      return (
        <Card style={{ gap: 12 }}>
          <Heading icon="phone-portrait-outline" text={s('res.exiwave')} />
          <Txt muted>{s('res.exiwaveBody')}</Txt>
          <Button title={s('res.exiwaveGo')} icon="link-outline" onPress={() => router.replace('/link-scan' as Href)} />
        </Card>
      )
    case 'text':
      return (
        <Card style={{ gap: 12 }}>
          <Heading icon="document-text-outline" text={s('res.text')} />
          <Txt selectable>{r.text}</Txt>
          {r.truncated && <Txt size="sm" muted>{s('res.truncated')}</Txt>}
          <Button title={label('text', s('res.copy'))} variant="secondary" icon="copy-outline" onPress={() => copy('text', r.text)} />
        </Card>
      )
    case 'blocked':
      return <Card style={{ gap: 10 }}><Heading icon="shield-outline" color={t.colors.danger} text={s('res.blocked')} /><Txt>{s(`res.blocked.${r.reason}` as ExiScanKey)}</Txt></Card>
    case 'unsupported':
      return (
        <Card style={{ gap: 10 }}>
          <Heading icon="help-circle-outline" color="#F59E0B" text={s('res.unsupported')} />
          <Txt>{s('res.unsupportedBody', { scheme: r.scheme })}</Txt>
          <Txt size="sm" muted selectable numberOfLines={4}>{r.text}</Txt>
          <Button title={label('un', s('res.copy'))} variant="secondary" icon="copy-outline" onPress={() => copy('un', r.text)} />
        </Card>
      )
    default:
      return null
  }
}

/**
 * UPI confirmation. Shows what the QR asks for; the person picks a UPI app and continues. The ORIGINAL scanned
 * link goes to that app unchanged; ExiWave never asks for a PIN, OTP or bank details and never learns the outcome.
 */
function UpiConfirm({ s, payment, onCancel, beginLaunch, launchDone }: { s: S; payment: UpiPayment; onCancel: () => void; beginLaunch: () => void; launchDone: (launched: boolean) => void }) {
  const t = useTheme()
  const [apps, setApps] = useState<UpiApp[] | null>(null)
  const [selected, setSelected] = useState<string | null | undefined>(undefined) // undefined = none yet; null = system chooser
  const [launching, setLaunching] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    void upiLauncher.listApps(payment.original).then((list) => {
      if (!live) return
      setApps(list)
      setSelected(defaultUpiChoice(list, upiLauncher.hasSystemChooser))
    })
    return () => { live = false }
  }, [payment.original])

  const appName = (id: string | null | undefined) => {
    if (id === null) return s('upi.chooser')
    const a = apps?.find((x) => x.id === id)
    return a ? (a.id === IOS_GENERIC_ID && !a.label ? s('upi.iosDefault') : a.label) : ''
  }

  async function go() {
    if (selected === undefined || launching) return
    setErr(null)
    setLaunching(true)
    beginLaunch()
    const r = await upiLauncher.launch(payment.original, selected, s('upi.chooseApp'))
    launchDone(r === 'launched')
    if (r === 'launched') return
    setLaunching(false)
    const key = launchErrorKey(r)
    if (key) setErr(s(key, { app: appName(selected) }))
    // That app is gone or refuses the link: take it off the list so another can be picked.
    if (r === 'unavailable') { setApps((a) => a?.filter((x) => x.id !== selected) ?? a); setSelected(undefined) }
  }

  const choices: { id: string | null; label: string; icon: string | null }[] = [
    ...(apps && apps.length > 1 && upiLauncher.hasSystemChooser ? [{ id: null, label: s('upi.chooser'), icon: null }] : []),
    ...(apps ?? []).map((a) => ({ id: a.id, label: a.id === IOS_GENERIC_ID && !a.label ? s('upi.iosDefault') : a.label, icon: a.icon }))
  ]
  const p = payment

  return (
    <>
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 16 }}>
        <Card style={{ gap: 12 }}>
          <Row gap={10}>
            <Ionicons name={p.isMerchant ? 'storefront-outline' : 'person-outline'} size={20} color={t.colors.primary} />
            <Txt size="sm" muted weight="600">{p.isMerchant ? s('upi.merchant') : s('upi.personal')}</Txt>
          </Row>
          <View style={{ gap: 2 }}>
            <Txt size="sm" muted>{s('upi.payee')}</Txt>
            <Txt size="xl" weight="800" selectable>{p.payeeName ?? p.payeeAddress}</Txt>
          </View>
          <Line label={s('upi.upiId')} value={p.payeeAddress} mono />
          <View style={{ gap: 2 }}>
            <Txt size="sm" muted>{s('upi.amount')}</Txt>
            {p.amount
              ? <Txt size="xxl" weight="800">{formatInr(p.amount)}</Txt>
              : <Txt weight="600" color="#F59E0B">{s('upi.amountMissing')}</Txt>}
          </View>
          <Line label={s('upi.currency')} value={p.currencyGiven ? p.currency : s('upi.currencyDefault')} />
          {p.note && <Line label={s('upi.note')} value={p.note} />}
          {p.transactionRef && <Line label={s('upi.ref')} value={p.transactionRef} mono />}
          {p.largeAmount && <Notice tone="warn" text={s('upi.large')} />}
          {!p.isMerchant && <Notice tone="info" text={s('upi.personalWarn')} />}
        </Card>

        <Card style={{ gap: 6 }}>
          <Txt weight="700">{s('upi.chooseApp')}</Txt>
          {apps === null && <ActivityIndicator color={t.colors.primary} style={{ marginVertical: 8 }} />}
          {apps !== null && choices.length === 0 && <Notice tone="danger" text={s('upi.noApps')} />}
          {choices.map((c) => {
            const on = selected === c.id
            return (
              <Pressable key={c.id ?? '__chooser'} onPress={() => setSelected(c.id)} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={c.label}
                style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 8, borderRadius: 12 }, on && { backgroundColor: t.colors.surfaceAlt }, pressed && { opacity: 0.7 }]}>
                {c.icon ? <Image source={{ uri: c.icon }} style={{ width: 32, height: 32, borderRadius: 8 }} /> : <Ionicons name={c.id === null ? 'apps-outline' : 'wallet-outline'} size={28} color={t.colors.textMuted} />}
                <Txt weight="600" style={{ flex: 1 }}>{c.label}</Txt>
                <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={22} color={on ? t.colors.primary : t.colors.textFaint} />
              </Pressable>
            )
          })}
        </Card>
        {selected !== undefined && <Line label={s('upi.selected')} value={appName(selected)} />}
        <Notice tone="info" text={s('upi.privacy')} />
        {err && <Notice tone="danger" text={err} />}
      </ScrollView>
      <View style={{ gap: 10, paddingVertical: 12 }}>
        <Button title={s('upi.continue')} variant="gradient" icon="arrow-forward" loading={launching} disabled={selected === undefined || !choices.length} onPress={() => void go()} />
        <Button title={s('upi.cancel')} variant="secondary" onPress={onCancel} />
      </View>
    </>
  )
}
