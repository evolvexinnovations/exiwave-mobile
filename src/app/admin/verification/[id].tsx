import { useState } from 'react'
import { View, ScrollView, Pressable, Alert } from 'react-native'
import { Modal } from '../../../ui/SheetModal'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Header, Txt, Card, Button, Field, Row, Loader, IconButton } from '../../../ui/components'
import { useTheme } from '../../../ui/theme'
import { reviewApi } from '../../../modules/circles'
import { useCvT, type CvKey } from '../../../core/i18n/extra/communityx'
import { errorMessage } from '../../../shared/errors'
import { longDate } from '../../../shared/time'
import type { VerificationLevel } from '../../../modules/types'
import { SectorChip, VerifiedBadge } from '../../../features/communities/SectorBadge'
import { badgeDisplay } from '../../../features/communities/sectors'
import { openEvidence, humanBytes } from '../../../features/communities/evidence'

const LEVELS: VerificationLevel[] = ['COMMUNITY_IDENTITY', 'ORGANIZATION_IDENTITY', 'OFFICIAL_AUTHORIZATION']
type Dialog = null | { kind: 'approve' | 'reject' | 'info' } | { kind: 'community'; action: 'suspend' | 'reinstate' | 'revoke' | 'reconfirm' }

/** One request: everything a reviewer needs, the documents, and every decision behind a confirmation. */
export default function ReviewRequest() {
  const t = useTheme()
  const cv = useCvT()
  const router = useRouter()
  const qc = useQueryClient()
  const { id } = useLocalSearchParams<{ id: string }>()
  const d = useQuery({ queryKey: ['verification', 'detail', id], queryFn: () => reviewApi.detail(id!) })
  const [dialog, setDialog] = useState<Dialog>(null)
  const back = () => (router.canGoBack() ? router.back() : router.replace('/admin/verification'))

  if (!d.data) return <Screen><Header title={cv('cv.review')} onBack={back} />{d.error ? <Txt style={{ padding: 20 }}>{errorMessage(d.error)}</Txt> : <Loader />}</Screen>
  const r = d.data
  const open = r.status === 'PENDING' || r.status === 'NEEDS_INFO'
  const badge = r.currentBadge
  const bd = badgeDisplay(badge)
  const refresh = async () => { await qc.invalidateQueries({ queryKey: ['verification'] }); await qc.invalidateQueries({ queryKey: ['circle'] }) }

  return (
    <Screen>
      <Header title={r.orgName} subtitle={r.circleName} onBack={back} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md, paddingBottom: 48 }}>
        <Card>
          <Row style={{ gap: 8 }}><SectorChip sector={r.sector} /><Txt weight="700" size="sm">{cv(`cv.req.${r.status}` as CvKey)}</Txt></Row>
          <Txt style={{ marginTop: 6 }}>{cv(`cv.level.${r.requestedLevel}` as CvKey)}</Txt>
          <Line k={cv('cv.orgType')} v={r.orgType} />
          <Line k={cv('cv.relationship')} v={r.relationship} />
          <Line k={cv('cv.applicant')} v={r.applicantName || r.applicantId} />
          <Line k={cv('cv.contact')} v={[r.contactEmail, r.contactPhone, r.website].filter(Boolean).join(' · ') || '—'} />
          {!!r.note && <Line k={cv('cv.note')} v={r.note} />}
          <Line k={cv('cv.submittedOn')} v={r.submittedAt ? longDate(r.submittedAt) : '—'} />
          <Line k={cv('cv.total')} v={`${r.memberCount}`} />
          {!!r.infoRequest && <Line k={cv('cv.reviewerAsks')} v={r.infoRequest} />}
          {!!r.applicantResponse && <Line k={cv('cv.yourAnswer')} v={r.applicantResponse} />}
          {!!r.decisionReason && <Line k={cv('cv.decisionReason')} v={r.decisionReason} />}
          {!!r.reviewerNotes && <Line k={cv('cv.notes')} v={r.reviewerNotes} />}
        </Card>

        <Txt weight="700">{cv('cv.documents')} · {r.evidence.length}</Txt>
        {r.evidence.map((e) => (
          <Pressable key={e.id} onPress={() => openEvidence(r.id, e).catch(() => Alert.alert(cv('cv.openFailed')))} accessibilityRole="button"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 12, backgroundColor: t.colors.surface }}>
            <Ionicons name={e.contentType === 'application/pdf' ? 'document-text' : 'image'} size={22} color={t.colors.textMuted} />
            <View style={{ flex: 1 }}><Txt weight="600" numberOfLines={1}>{e.fileName}</Txt><Txt size="xs" muted>{humanBytes(e.sizeBytes)} · {longDate(e.uploadedAt)}</Txt></View>
            <Txt size="sm" weight="700" color={t.colors.primary}>{cv('cv.open')}</Txt>
          </Pressable>
        ))}

        {open && (
          <View style={{ gap: 8 }}>
            {r.status === 'PENDING' && <Button title={cv('cv.approve')} variant="gradient" onPress={() => setDialog({ kind: 'approve' })} />}
            {r.status === 'PENDING' && <Button title={cv('cv.askInfo')} variant="secondary" onPress={() => setDialog({ kind: 'info' })} />}
            <Button title={cv('cv.reject')} variant="secondary" onPress={() => setDialog({ kind: 'reject' })} />
          </View>
        )}

        <Txt weight="700" style={{ marginTop: 8 }}>{cv('cv.verification')}</Txt>
        <Card>
          <Row style={{ gap: 8 }}>
            {bd.check && <VerifiedBadge badge={badge} size="large" interactive={false} />}
            <Txt weight="700">{bd.check && badge.label ? badge.label : cv(`cv.status.${bd.statusKey}` as CvKey)}</Txt>
          </Row>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
            {badge.status === 'VERIFIED' && !badge.reviewNeeded && <Button title={cv('cv.suspend')} variant="secondary" onPress={() => setDialog({ kind: 'community', action: 'suspend' })} />}
            {badge.reviewNeeded && <Button title={cv('cv.reconfirm')} variant="secondary" onPress={() => setDialog({ kind: 'community', action: 'reconfirm' })} />}
            {badge.status === 'SUSPENDED' && <Button title={cv('cv.reinstate')} variant="secondary" onPress={() => setDialog({ kind: 'community', action: 'reinstate' })} />}
            {['VERIFIED', 'SUSPENDED', 'EXPIRED'].includes(badge.status) && <Button title={cv('cv.revoke')} variant="secondary" onPress={() => setDialog({ kind: 'community', action: 'revoke' })} />}
          </View>
        </Card>

        <Txt weight="700" style={{ marginTop: 8 }}>{cv('cv.history')}</Txt>
        {r.history.map((h, i) => (
          <View key={i} style={{ paddingVertical: 6, borderBottomWidth: 0.5, borderBottomColor: t.colors.border }}>
            <Txt size="sm" weight="600">{h.action.replace(/_/g, ' ').toLowerCase()}{h.toStatus ? ` → ${h.toStatus.toLowerCase()}` : ''}{h.level ? ` · ${h.level.toLowerCase().replace(/_/g, ' ')}` : ''}</Txt>
            {!!h.reason && <Txt size="xs" muted>{h.reason}</Txt>}
            <Txt size="xs" faint>{longDate(h.at)}</Txt>
          </View>
        ))}
      </ScrollView>
      <DecisionSheet dialog={dialog} requestedLevel={r.requestedLevel} canGrantOfficial={r.canGrantOfficial} defaultOrg={r.orgName}
        onClose={() => setDialog(null)}
        onSubmit={async (p) => {
          try {
            if (!dialog) return
            if (dialog.kind === 'approve') await reviewApi.approve(r.id, { level: p.level!, orgName: p.orgName, reason: p.reason, notes: p.notes || undefined })
            else if (dialog.kind === 'reject') await reviewApi.reject(r.id, { reason: p.reason, notes: p.notes || undefined })
            else if (dialog.kind === 'info') await reviewApi.requestInfo(r.id, { message: p.reason, notes: p.notes || undefined })
            else if (dialog.kind === 'community') await reviewApi.communityAction(r.circleId, dialog.action, p.reason)
            setDialog(null)
            await refresh()
          } catch (e) { Alert.alert(cv('cv.actionFailed'), errorMessage(e)) }
        }} />
    </Screen>
  )
}

