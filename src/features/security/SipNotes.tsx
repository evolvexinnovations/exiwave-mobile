import { useEffect, useState } from 'react'
import { Alert, Pressable, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useS4T, s4Now, type S4Key } from '../../core/i18n/extra/sip1204'
import { reasonText } from '../../core/i18n/extra/guard1204'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { checkLinks, lookupForward, senderRisk, clientPolicy, cachedPolicy, type LinkWarning, type ForwardCheck, type SenderRisk } from './sipClient'
import { isExecutableFile, riskAtLeast, scamSignals, sensitiveWarning, extractLinks } from './sipModel'
import { assessLink } from './linkGuardian'
import { guardAndOpen } from './LinkGuard'

/** One warning line under a received message. */
function Note({ icon, text, danger }: { icon: keyof typeof Ionicons.glyphMap; text: string; danger?: boolean }) {
  const t = useTheme()
  const c = danger ? t.colors.danger : '#B7791F'
  return (
    <View accessibilityRole="alert" style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-start', marginTop: 4, paddingHorizontal: 8, paddingVertical: 6,
      borderRadius: 10, backgroundColor: danger ? 'rgba(229,72,77,0.10)' : 'rgba(245,158,11,0.12)', borderWidth: 1, borderColor: danger ? 'rgba(229,72,77,0.35)' : 'rgba(245,158,11,0.35)' }}>
      <Ionicons name={icon} size={14} color={c} style={{ marginTop: 1 }} />
      <Txt size="xs" style={{ flex: 1 }} color={t.colors.text}>{text}</Txt>
    </View>
  )
}

/**
 * Under a RECEIVED message: links on ExiWave's list, how a forwarded message has circulated, and (from people
 * who aren't contacts) common scam wording. All checks run on this phone; only hashes are ever sent.
 */
export function SipNotes({ text, forwarded, fromContact }: { text?: string | null; forwarded?: boolean; fromContact: boolean }) {
  const s4 = useS4T()
  const lang = useAppPrefs((s) => s.language)
  const [links, setLinks] = useState<LinkWarning[]>([])
  const [fwd, setFwd] = useState<ForwardCheck | null>(null)
  const [scam, setScam] = useState(false)
  useEffect(() => {
    let alive = true
    if (!text) return
    // 4 Dec (pm): ExiWave's list AND this phone's own checks (look-alike banks, hidden "@", app downloads…).
    // Shown under the message only when HIGH or worse; anything milder is explained when the link is tapped.
    void checkLinks(text).catch(() => [] as LinkWarning[]).then((listed) => {
      if (!alive || !cachedPolicy().urlCheck) return
      const out: LinkWarning[] = []
      for (const link of extractLinks(text)) {
        const a = assessLink(link, listed.filter((v) => v.link === link))
        if (!a || !riskAtLeast(a.risk, 'HIGH')) continue
        const verdict = a.risk === 'CRITICAL' ? 'MALICIOUS' : 'SUSPICIOUS'
        if (verdict === 'MALICIOUS' || cachedPolicy().urlWarnSuspicious) out.push({ link, host: a.domain, verdict, category: a.signals[0] ?? '' })
      }
      setLinks(out)
    })
    if (forwarded) void lookupForward(text).then((f) => { if (alive) setFwd(f) })
    if (!fromContact) void clientPolicy().then((p) => { if (alive) setScam(p.scamPhraseWarning && scamSignals(text).length > 0) })
    return () => { alive = false }
  }, [text, forwarded, fromContact])
  const fwdKey: S4Key | null = fwd && riskAtLeast(fwd.risk, 'HIGH') ? 's4.fwd.high' : fwd && riskAtLeast(fwd.risk, 'MEDIUM') ? 's4.fwd.medium' : null
  if (!links.length && !fwdKey && !scam) return null
  return (
    <View style={{ maxWidth: 320 }}>
      {links.map((l) => <Note key={l.link} icon="warning" danger={l.verdict === 'MALICIOUS'} text={s4(`s4.link.${l.verdict}` as S4Key, { host: l.host })} />)}
      {fwdKey && <Note icon="information-circle" danger={fwdKey === 's4.fwd.high'} text={s4(fwdKey) + (fwd?.reasons.length ? `\n${fwd.reasons.map((r) => '• ' + reasonText(lang, r)).join('\n')}` : '')} />}
      {scam && <Note icon="shield-half" danger text={s4('s4.scam')} />}
    </View>
  )
}

