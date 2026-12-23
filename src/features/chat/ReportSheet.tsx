import { useState } from 'react'
import { Alert, Modal, Pressable, Switch, View, ActivityIndicator } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useQueryClient } from '@tanstack/react-query'
import { Txt, Row } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useParT } from '../../core/i18n/extra/parity'
import { useT } from '../../core/i18n'
import { errorMessage } from '../../shared/errors'
import { reportsApi, type ReportCategory } from '../../modules/reports'
import { groupsApi } from '../../modules/groups'
import { channelsApi } from '../../modules/round5'
import { sipApi } from '../security/sipClient'
import { evidenceText } from '../security/reportEvidence'
import { useS4T } from '../../core/i18n/extra/sip1204'

const CATEGORIES: ReportCategory[] = ['SPAM', 'HARASSMENT', 'ILLEGAL', 'OTHER']

/**
 * WhatsApp-style "Report": pick a reason, optionally block the person (or leave the group), send.
 * The reported person is never told. Messages stay end-to-end encrypted: none are attached unless the reporter
 * switches on "Include the last messages" (EXI-SIP, 4 Dec).
 */
export function ReportSheet({ target, onClose, onDone, evidence }: {
  target: { kind: 'user'; userId: string; name: string } | { kind: 'group'; groupId: string; name: string } | { kind: 'channel'; channelId: string; name: string } | null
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
  if (!target) return null
  const isUser = target.kind === 'user'
  const extraLabel = isUser ? par('par.alsoBlock', { name: target.name }) : target.kind === 'channel' ? par('par.ch.alsoUnfollow') : par('par.alsoExit')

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
      } else {
        await reportsApi.report({ groupId: target.groupId, category })
        if (extra) { await groupsApi.leave(target.groupId); void qc.invalidateQueries({ queryKey: ['groups'] }) }
      }
      onClose()
      onDone?.({ blocked: isUser && extra, exited: !isUser && extra })
      Alert.alert(par('par.reported'))
    } catch (e) {
      Alert.alert(tr('chat.failed'), errorMessage(e, tr('common.tryAgainLater')))
    } finally { setBusy(false) }
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: t.colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 32, borderWidth: 1, borderColor: t.colors.glassBorder }}>
          <Txt weight="800" size="lg">{isUser ? par('par.reportTitle', { name: target.name }) : target.kind === 'channel' ? par('par.ch.reportTitle') : par('par.reportGroupTitle')}</Txt>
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
