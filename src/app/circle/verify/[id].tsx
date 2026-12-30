import { useState } from 'react'
import { View, ScrollView, Pressable, Alert, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import * as DocumentPicker from 'expo-document-picker'
import { File } from 'expo-file-system'
import { Screen, Header, Txt, Card, Button, Field, Row, Loader } from '../../../ui/components'
import { useTheme } from '../../../ui/theme'
import { verificationApi, circlesApi } from '../../../modules/circles'
import { useCvT, type CvKey } from '../../../core/i18n/extra/communityx'
import { fill } from '../../../core/i18n'
import { errorMessage } from '../../../shared/errors'
import { longDate } from '../../../shared/time'
import type { VerificationLevel, VerificationRequestView, Sector } from '../../../modules/types'
import { SectorChip } from '../../../features/communities/SectorBadge'
import { SECTOR_COLOR } from '../../../features/communities/sectors'
import { openEvidence, humanBytes } from '../../../features/communities/evidence'
import { WorkEmailVerify } from '../../../features/communities/WorkEmailVerify'
import { SectorPicker } from '../../../features/communities/SectorPicker'
import { useVerifiedEmail, matchesVerified } from '../../../features/communities/verifiedEmail'
import { isPersonalEmail } from '../../../features/communities/workEmail'
import { useW8T } from '../../../core/i18n/extra/wave8'
import type { WorkEmailView } from '../../../modules/types'

const LEVELS: VerificationLevel[] = ['COMMUNITY_IDENTITY', 'ORGANIZATION_IDENTITY', 'OFFICIAL_AUTHORIZATION']
// Every tick is backed by documents (the server enforces the same minimums).
const MIN_DOCS: Record<VerificationLevel, number> = { COMMUNITY_IDENTITY: 1, ORGANIZATION_IDENTITY: 1, OFFICIAL_AUTHORIZATION: 2 }
const TYPES = ['application/pdf', 'image/jpeg', 'image/png']

/**
 * Getting the sector tick, for owners/moderators — three steps, then ExiWave reviews on its website:
 *  1. prove an official work email (6-digit code; no Gmail/Yahoo/Outlook),
 *  2. organization details (the contact email is that proven address),
 *  3. proof documents → submit. Answering reviewer questions and withdrawing are here too.
 */
export default function VerifyCommunity() {
  const t = useTheme()
  const cv = useCvT()
  const router = useRouter()
  const qc = useQueryClient()
  const { id } = useLocalSearchParams<{ id: string }>()
  const circle = useQuery({ queryKey: ['circle', id], queryFn: () => circlesApi.get(id!) })
  const v = useQuery({ queryKey: ['circle', id, 'verification'], queryFn: () => verificationApi.community(id!) })
  const [busy, setBusy] = useState(false)
  const back = () => (router.canGoBack() ? router.back() : router.replace({ pathname: '/circle/[id]', params: { id: id! } }))

  async function run<T>(fn: () => Promise<T>) {
    setBusy(true)
    try { await fn(); await qc.invalidateQueries({ queryKey: ['circle'] }); await qc.invalidateQueries({ queryKey: ['circles'] }) }
    catch (e) { Alert.alert(cv('cv.actionFailed'), errorMessage(e)) }
    finally { setBusy(false) }
  }

  if (!v.data || !circle.data) return <Screen><Header title={cv('cv.verification')} onBack={back} />{v.error ? <Txt style={{ padding: 20 }}>{errorMessage(v.error)}</Txt> : <Loader />}</Screen>
  if (!v.data.canManage) return <Screen><Header title={cv('cv.verification')} onBack={back} /><Txt muted style={{ padding: 20 }}>{v.data.badge.explanation}</Txt></Screen>

  const req = v.data.latestRequest
  const open = req && ['DRAFT', 'PENDING', 'NEEDS_INFO'].includes(req.status)
  const sector = circle.data.sector ?? null
  const work = v.data.workEmail ?? null
  return (
    <Screen>
      <Header title={cv('cv.verification')} subtitle={circle.data.name} onBack={back} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
          {sector ? <SectorChip sector={sector} /> : <ChooseSector circleId={id!} run={run} />}
          {sector && <HowItWorks sector={sector} />}
          <Txt size="sm" muted>{cv('cv.privacyNote')}</Txt>
          {sector && open && req
            ? <OpenRequest req={req} busy={busy} run={run} />
            : sector ? (
              <>
                {req && <ClosedRequest req={req} />}
                {v.data.canRequest ? (
                  <>
                    <EmailStep circleId={id!} sector={sector} work={work} />
                    {work
                      ? <NewRequest circleId={id!} sector={sector} busy={busy} run={run} />
                      : <StepTitle n={2} done={false} dim />}
                  </>
                ) : !!v.data.cannotRequestReason && <Card><Txt muted>{v.data.cannotRequestReason}</Txt></Card>}
              </>
            ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  )
}

type Run = <T>(fn: () => Promise<T>) => Promise<void>

function StepTitle({ n, done, dim, extra }: { n: 1 | 2 | 3; done: boolean; dim?: boolean; extra?: string }) {
  const t = useTheme()
  const w = useW8T()
  return (
    <Row style={{ gap: 8, marginTop: 6, opacity: dim ? 0.45 : 1 }}>
      <Ionicons name={done ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={done ? t.colors.success : t.colors.textFaint} />
      <Txt weight="800" size="lg" style={{ flex: 1 }}>{w(n === 1 ? 'w8.vf.step1' : n === 2 ? 'w8.vf.step2' : 'w8.vf.step3')}</Txt>
      {!!extra && <Txt size="xs" weight="700" color={t.colors.success}>{extra}</Txt>}
    </Row>
  )
}

function HowItWorks({ sector }: { sector: Sector }) {
  const w = useW8T()
  const cv = useCvT()
  const label = cv(`cv.sector.${sector}` as CvKey)
  return (
    <Card style={{ gap: 6 }}>
      <Txt weight="800">{w('w8.vf.how')}</Txt>
      {(['w8.vf.how1', 'w8.vf.how2', 'w8.vf.how3'] as const).map((k, i) => (
        <Row key={k} style={{ gap: 8, alignItems: 'flex-start' }}>
          <Txt weight="800" color={SECTOR_COLOR[sector]}>{i + 1}.</Txt>
          <Txt size="sm" style={{ flex: 1 }}>{w(k).replace('{sector}', label)}</Txt>
        </Row>
      ))}
    </Card>
  )
}

function ChooseSector({ circleId, run }: { circleId: string; run: Run }) {
  const w = useW8T()
  return (
    <Card style={{ gap: 10 }}>
      <Txt weight="800">{w('w8.vf.sectorPick')}</Txt>
      <SectorPicker value={null} onChange={(s) => void run(() => circlesApi.update(circleId, { sector: s }))} />
    </Card>
  )
}

function EmailStep({ circleId, sector, work }: { circleId: string; sector: Sector; work: WorkEmailView | null }) {
  const w = useW8T()
  const [again, setAgain] = useState(false)
  if (work && !again) {
    return (
      <View style={{ gap: 6 }}>
        <StepTitle n={1} done extra={w('w8.vf.emailOk').replace('{domain}', work.domain)} />
        <Pressable onPress={() => setAgain(true)} accessibilityRole="button"><Txt size="sm" muted>{w('w8.we.resend')}</Txt></Pressable>
      </View>
    )
  }
  return (
    <View style={{ gap: 10 }}>
      <StepTitle n={1} done={false} />
      <WorkEmailVerify inline circleId={circleId} sector={sector} onVerified={() => setAgain(false)} />
    </View>
  )
}

function NewRequest({ circleId, sector, busy, run }: { circleId: string; sector: Sector | null; busy: boolean; run: Run }) {
  const t = useTheme()
  const cv = useCvT()
  const w = useW8T()
  const proven = useVerifiedEmail((s) => s.byCircle[circleId])
  const [level, setLevel] = useState<VerificationLevel>('COMMUNITY_IDENTITY')
  const [orgName, setOrgName] = useState('')
  const [orgType, setOrgType] = useState('')
  const [relationship, setRelationship] = useState('')
  const [email, setEmail] = useState(proven ?? '')
  const [phone, setPhone] = useState('')
  const [website, setWebsite] = useState('')
  const [note, setNote] = useState('')
  const [declared, setDeclared] = useState(false)
  const officialAllowed = sector === 'GOVERNMENT' || sector === 'EDUCATION'
  const emailOk = /.+@.+\..+/.test(email.trim()) && !isPersonalEmail(email) && matchesVerified(email, proven)
  const ok = !!sector && orgName.trim() && orgType.trim() && relationship.trim() && declared && emailOk
  return (
    <View style={{ gap: t.spacing.md }}>
      <StepTitle n={2} done={false} />
      <Txt weight="700">{cv('cv.levelQ')}</Txt>
      {LEVELS.filter((l) => l !== 'OFFICIAL_AUTHORIZATION' || officialAllowed).map((l) => {
        const on = level === l
        return (
          <Pressable key={l} onPress={() => setLevel(l)} accessibilityRole="radio" accessibilityState={{ selected: on }}
            style={{ flexDirection: 'row', gap: 12, padding: 12, borderRadius: 14, borderWidth: on ? 2 : 1, borderColor: on ? (sector ? SECTOR_COLOR[sector] : t.colors.primary) : t.colors.border, backgroundColor: t.colors.surface }}>
            <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={22} color={on ? (sector ? SECTOR_COLOR[sector] : t.colors.primary) : t.colors.textFaint} />
            <View style={{ flex: 1 }}>
              <Txt weight="700">{cv(`cv.level.${l}` as CvKey)}</Txt>
              <Txt size="sm" muted>{cv(`cv.levelHint.${l}` as CvKey)}</Txt>
            </View>
          </Pressable>
        )
      })}
      <Field label={cv('cv.orgName')} value={orgName} onChangeText={setOrgName} maxLength={120} />
      <Field label={cv('cv.orgType')} value={orgType} onChangeText={setOrgType} maxLength={60} />
      <Field label={cv('cv.relationship')} value={relationship} onChangeText={setRelationship} maxLength={120} />
      <Field label={w('w8.we.email')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" maxLength={160} />
      {!!email.trim() && !emailOk && <Txt size="xs" color={t.colors.danger}>{isPersonalEmail(email) ? w('w8.we.personal') : w('w8.vf.emailMust')}</Txt>}
      <Field label={cv('cv.contactPhone')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={16} />
      <Field label={cv('cv.website')} value={website} onChangeText={setWebsite} autoCapitalize="none" maxLength={200} />
      <Field label={cv('cv.note')} value={note} onChangeText={setNote} maxLength={1000} multiline />
      {MIN_DOCS[level] > 0 && <Txt size="sm" muted>{fill(cv('cv.needDocs'), { n: String(MIN_DOCS[level]) })}</Txt>}
      <Pressable onPress={() => setDeclared((d) => !d)} accessibilityRole="checkbox" accessibilityState={{ checked: declared }} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
        <Ionicons name={declared ? 'checkbox' : 'square-outline'} size={22} color={declared ? t.colors.primary : t.colors.textFaint} />
        <Txt size="sm" style={{ flex: 1 }}>{cv('cv.declaration')}</Txt>
      </Pressable>
      <Button title={cv('cv.continue')} variant="gradient" loading={busy} disabled={!ok}
        onPress={() => run(() => verificationApi.start(circleId, {
          requestedLevel: level, orgName: orgName.trim(), orgType: orgType.trim(), relationship: relationship.trim(),
          contactEmail: email.trim().toLowerCase(), contactPhone: phone.replace(/[\s-]/g, '') || undefined, website: website.trim() || undefined,
          note: note.trim() || undefined, declaration: declared
        }))} />
    </View>
  )
}

function OpenRequest({ req, busy, run }: { req: VerificationRequestView; busy: boolean; run: Run }) {
  const t = useTheme()
  const cv = useCvT()
  const [answer, setAnswer] = useState('')
  const [uploading, setUploading] = useState(false)
  const canAddDocs = req.status === 'DRAFT' || req.status === 'NEEDS_INFO'
  const needed = MIN_DOCS[req.requestedLevel]

  async function addDocument() {
    try {
      const r = await DocumentPicker.getDocumentAsync({ type: TYPES, copyToCacheDirectory: true, multiple: false })
      if (r.canceled || !r.assets?.[0]) return
      const a = r.assets[0]
      const type = a.mimeType && TYPES.includes(a.mimeType) ? a.mimeType : a.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : a.name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg'
      setUploading(true)
      const bytes = await new File(a.uri).bytes()
      await run(() => verificationApi.addEvidence(req.id, a.name, type, bytes))
    } catch (e) { Alert.alert(cv('cv.actionFailed'), errorMessage(e)) }
    finally { setUploading(false) }
  }

  function withdraw() {
    Alert.alert(cv('cv.withdrawQ'), undefined, [
      { text: cv('cv.cancel'), style: 'cancel' },
      { text: cv('cv.withdraw'), style: 'destructive', onPress: () => void run(() => verificationApi.withdraw(req.id)) }
    ])
  }

  const w = useW8T()
  return (
    <View style={{ gap: t.spacing.md }}>
      {req.status === 'DRAFT' && <StepTitle n={3} done={false} />}
      {req.status === 'PENDING' && <Card><Row style={{ gap: 8, alignItems: 'flex-start' }}><Ionicons name="time-outline" size={20} color={t.colors.primary} /><Txt size="sm" style={{ flex: 1 }}>{w('w8.vf.underReview')}</Txt></Row></Card>}
      <Card>
        <Txt weight="800">{cv(`cv.req.${req.status}` as CvKey)}</Txt>
        <Txt size="sm" muted>{cv(`cv.level.${req.requestedLevel}` as CvKey)} · {req.orgName}</Txt>
        {!!req.submittedAt && <Txt size="xs" muted>{cv('cv.submittedOn')} {longDate(req.submittedAt)}</Txt>}
      </Card>
      {req.status === 'NEEDS_INFO' && !!req.infoRequest && (
        <Card>
          <Txt size="sm" weight="700">{cv('cv.reviewerAsks')}</Txt>
          <Txt style={{ marginTop: 4 }}>{req.infoRequest}</Txt>
        </Card>
      )}
      <Txt weight="700">{cv('cv.documents')}</Txt>
      <Txt size="xs" muted>{cv('cv.documentsHint')}</Txt>
      {req.evidence.map((e) => (
        <Row key={e.id} style={{ gap: 10, padding: 10, borderRadius: 12, backgroundColor: t.colors.surface }}>
          <Ionicons name={e.contentType === 'application/pdf' ? 'document-text' : 'image'} size={22} color={t.colors.textMuted} />
          <Pressable style={{ flex: 1 }} onPress={() => openEvidence(req.id, e).catch(() => Alert.alert(cv('cv.openFailed')))} accessibilityRole="button">
            <Txt weight="600" numberOfLines={1}>{e.fileName}</Txt>
            <Txt size="xs" muted>{humanBytes(e.sizeBytes)}</Txt>
          </Pressable>
          {req.status === 'DRAFT' && (
            <Pressable onPress={() => void run(() => verificationApi.removeEvidence(req.id, e.id))} hitSlop={10} accessibilityRole="button" accessibilityLabel={cv('cv.cancel')}>
              <Ionicons name="trash-outline" size={20} color={t.colors.danger} />
            </Pressable>
          )}
        </Row>
      ))}
      {canAddDocs && req.evidence.length < 5 && (
        <Button title={cv('cv.addDocument')} variant="secondary" icon="attach" onPress={addDocument} loading={uploading} />
      )}
      {req.status === 'DRAFT' && req.evidence.length < needed && <Txt size="sm" color={t.colors.danger}>{fill(cv('cv.needDocs'), { n: String(needed) })}</Txt>}
      {req.status === 'DRAFT' && <Button title={cv('cv.submit')} variant="gradient" loading={busy} disabled={req.evidence.length < needed} onPress={() => run(() => verificationApi.submit(req.id))} />}
      {req.status === 'NEEDS_INFO' && (
        <>
          <Field label={cv('cv.yourAnswer')} value={answer} onChangeText={setAnswer} maxLength={1000} multiline />
          <Button title={cv('cv.sendAnswer')} variant="gradient" loading={busy} disabled={!answer.trim()} onPress={() => run(() => verificationApi.respond(req.id, answer.trim()))} />
        </>
      )}
      <Pressable onPress={withdraw} style={{ alignItems: 'center', paddingVertical: 12 }} accessibilityRole="button">
        {busy ? <ActivityIndicator /> : <Txt weight="700" color={t.colors.danger}>{cv('cv.withdraw')}</Txt>}
      </Pressable>
    </View>
  )
}

function ClosedRequest({ req }: { req: VerificationRequestView }) {
  const cv = useCvT()
  return (
    <Card>
      <Txt weight="800">{cv(`cv.req.${req.status}` as CvKey)}</Txt>
      <Txt size="sm" muted>{cv(`cv.level.${req.approvedLevel ?? req.requestedLevel}` as CvKey)} · {req.orgName}</Txt>
      {!!req.decisionReason && <Txt size="sm" style={{ marginTop: 6 }}>{cv('cv.decisionReason')}: {req.decisionReason}</Txt>}
      {!!req.decidedAt && <Txt size="xs" muted>{longDate(req.decidedAt)}</Txt>}
    </Card>
  )
}