/** Above a one-to-one chat with someone who isn't a contact: what we know that helps decide. Dismissible. */
export function SenderRiskBanner({ userId, isContact }: { userId: string | undefined; isContact: boolean }) {
  const t = useTheme()
  const s4 = useS4T()
  const [risk, setRisk] = useState<SenderRisk | null>(null)
  const [hidden, setHidden] = useState(false)
  useEffect(() => {
    let alive = true
    setRisk(null)
    if (!userId || isContact) return
    // 4 Dec (pm): the Super Admin's "Unknown sender warnings" switch.
    void clientPolicy().then((p) => (p.unknownSenderWarning ? senderRisk(userId) : null)).then((r) => { if (alive) setRisk(r) })
    return () => { alive = false }
  }, [userId, isContact])
  if (hidden || !risk || risk.inContacts || risk.verifiedBusiness || !riskAtLeast(risk.level, 'MEDIUM')) return null
  const high = riskAtLeast(risk.level, 'HIGH')
  const lines = risk.reasons.map((r) => `s4.sender.${r.code}`).filter((k) => k !== 's4.sender.NOT_IN_CONTACTS' && k in { 's4.sender.NEW_ACCOUNT': 1, 's4.sender.UNDER_REVIEW': 1, 's4.sender.REPORTED': 1 })
  return (
    <View accessibilityRole="alert" style={{ margin: 10, padding: 12, borderRadius: 14, backgroundColor: high ? 'rgba(229,72,77,0.10)' : 'rgba(245,158,11,0.12)',
      borderWidth: 1, borderColor: high ? 'rgba(229,72,77,0.35)' : 'rgba(245,158,11,0.35)', flexDirection: 'row', gap: 10 }}>
      <Ionicons name={high ? 'shield' : 'person-circle-outline'} size={22} color={high ? t.colors.danger : '#B7791F'} />
      <View style={{ flex: 1 }}>
        <Txt weight="700">{s4('s4.sender.title')}</Txt>
        {lines.map((k) => <Txt key={k} size="sm" color={t.colors.textMuted}>{s4(k as S4Key)}</Txt>)}
        <Txt size="sm" color={t.colors.textMuted} style={{ marginTop: 4 }}>{s4('s4.sender.advice')}</Txt>
      </View>
      <Pressable onPress={() => setHidden(true)} accessibilityRole="button" accessibilityLabel={s4('s4.sender.ok')} hitSlop={10}>
        <Txt weight="700" color={t.colors.primary}>{s4('s4.sender.ok')}</Txt>
      </Pressable>
    </View>
  )
}

/** Before sending: "It looks like a card number. Send anyway?". Resolves true to send. */
export function confirmSensitive(text: string | undefined | null): Promise<boolean> {
  const found = sensitiveWarning(text, cachedPolicy().sensitiveInfoWarning)
  if (!found) return Promise.resolve(true)
  return new Promise((resolve) => {
    Alert.alert(s4Now('s4.sens.title'), found.map((k) => s4Now(`s4.sens.${k}` as S4Key)).join(' ') + '\n\n' + s4Now('s4.sens.body'), [
      { text: s4Now('s4.sens.cancel'), style: 'cancel', onPress: () => resolve(false) },
      { text: s4Now('s4.sens.send'), style: 'destructive', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) })
  })
}

/**
 * Tapping a link in a chat (text links and link previews). 4 Dec (pm): goes through Link Guardian — a link
 * with nothing odd opens at once; otherwise the full "ExiWave security warning" shows first.
 */
export async function openLinkChecked(url: string): Promise<void> {
  await guardAndOpen(url)
}

/** Before sending a file: refused when the policy blocks app/program files. Resolves true to send. */
export function fileAllowed(fileName: string | undefined | null): boolean {
  if (cachedPolicy().blockExecutables && isExecutableFile(fileName)) { Alert.alert(s4Now('s4.file.blocked')); return false }
  return true
}
