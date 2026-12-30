import { useState } from 'react'
import { View, Pressable, Alert } from 'react-native'
import { Modal } from '../../ui/SheetModal'
import { useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Card, Txt, Button, Screen, Row, IconButton } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { verificationApi, circlesApi } from '../../modules/circles'
import { useCvT, type CvKey } from '../../core/i18n/extra/communityx'
import { errorMessage } from '../../shared/errors'
import type { CircleView, Sector } from '../../modules/types'
import { VerifiedBadge, SectorChip, BadgeInfoSheet } from './SectorBadge'
import { SectorPicker } from './SectorPicker'
import { badgeDisplay } from './sectors'
import { VerificationRules } from './VerificationRules'
import { useW8T } from '../../core/i18n/extra/wave8'

/** Sector + verification on the community screen: everyone sees the badge; owners/moderators also manage it. */
export function VerificationCard({ circle }: { circle: CircleView }) {
  const t = useTheme()
  const cv = useCvT()
  const router = useRouter()
  const qc = useQueryClient()
  const v = useQuery({ queryKey: ['circle', circle.id, 'verification'], queryFn: () => verificationApi.community(circle.id), staleTime: 15_000 })
  const [details, setDetails] = useState(false)
  const [editing, setEditing] = useState(false)
  const w8 = useW8T()
  const badge = v.data?.badge ?? circle.verification ?? null
  const d = badgeDisplay(badge)
  const held = badge?.status === 'SUSPENDED' || badge?.status === 'REVOKED'
  const req = v.data?.latestRequest ?? null
  const openReq = req && ['DRAFT', 'PENDING', 'NEEDS_INFO'].includes(req.status)

  async function changeSector(s: Sector) {
    try {
      await circlesApi.update(circle.id, { sector: s })
      setEditing(false)
      await Promise.all([qc.invalidateQueries({ queryKey: ['circle'] }), qc.invalidateQueries({ queryKey: ['circles'] })])
    } catch (e) { Alert.alert(cv('cv.actionFailed'), errorMessage(e)) }
  }

  return (
    <Card>
      <Pressable onPress={() => badge && setDetails(true)} accessibilityRole="button" style={{ gap: 8 }}>
        <Row style={{ gap: 10 }}>
          {d.check ? <VerifiedBadge badge={badge} size="large" interactive={false} /> : <Ionicons name="shield-outline" size={22} color={t.colors.textMuted} />}
          <View style={{ flex: 1 }}>
            <Txt weight="700">{d.check && badge?.label ? badge.label : cv(`cv.status.${d.statusKey}` as CvKey)}</Txt>
            {d.check && !!badge?.orgName && <Txt size="sm" muted numberOfLines={1}>{badge.orgName}</Txt>}
          </View>
          <Ionicons name="information-circle-outline" size={20} color={t.colors.textFaint} />
        </Row>
        {circle.sector ? <SectorChip sector={circle.sector} /> : <Txt size="sm" muted>{cv('cv.sectorRequired')}</Txt>}
      </Pressable>
      {/* The rules are always visible while there's no tick — even before the server answers (or if it can't). */}
      {!d.check && (
        <View style={{ marginTop: 12 }}>
          <VerificationRules sector={circle.sector ?? null} sectorLabel={circle.sector ? cv(`cv.sector.${circle.sector}` as CvKey) : ''}
            initiallyOpen={circle.myRole === 'OWNER' || circle.myRole === 'ADMIN'} />
          {!(circle.myRole === 'OWNER' || circle.myRole === 'ADMIN') && <Txt size="xs" muted style={{ marginTop: 6 }}>{w8('w8.vr.onlyManagers')}</Txt>}
          {v.isError && (circle.myRole === 'OWNER' || circle.myRole === 'ADMIN') && <Txt size="xs" color={t.colors.danger} style={{ marginTop: 6 }}>{w8('w8.vr.unavailable')}</Txt>}
        </View>
      )}
      {v.data?.canManage && (
        <View style={{ gap: 8, marginTop: 12 }}>
          <Row style={{ gap: 8 }}>
            <Button title={cv('cv.changeSector')} variant="secondary" style={{ flex: 1 }} onPress={() => setEditing(true)} />
            {openReq || req
              ? <Button title={cv('cv.viewRequest')} variant="secondary" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/circle/verify/[id]', params: { id: circle.id } })} />
              : null}
          </Row>
          {/* One path to the tick: official work email → details & documents → ExiWave reviews on its website. */}
          {!d.check && !held && !openReq && (circle.sector
            ? v.data.canRequest && <Button title={w8('w8.we.cta').replace('{sector}', cv(`cv.sector.${circle.sector}` as CvKey))} variant="gradient" onPress={() => router.push({ pathname: '/circle/verify/[id]', params: { id: circle.id } })} />
            : <Button title={cv('cv.sectorRequired')} variant="gradient" onPress={() => setEditing(true)} />)}
          {!v.data.canRequest && !!v.data.cannotRequestReason && !d.check && !openReq && <Txt size="xs" muted>{v.data.cannotRequestReason}</Txt>}
          {openReq && <Txt size="sm" color={t.colors.primary} weight="600">{cv(`cv.req.${req!.status}` as CvKey)}</Txt>}
        </View>
      )}
      {badge && <BadgeInfoSheet visible={details} badge={badge} onClose={() => setDetails(false)} />}
      <Modal visible={editing} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setEditing(false)}>
        <Screen padded>
          <Row style={{ paddingVertical: t.spacing.md }}>
            <Txt size="xl" weight="800" style={{ flex: 1 }}>{cv('cv.changeSector')}</Txt>
            <IconButton name="close" onPress={() => setEditing(false)} />
          </Row>
          <Txt size="sm" muted style={{ marginBottom: 12 }}>{cv('cv.changeSectorWarn')}</Txt>
          <SectorPicker value={circle.sector ?? null} onChange={(s) => { if (s !== circle.sector) void changeSector(s) }} />
        </Screen>
      </Modal>
    </Card>
  )
}