function Line({ k, v }: { k: string; v: string }) {
  return (
    <View style={{ marginTop: 6 }}>
      <Txt size="xs" muted>{k}</Txt>
      <Txt size="sm">{v}</Txt>
    </View>
  )
}

function DecisionSheet({ dialog, requestedLevel, canGrantOfficial, defaultOrg, onClose, onSubmit }: {
  dialog: Dialog; requestedLevel: VerificationLevel; canGrantOfficial: boolean; defaultOrg: string; onClose: () => void
  onSubmit: (p: { level?: VerificationLevel; orgName?: string; reason: string; notes: string }) => Promise<void>
}) {
  const t = useTheme()
  const cv = useCvT()
  const [level, setLevel] = useState<VerificationLevel>(requestedLevel)
  const [orgName, setOrgName] = useState(defaultOrg)
  const [reason, setReason] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  if (!dialog) return null
  const title = dialog.kind === 'community' ? cv(`cv.${dialog.action}` as CvKey) : dialog.kind === 'approve' ? cv('cv.approve') : dialog.kind === 'reject' ? cv('cv.reject') : cv('cv.askInfo')
  const confirmText = dialog.kind === 'approve' ? cv('cv.confirmApprove') : dialog.kind === 'reject' ? cv('cv.confirmReject') : cv('cv.confirmAction')
  const allowed = LEVELS.filter((l) => LEVELS.indexOf(l) <= LEVELS.indexOf(requestedLevel) && (l !== 'OFFICIAL_AUTHORIZATION' || canGrantOfficial))
  function confirm() {
    // High-impact actions always ask once more.
    Alert.alert(title, confirmText, [
      { text: cv('cv.cancel'), style: 'cancel' },
      { text: cv('cv.confirm'), style: dialog?.kind === 'approve' || dialog?.kind === 'info' ? 'default' : 'destructive', onPress: async () => {
        setBusy(true)
        try { await onSubmit({ level, orgName: orgName.trim() || undefined, reason: reason.trim(), notes: notes.trim() }) } finally { setBusy(false) }
      } }
    ])
  }
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <Screen padded>
        <Row style={{ paddingVertical: t.spacing.md }}><Txt size="xl" weight="800" style={{ flex: 1 }}>{title}</Txt><IconButton name="close" onPress={onClose} /></Row>
        <ScrollView contentContainerStyle={{ gap: t.spacing.md }} keyboardShouldPersistTaps="handled">
          {dialog.kind === 'approve' && (
            <>
              <Txt size="sm" muted weight="600">{cv('cv.grantLevel')}</Txt>
              {allowed.map((l) => (
                <Pressable key={l} onPress={() => setLevel(l)} accessibilityRole="radio" accessibilityState={{ selected: level === l }} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                  <Ionicons name={level === l ? 'radio-button-on' : 'radio-button-off'} size={22} color={level === l ? t.colors.primary : t.colors.textFaint} />
                  <Txt>{cv(`cv.level.${l}` as CvKey)}</Txt>
                </Pressable>
              ))}
              <Field label={cv('cv.orgName')} value={orgName} onChangeText={setOrgName} maxLength={120} />
            </>
          )}
          <Field label={dialog.kind === 'info' ? cv('cv.reviewerAsks') : cv('cv.reason')} value={reason} onChangeText={setReason} maxLength={dialog.kind === 'info' ? 1000 : 500} multiline />
          {dialog.kind !== 'community' && <Field label={cv('cv.notes')} value={notes} onChangeText={setNotes} maxLength={1000} multiline />}
          <Button title={title} variant="gradient" loading={busy} disabled={!reason.trim()} onPress={confirm} />
        </ScrollView>
      </Screen>
    </Modal>
  )
}
