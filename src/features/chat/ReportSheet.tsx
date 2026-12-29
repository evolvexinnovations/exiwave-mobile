import { useState } from 'react'
import { Alert, Image, Modal, Pressable, Switch, View, ActivityIndicator } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useQueryClient } from '@tanstack/react-query'
import { Txt, Row } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useParT } from '../../core/i18n/extra/parity'
import { useT } from '../../core/i18n'
import { errorMessage } from '../../shared/errors'
import { reportsApi, type ReportCategory } from '../../modules/reports'
import { channelsApi } from '../../modules/round5'
import { sipApi } from '../security/sipClient'
import { evidenceText } from '../security/reportEvidence'
import { useS4T } from '../../core/i18n/extra/sip1204'
import { useT28 } from '../../core/i18n/extra/tester1228'

const CATEGORIES: ReportCategory[] = ['SPAM', 'HARASSMENT', 'ILLEGAL', 'OTHER']

/**
 * WhatsApp-style "Report": pick a reason, optionally block the person (or leave the group), send.
 * The reported person is never told. Messages stay end-to-end encrypted: none are attached unless the reporter
 * switches on "Include the last messages" (EXI-SIP, 4 Dec).
 */
export function ReportSheet({ target, onClose, onDone, evidence }: {
  target: { kind: 'user'; userId: string; name: string } | { kind: 'group'; groupId: string; name: string } | { kind: 'channel'; channelId: string; name: string }
    | { kind: 'message'; groupId: string; senderId: string; messageId: string; name: string } | null
  onClose: () => void
  onDone?: (r: { blocked: boolean; exited: boolean }) => void
  /** 4 Dec (EXI-SIP): the reported person's last messages; attached only if the reporter switches it on. */
  evidence?: string[]
}) {
  const t = useTheme()
  const par = useParT()
  const tr = useT()
  const qc = useQueryClient()
  const [category, setCategory] = useState<ReportCategory>('SPAM')
  const [extra, setExtra] = useState(true)
  const [busy, setBusy] = useState(false)
  const [include, setInclude] = useState(false)   // consent is opt-in, never pre-ticked
  const s4 = useS4T()
  const t28 = useT28()
  if (!target) return null
  // 28 Dec (tester row 15 + owner's picture): reporting a group — or one message in it — never takes you out of the
  // group (it used to: "Also exit group" was on by default). Its own dialog; Leave group stays a separate action.
  if (target.kind === 'group' || target.kind === 'message') {
    const isMsg = target.kind === 'message'
    const sendGroup = async () => {
      if (busy) return
      setBusy(true)
      try {
        if (target.kind === 'message') await reportsApi.report({ groupId: target.groupId, reportedUserId: target.senderId, category, note: `Reported message ${target.messageId}` })
        else await reportsApi.report({ groupId: target.groupId, category })
        onClose()
        onDone?.({ blocked: false, exited: false })
        Alert.alert(t28('t28.rep.done'))
      } catch (e) {
        Alert.alert(tr('chat.failed'), errorMessage(e, tr('common.tryAgainLater')))
      } finally { setBusy(false) }
    }
    return (
      <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
        <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'center', padding: 20 }}>
          <Pressable onPress={() => {}} style={{ borderRadius: 24, backgroundColor: t.dark ? '#170F33' : t.colors.card, borderWidth: 1, borderColor: 'rgba(139,92,246,0.45)', padding: 20, alignItems: 'center' }}>
            <View style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
              <Image source={require('../../../assets/icon.png')} style={{ width: 28, height: 28, borderRadius: 7 }} accessibilityIgnoresInvertColors />
              <Txt weight="800" size="lg" style={{ marginLeft: 8 }}>ExiWave</Txt>
              <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={t28('t28.rep.cancel')} style={{ position: 'absolute', right: 0 }}>
                <Ionicons name="close" size={24} color={t.colors.textMuted} />
              </Pressable>
            </View>
            <Ionicons name={isMsg ? 'chatbubble-ellipses-outline' : 'shield-outline'} size={52} color="#A855F7" style={{ marginTop: 14 }} />
            <Txt weight="800" style={{ fontSize: 22, marginTop: 8, textAlign: 'center' }}>{t28(isMsg ? 't28.rep.msg.title' : 't28.rep.group.title')}</Txt>
            <Txt size="sm" color={t.colors.textMuted} style={{ marginTop: 6, textAlign: 'center' }}>{t28(isMsg ? 't28.rep.msg.body' : 't28.rep.group.body')}</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 14 }}>
              {CATEGORIES.map((c) => (
                <Pressable key={c} onPress={() => setCategory(c)} accessibilityRole="radio" accessibilityState={{ checked: category === c }}
                  style={{ paddingHorizontal: 12, height: 32, borderRadius: 16, justifyContent: 'center', borderWidth: 1, borderColor: category === c ? '#8B5CF6' : t.colors.border, backgroundColor: category === c ? 'rgba(139,92,246,0.22)' : 'transparent' }}>
                  <Txt size="xs" weight="700" color={category === c ? t.colors.text : t.colors.textMuted}>{par(`par.cat.${c}` as const)}</Txt>
                </Pressable>
              ))}
            </View>
            <View style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(139,92,246,0.35)', backgroundColor: 'rgba(139,92,246,0.10)' }}>
              <Ionicons name="information-circle-outline" size={24} color="#A855F7" />
              <Txt size="sm" style={{ flex: 1 }}>{t28(isMsg ? 't28.rep.msg.info' : 't28.rep.group.info')}</Txt>
            </View>
            <View style={{ alignSelf: 'stretch', flexDirection: 'row', gap: 12, marginTop: 16 }}>
              <Pressable onPress={onClose} accessibilityRole="button" style={{ flex: 1, height: 48, borderRadius: 14, borderWidth: 1.5, borderColor: 'rgba(139,92,246,0.55)', alignItems: 'center', justifyContent: 'center' }}>
                <Txt weight="700">{t28('t28.rep.cancel')}</Txt>
              </Pressable>
              <Pressable onPress={sendGroup} disabled={busy} accessibilityRole="button" style={{ flex: 1, height: 48, borderRadius: 14, backgroundColor: '#8B5CF6', alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : 1 }}>
                <View collapsable={false} style={{ alignItems: 'center', justifyContent: 'center' }}>
                  <ActivityIndicator color="#fff" style={{ position: 'absolute', opacity: busy ? 1 : 0 }} />
                  <Txt weight="800" color="#fff" style={{ opacity: busy ? 0 : 1 }}>{t28('t28.rep.report')}</Txt>
                </View>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    )
  }
  const isUser = target.kind === 'user'
  const extraLabel = isUser ? par('par.alsoBlock', { name: target.name }) : par('par.ch.alsoUnfollow')

  async function send() {
    if (!target || busy) return
    setBusy(true)
    try {
      if (target.kind === 'user') {
        const r = await reportsApi.report({ reportedUserId: target.userId, category, alsoBlock: extra })
        if (include && evidence?.length && r?.id) await sipApi.evidence(r.id, { text: evidenceText(evidence), consent: true }).catch(() => {})
        if (extra) void qc.invalidateQueries({ queryKey: ['blocks'] })
      } else if (target.kind === 'channel') {
        await reportsApi.report({ channelId: target.channelId, category })
        if (extra) { await channelsApi.unfollow(target.channelId).catch(() => {}); void qc.invalidateQueries({ queryKey: ['channels'] }) }
      }
      onClose()
      onDone?.({ blocked: isUser && extra, exited: false })
      Alert.alert(par('par.reported'))
    } catch (e) {
      Alert.alert(tr('chat.failed'), errorMessage(e, tr('common.tryAgainLater')))
    } finally { setBusy(false) }
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: t.colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 32, borderWidth: 1, borderColor: t.colors.glassBorder }}>
          <Txt weight="800" size="lg">{isUser ? par('par.reportTitle', { name: target.name }) : par('par.ch.reportTitle')}</Txt>
          <Txt size="sm" color={t.colors.textMuted} style={{ marginTop: 6, marginBottom: 12 }}>{par('par.reportHint', { name: target.name })}</Txt>
          {CATEGORIES.map((c) => (
            <Pressable key={c} onPress={() => setCategory(c)} accessibilityRole="radio" accessibilityState={{ checked: category === c }}
              style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 }, pressed && { opacity: 0.7 }]}>
              <Ionicons name={category === c ? 'radio-button-on' : 'radio-button-off'} size={22} color={category === c ? t.colors.primary : t.colors.textFaint} />
              <Txt>{par(`par.cat.${c}` as const)}</Txt>
            </Pressable>
          ))}
          <Row style={{ justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, marginTop: 4 }}>
            <Txt style={{ flex: 1 }}>{extraLabel}</Txt>
            <Switch value={extra} onValueChange={setExtra} accessibilityLabel={extraLabel} />
          </Row>
          {isUser && !!evidence?.length && (
            <View style={{ paddingVertical: 8 }}>
              <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <Txt style={{ flex: 1 }}>{s4('s4.report.include', { n: evidence.length, name: target.name })}</Txt>
                <Switch value={include} onValueChange={setInclude} accessibilityLabel={s4('s4.report.include', { n: evidence.length, name: target.name })} />
              </Row>
              <Txt size="xs" color={t.colors.textMuted} style={{ marginTop: 4 }}>{s4('s4.report.includeHint')}</Txt>
            </View>
          )}
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 12, marginTop: 12 }}>
            <Pressable onPress={onClose} accessibilityRole="button" style={{ paddingHorizontal: 18, paddingVertical: 12 }}><Txt weight="700" color={t.colors.textMuted}>{tr('common.cancel')}</Txt></Pressable>
            <Pressable onPress={send} disabled={busy} accessibilityRole="button" style={{ paddingHorizontal: 18, paddingVertical: 12, borderRadius: 12, backgroundColor: t.colors.danger, opacity: busy ? 0.6 : 1 }}>
              {busy ? <ActivityIndicator color="#fff" /> : <Txt weight="800" color="#fff">{par('par.report')}</Txt>}
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  )
}
