import { View, Pressable } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { GroupAvatar } from '../../ui/PhotoAvatar'
import { circlesApi } from '../../modules/circles'
import type { CircleView } from '../../modules/types'
import { useCmT, type CmKey } from '../../core/i18n/extra/community1130'
import { useR5T } from '../../core/i18n/extra/r1205'
import { CommunityAvatar, RoleChip, countLabel } from './CommunityUi'
import type { CommunityRole } from './communityModel'
import { blockGroups, groupRowTarget } from './communityBlockModel'

/**
 * One community in the Communities tab (6 Dec redesign): header (photo, name, role, member count) →
 * Announcements → up to 3 groups (mine first) → "View all". Groups load per community and are cached
 * under the same key the community page uses, so opening it is instant.
 */
export function CommunityBlock({ circle }: { circle: CircleView }) {
  const t = useTheme()
  const cm = useCmT()
  const r5 = useR5T()
  const router = useRouter()
  const groups = useQuery({ queryKey: ['circle', circle.id, 'groups'], queryFn: () => circlesApi.groups(circle.id), staleTime: 60_000 })
  const { shown, more } = blockGroups(groups.data, circle.announcementGroupId)
  const open = () => router.push({ pathname: '/circle/[id]', params: { id: circle.id } })
  const row = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 14, paddingLeft: t.spacing.lg + 8, paddingRight: t.spacing.lg, paddingVertical: 9 }
  return (
    <View style={{ marginHorizontal: 12, marginBottom: 12, borderRadius: 18, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border, overflow: 'hidden' }}>
      <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={circle.name}
        style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
        <CommunityAvatar circle={circle} size={52} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Row gap={6}>
            <Txt weight="800" numberOfLines={1} style={{ flexShrink: 1, fontSize: 17 }}>{circle.name}</Txt>
            {circle.myRole && <RoleChip role={circle.myRole as CommunityRole} small />}
          </Row>
          <Txt size="sm" muted numberOfLines={1}>{countLabel(cm, circle.memberCount, 'cm.members1' as CmKey, 'cm.membersN' as CmKey)}</Txt>
        </View>
        <Ionicons name="chevron-forward" size={20} color={t.colors.textFaint} />
      </Pressable>
      <View style={{ height: 1, backgroundColor: t.colors.border }} />
      {!!circle.announcementGroupId && (
        <Pressable onPress={() => router.push({ pathname: '/chat/[id]', params: { id: circle.announcementGroupId!, kind: 'group' } })} accessibilityRole="button"
          style={({ pressed }) => [row, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
          <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: FEATURE.circles + '22', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="megaphone-outline" size={20} color={FEATURE.circles} />
          </View>
          <Txt weight="700" style={{ flex: 1 }}>{cm('cm.tab.announcements' as CmKey)}</Txt>
        </Pressable>
      )}
      {shown.map((g) => (
        <Pressable key={g.groupId} onPress={() => router.push(groupRowTarget(g, circle.id))} accessibilityRole="button" accessibilityLabel={g.name}
          style={({ pressed }) => [row, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
          {g.member
            ? <GroupAvatar groupId={g.groupId} size={40} avatarUpdatedAt={g.avatarUpdatedAt} />
            : <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="people-outline" size={19} color={t.colors.textMuted} /></View>}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt weight="600" numberOfLines={1}>{g.name}</Txt>
            <Txt size="xs" muted numberOfLines={1}>{countLabel(cm, g.memberCount, 'cm.members1' as CmKey, 'cm.membersN' as CmKey)}</Txt>
          </View>
          {!g.member && <Txt size="sm" weight="700" color={t.colors.primary}>{cm('cm.join' as CmKey)}</Txt>}
        </Pressable>
      ))}
      {more > 0 && (
        <Pressable onPress={() => router.push({ pathname: '/circle/[id]', params: { id: circle.id, tab: 'groups' } })} accessibilityRole="button"
          style={({ pressed }) => [row, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
          <View style={{ width: 40, alignItems: 'center' }}><Ionicons name="chevron-forward-circle-outline" size={22} color={t.colors.textMuted} /></View>
          <Txt weight="600" muted>{r5('r5.gi.viewAll', { n: more })}</Txt>
        </Pressable>
      )}
    </View>
  )
}
