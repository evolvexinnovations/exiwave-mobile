import { useState } from 'react'
import { View, Pressable, Modal } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useCvT, type CvKey } from '../../core/i18n/extra/communityx'
import { longDate } from '../../shared/time'
import type { BadgeView, Sector } from '../../modules/types'
import { SECTOR_COLOR, SECTOR_ICON, BADGE_SIZE, badgeDisplay, badgeA11y, type BadgeSize } from './sectors'

/**
 * The verified mark: a sector-colored circle with a white checkmark, shown ONLY for active verification.
 * Tap (or long-press) explains exactly what was verified. Screen readers get the sector and level as text.
 */
export function VerifiedBadge({ badge, size = 'standard', interactive = true }: { badge: BadgeView | null | undefined; size?: BadgeSize; interactive?: boolean }) {
  const cv = useCvT()
  const [open, setOpen] = useState(false)
  const d = badgeDisplay(badge)
  if (!d.check || !d.sector || !badge) return null
  const px = BADGE_SIZE[size]
  const label = badgeA11y(cv(`cv.sector.${d.sector}` as CvKey), badge.label, cv('cv.status.VERIFIED'))
  const mark = (
    <View style={{ width: px, height: px, borderRadius: px / 2, backgroundColor: SECTOR_COLOR[d.sector], alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="checkmark" size={Math.round(px * 0.72)} color="#FFFFFF" />
    </View>
  )
  if (!interactive) return <View accessible accessibilityRole="image" accessibilityLabel={label}>{mark}</View>
  return (
    <>
      <Pressable onPress={() => setOpen(true)} hitSlop={12} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={cv('cv.verification')}>
        {mark}
      </Pressable>
      <BadgeInfoSheet visible={open} badge={badge} onClose={() => setOpen(false)} />
    </>
  )
}

/** Sector chip (icon + name). Classification only — never looks like a verification mark. */
export function SectorChip({ sector, size = 'sm' }: { sector: Sector | null | undefined; size?: 'xs' | 'sm' }) {
  const cv = useCvT()
  const t = useTheme()
  if (!sector) return null
  const color = SECTOR_COLOR[sector]
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: t.dark ? `${color}33` : `${color}1A` }}>
      <Ionicons name={SECTOR_ICON[sector]} size={size === 'xs' ? 11 : 13} color={t.dark ? '#FFFFFF' : color} />
      <Txt size={size === 'xs' ? 'xs' : 'sm'} weight="600" color={t.dark ? '#FFFFFF' : color} numberOfLines={1}>{cv(`cv.sector.${sector}` as CvKey)}</Txt>
    </View>
  )
}

/** Verification details for anyone who can see the community (no documents, notes or applicant data). */
export function BadgeInfoSheet({ visible, badge, onClose }: { visible: boolean; badge: BadgeView; onClose: () => void }) {
  const t = useTheme()
  const cv = useCvT()
  const d = badgeDisplay(badge)
  const color = d.sector ? SECTOR_COLOR[d.sector] : t.colors.textFaint
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: t.colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 34, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {d.check
              ? <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="checkmark" size={20} color="#fff" /></View>
              : <Ionicons name="shield-outline" size={26} color={t.colors.textMuted} />}
            <View style={{ flex: 1 }}>
              <Txt weight="800" size="lg">{d.sector ? cv(`cv.sector.${d.sector}` as CvKey) : cv('cv.verification')}</Txt>
              <Txt muted size="sm">{d.check && badge.label ? badge.label : cv(`cv.status.${d.statusKey}` as CvKey)}</Txt>
            </View>
          </View>
          {d.check && !!badge.orgName && <InfoRow label={cv('cv.organization')} value={badge.orgName} />}
          {d.check && !!badge.level && <InfoRow label={cv('cv.verification')} value={cv(`cv.level.${badge.level}` as CvKey)} />}
          {d.check && !!badge.verifiedAt && <InfoRow label={cv('cv.verifiedOn')} value={longDate(badge.verifiedAt)} />}
          {d.check && !!badge.expiresAt && <InfoRow label={cv('cv.validUntil')} value={longDate(badge.expiresAt)} />}
          <Txt size="sm" muted style={{ marginTop: 4 }}>{badge.explanation}</Txt>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <Txt muted size="sm" style={{ width: 110 }}>{label}</Txt>
      <Txt size="sm" weight="600" style={{ flex: 1 }}>{value}</Txt>
    </View>
  )
}
