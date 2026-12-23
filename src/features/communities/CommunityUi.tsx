import { useEffect, useRef, useState, type ReactNode } from 'react'
import { View, Pressable, Image, ScrollView, TextInput, Alert, ActivityIndicator, Animated, Easing } from 'react-native'
import { Modal } from '../../ui/SheetModal'
import * as ImagePicker from 'expo-image-picker'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Txt, Row, IconButton, Button } from '../../ui/components'
import { useTheme, BRAND } from '../../ui/theme'
import { useKeyboardInset } from '../../ui/keyboard'
import { PhotoCropper, type CroppedPhoto } from '../../ui/PhotoCropper'
import { ImagePreview } from '../../ui/ImagePreview'
import { optionsAlert } from '../../ui/OptionsAlert'
import { useT } from '../../core/i18n'
import { useAuthedImage, primeAuthedImage } from '../../hooks/useAvatar'
import { GroupAvatar } from '../../ui/PhotoAvatar'
import { circlesApi, type CommunityDetails } from '../../modules/circles'
import type { CircleView, CommunityGroupView } from '../../modules/types'
import { base64ToBytes } from '../chat/attachments'
import { errorMessage } from '../../shared/errors'
import { useCmT, type CmKey } from '../../core/i18n/extra/community1130'
import { useLkT } from '../../core/i18n/extra/look1221'
import { useU1222T } from '../../core/i18n/extra/ui1222'
import { CATEGORIES, formProblems, normalizeWebsite, compactCount, NAME_MAX, DESCRIPTION_MAX, INFO_MAX, RULES_MAX, type CommunityRole } from './communityModel'

// ---------------------------------------------------------------- images

export function useCommunityImage(c: Pick<CircleView, 'id' | 'avatarUpdatedAt' | 'coverUpdatedAt'>, kind: 'avatar' | 'cover'): string | null {
  const version = kind === 'avatar' ? c.avatarUpdatedAt : c.coverUpdatedAt
  return useAuthedImage(`c:${c.id}:${kind}`, version ?? null, () => circlesApi.image(c.id, kind))
}

/** Rounded-square community photo; the first letter on the brand gradient when there is none. */
export function CommunityAvatar({ circle, size = 56, ring, round }: { circle: Pick<CircleView, 'id' | 'name' | 'avatarUpdatedAt' | 'coverUpdatedAt'>; size?: number; ring?: boolean; round?: boolean }) {
  const t = useTheme()
  const uri = useCommunityImage(circle, 'avatar')
  const radius = round ? size / 2 : Math.round(size * 0.3)
  const border = ring ? { borderWidth: 3, borderColor: t.colors.bg } : null
  if (uri) return <Image source={{ uri }} accessibilityIgnoresInvertColors style={[{ width: size, height: size, borderRadius: radius, backgroundColor: t.colors.surfaceAlt }, border]} />
  return (
    <LinearGradient colors={t.colors.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[{ width: size, height: size, borderRadius: radius, alignItems: 'center', justifyContent: 'center' }, border]}>
      <Txt weight="800" color="#fff" style={{ fontSize: size * 0.42, lineHeight: size * 0.5 }}>{(circle.name.trim()[0] ?? '?').toUpperCase()}</Txt>
    </LinearGradient>
  )
}

/**
 * The cover banner, or a soft brand gradient.
 * 17 Dec (tester TC34): the cover is cropped to 3:1 when it's chosen, so it's shown at exactly 3:1 (the whole
 * width decides the height) — a fixed height used to cut off its top and bottom again.
 */
export const COVER_ASPECT = 3
export function CommunityCover({ circle, height, radius = 0 }: { circle: Pick<CircleView, 'id' | 'avatarUpdatedAt' | 'coverUpdatedAt'>; height?: number; radius?: number }) {
  const t = useTheme()
  const uri = useCommunityImage(circle, 'cover')
  const size = height !== undefined ? { height } : { aspectRatio: COVER_ASPECT }
  if (uri) return <Image source={{ uri }} resizeMode="cover" accessibilityIgnoresInvertColors style={{ width: '100%', ...size, borderTopLeftRadius: radius, borderTopRightRadius: radius, backgroundColor: t.colors.surfaceAlt }} />
  return (
    <LinearGradient colors={t.colors.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: '100%', ...size, borderTopLeftRadius: radius, borderTopRightRadius: radius, opacity: 0.85 }}>
      <Ionicons name="people" size={(height ?? 100) * 0.5} color="rgba(255,255,255,0.18)" style={{ position: 'absolute', right: 14, bottom: -6 }} />
    </LinearGradient>
  )
}

/** A community group's icon: the group's own endpoint when I'm in it, else the community's copy. */
export function CommunityGroupIcon({ circleId, group, size = 52 }: { circleId: string; group: CommunityGroupView; size?: number }) {
  const t = useTheme()
  const viaCommunity = useAuthedImage(group.member ? null : `cg:${circleId}:${group.groupId}`, group.avatarUpdatedAt, () => circlesApi.groupAvatar(circleId, group.groupId))
  if (group.member) return <GroupAvatar groupId={group.groupId} size={size} avatarUpdatedAt={group.avatarUpdatedAt} />
  if (viaCommunity) return <Image source={{ uri: viaCommunity }} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.colors.surfaceAlt }} />
  return (
    <LinearGradient colors={t.colors.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="people" size={size * 0.46} color="#fff" />
    </LinearGradient>
  )
}

// ---------------------------------------------------------------- cards

export function countLabel(cm: ReturnType<typeof useCmT>, n: number, one: CmKey, many: CmKey): string {
  return n === 1 ? cm(one) : cm(many, { n: compactCount(n) })
}

export function RoleChip({ role, small }: { role: CommunityRole; small?: boolean }) {
  const t = useTheme()
  const cm = useCmT()
  if (role === 'MEMBER') return null
  const strong = role === 'OWNER' || role === 'ADMIN'
  return (
    <View style={{ paddingHorizontal: small ? 7 : 9, paddingVertical: small ? 1 : 3, borderRadius: 10, backgroundColor: strong ? t.colors.primary : t.colors.accentSoft }}>
      <Txt size="xs" weight="800" color={strong ? t.colors.primaryText : t.colors.primary} style={{ fontSize: small ? 10 : 11 }}>{cm(`cm.role.${role}` as CmKey)}</Txt>
    </View>
  )
}

/**
 * 17 Dec (owner's Circle UI): the soft banner at the top of the circles list — "Circles", a line about them, and a
 * group-of-people picture on the right.
 */
export function CirclesBanner() {
  const t = useTheme()
  const lk = useLkT()
  // 23 Dec (owner's mockup): a soft banner — round people icon, "Circles" + one line, three people on the right.
  return (
    <LinearGradient colors={['#1B0D3D', '#2A1260', '#160A33']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
      style={{ marginHorizontal: 16, marginBottom: 16, borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: t.colors.glassBorder, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingLeft: 14, paddingRight: 8 }}>
      <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="people" size={26} color={BRAND.purple} />
      </View>
      <View style={{ flex: 1 }}>
        <Txt weight="800" color="#fff" size="xl">{lk('lk.ci.title')}</Txt>
        <Txt size="sm" color="#DDD6FE" numberOfLines={2}>{lk('lk.ci.bannerBody')}</Txt>
      </View>
      <View pointerEvents="none" style={{ flexDirection: 'row', alignItems: 'flex-end', opacity: 0.9 }}>
        <Ionicons name="person" size={24} color="#A78BFA" style={{ marginRight: -6 }} />
        <Ionicons name="person" size={38} color="#C4B5FD" />
        <Ionicons name="person" size={24} color="#A78BFA" style={{ marginLeft: -6 }} />
      </View>
    </LinearGradient>
  )
}

/**
 * 17 Dec (owner's Circle UI): one circle in the list — a white rounded card with the round photo, name + my role
 * ("Owner"), "25 Members | 5 Groups", and a ⋮ menu.
 */
export function CircleListCard({ circle, onPress, onMenu, unread = 0, list = false }: { circle: CircleView; onPress: () => void; onMenu?: () => void; unread?: number; /** 23 Dec (Circle settings → List View): a plain row instead of the glowing card. */ list?: boolean }) {
  const t = useTheme()
  const cm = useCmT()
  const lk = useLkT()
  const members = circle.memberCount === 1 ? lk('lk.ci.member1') : lk('lk.ci.members', { n: circle.memberCount })
  const groups = countLabel(cm, circle.groupCount ?? 0, 'cm.groups1', 'cm.groupsN')
  // 21 Dec (owner's reference): glowing card — round photo, name with role, members | groups, unread badge, ⋮,
  // and the circle's description underneath.
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${circle.name}, ${members}, ${groups}`}
      style={({ pressed }) => [list
        ? { marginHorizontal: 4, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingLeft: 12, paddingRight: 4 }
        : { marginHorizontal: 16, marginBottom: 8, borderRadius: 16, backgroundColor: t.colors.glassCard, borderWidth: 1, borderColor: t.colors.glassBorder, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingLeft: 12, paddingRight: 4, shadowColor: BRAND.violet, shadowOpacity: 0.25, shadowRadius: 8, elevation: 2 }, pressed && { opacity: 0.9 }]}>
      <View style={{ borderRadius: 30, borderWidth: list ? 0 : 1.5, borderColor: 'rgba(168,85,247,0.7)', padding: list ? 0 : 1.5 }}>
        <CommunityAvatar circle={circle} size={list ? 48 : 54} round />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Row gap={8}>
          <Txt weight="700" size="lg" numberOfLines={1} style={{ flexShrink: 1 }}>{circle.name}</Txt>
          {circle.myRole && <RoleChip role={circle.myRole as CommunityRole} />}
        </Row>
        <Row gap={8}>
          <Ionicons name="people-outline" size={14} color={t.colors.textMuted} />
          <Txt size="sm" color={t.colors.textMuted} numberOfLines={1} style={{ flexShrink: 1 }}>{members}</Txt>
          <View style={{ width: 1, height: 14, backgroundColor: t.colors.glassBorder }} />
          <Ionicons name="layers-outline" size={14} color={t.colors.textMuted} />
          <Txt size="sm" color={t.colors.textMuted} numberOfLines={1}>{groups}</Txt>
        </Row>
      </View>
      {unread > 0 && <View style={{ minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: BRAND.violet, alignItems: 'center', justifyContent: 'center' }}><Txt size="xs" weight="800" color="#fff">{unread > 99 ? '99+' : unread}</Txt></View>}
      {onMenu && (
        <Pressable onPress={onMenu} hitSlop={8} accessibilityRole="button" accessibilityLabel={cm('cm.more')} style={{ width: 30, height: 40, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="ellipsis-vertical" size={18} color={t.colors.text} />
        </Pressable>
      )}
    </Pressable>
  )
}

/** 21 Dec (owner's reference): "Start a new circle" — Family / Work / Friends tiles, a big "Create circle" button, invitations. */
export function StartCircle({ onCreate, onInvitations, title = true }: { onCreate: (kind?: 'FAMILY' | 'FRIENDS' | 'OTHER') => void; onInvitations: () => void; title?: boolean }) {
  const t = useTheme()
  const lk = useLkT()
  const tiles: { kind: 'FAMILY' | 'FRIENDS' | 'OTHER'; icon: keyof typeof Ionicons.glyphMap; title: string; sub: string; colors: [string, string] }[] = [
    { kind: 'FAMILY', icon: 'people', title: lk('lk.ci.family'), sub: lk('lk.ci.familySub'), colors: ['#7C3AED', '#A855F7'] },
    { kind: 'OTHER', icon: 'briefcase', title: lk('lk.ci.work'), sub: lk('lk.ci.workSub'), colors: ['#4F46E5', '#6366F1'] },
    { kind: 'FRIENDS', icon: 'people-circle', title: lk('lk.ci.friends'), sub: lk('lk.ci.friendsSub'), colors: ['#DB2777', '#EC4899'] }
  ]
  return (
    <View style={{ paddingHorizontal: 16, gap: 10, paddingTop: 6 }}>
      {title && <Txt size="md" weight="800">{lk('lk.ci.start')}</Txt>}
      <Row gap={10}>
        {tiles.map((x) => (
          <Pressable key={x.title} onPress={() => onCreate(x.kind)} accessibilityRole="button" accessibilityLabel={x.title}
            style={({ pressed }) => [{ flex: 1, alignItems: 'center', gap: 4, paddingVertical: 10, borderRadius: 16, backgroundColor: t.colors.glassCard, borderWidth: 1, borderColor: t.colors.border }, pressed && { opacity: 0.75 }]}>
            <LinearGradient colors={x.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', shadowColor: x.colors[1], shadowOpacity: 0.6, shadowRadius: 8, elevation: 4 }}>
              <Ionicons name={x.icon} size={21} color="#fff" />
            </LinearGradient>
            <Txt weight="800" size="md">{x.title}</Txt>
            <Txt size="xs" muted>{x.sub}</Txt>
          </Pressable>
        ))}
      </Row>
      <Button title={lk('lk.ci.create')} icon="add-circle-outline" onPress={() => onCreate()} />
      <Pressable onPress={onInvitations} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 16, backgroundColor: t.colors.glassCard, borderWidth: 1, borderColor: t.colors.border }, pressed && { opacity: 0.8 }]}>
        <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="link" size={18} color={BRAND.purple} /></View>
        <View style={{ flex: 1 }}><Txt weight="800" size="md">{lk('lk.ci.join')}</Txt><Txt size="sm" muted>{lk('lk.ci.joinBody')}</Txt></View>
        <Ionicons name="chevron-forward" size={20} color={t.colors.textMuted} />
      </Pressable>
    </View>
  )
}

/**
 * 23 Dec (owner's mockup): no circles yet — a round people icon, "No circles yet", one line, then the Family / Work /
 * Friends tiles, Create circle and Circle invitations.
 */
export function CirclesEmpty({ onCreate, onInvitations }: { onCreate: (kind?: 'FAMILY' | 'FRIENDS' | 'OTHER') => void; onInvitations: () => void }) {
  const t = useTheme()
  const lk = useLkT()
  const cm = useCmT()
  return (
    <View style={{ gap: 14, paddingTop: 4 }}>
      <View style={{ alignItems: 'center', paddingHorizontal: 32, gap: 6 }}>
        <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 4 }}>
          <Ionicons name="people" size={40} color={BRAND.purple} />
          <View pointerEvents="none" style={{ position: 'absolute', top: -6, right: -8 }}><Ionicons name="sparkles" size={18} color={BRAND.purple} /></View>
        </View>
        <Txt size="lg" weight="800" style={{ textAlign: 'center' }}>{cm('cm.empty.title')}</Txt>
        <Txt size="sm" muted style={{ textAlign: 'center' }}>{lk('lk.ci.emptyBody')}</Txt>
      </View>
      <StartCircle title={false} onCreate={onCreate} onInvitations={onInvitations} />
    </View>
  )
}

/** 23 Dec (owner's mockup): the floating "+ people" button that creates a circle (when the list isn't empty). */
export function AddCircleFab({ onPress, bottom }: { onPress: () => void; bottom: number }) {
  const cm = useCmT()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={cm('cm.create')} collapsable={false}
      style={({ pressed }) => [{ position: 'absolute', right: 16, bottom, borderRadius: 28, shadowColor: BRAND.violet, shadowOpacity: 0.6, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 8 }, pressed && { opacity: 0.85 }]}>
      <LinearGradient colors={BRAND.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ height: 56, paddingHorizontal: 18, borderRadius: 28, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Ionicons name="add" size={26} color="#fff" />
        <Ionicons name="people" size={22} color="#fff" />
      </LinearGradient>
    </Pressable>
  )
}

/** The round floating "+" that creates a circle. */
export function CreateCircleFab({ onPress, bottom }: { onPress: () => void; bottom: number }) {
  const t = useTheme()
  const cm = useCmT()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={cm('cm.create')}
      style={({ pressed }) => [{ position: 'absolute', right: 18, bottom, width: 62, height: 62, borderRadius: 31, backgroundColor: t.colors.primary, alignItems: 'center', justifyContent: 'center', shadowColor: t.colors.primary, shadowOpacity: 0.45, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 8 }, pressed && { opacity: 0.85 }]}>
      <Ionicons name="add" size={34} color="#fff" />
    </Pressable>
  )
}

/**
 * 17 Dec (tester TC36): a card on the Circles dashboard — the whole cover (3:1), the photo over its edge, name
 * with my role ("Owner"), a line of description, groups · members, and a ⋮ menu.
 */
export function CircleDashboardCard({ circle, onPress, onMenu }: { circle: CircleView; onPress: () => void; onMenu: () => void }) {
  const t = useTheme()
  const cm = useCmT()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={circle.name}
      style={({ pressed }) => [{ marginHorizontal: 16, marginBottom: 14, borderRadius: 20, backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.border, overflow: 'hidden', shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 }, pressed && { opacity: 0.92 }]}>
      <View>
        <CommunityCover circle={circle} />
        <Pressable onPress={onMenu} hitSlop={8} accessibilityRole="button" accessibilityLabel={cm('cm.more')}
          style={{ position: 'absolute', top: 8, right: 8, width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(0,0,0,0.42)', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="ellipsis-vertical" size={18} color="#fff" />
        </Pressable>
      </View>
      <View style={{ paddingHorizontal: 14, paddingBottom: 14 }}>
        <View style={{ marginTop: -28 }}><CommunityAvatar circle={circle} size={58} ring /></View>
        <Row gap={6} style={{ marginTop: 6 }}>
          <Txt size="lg" weight="800" numberOfLines={1} style={{ flexShrink: 1 }}>{circle.name}</Txt>
          {circle.myRole && <RoleChip role={circle.myRole as CommunityRole} small />}
        </Row>
        {!!circle.description && <Txt size="sm" muted numberOfLines={2} style={{ marginTop: 3 }}>{circle.description}</Txt>}
        <Row gap={14} style={{ marginTop: 10 }}>
          <Row gap={5}><Ionicons name="people-outline" size={15} color={t.colors.primary} /><Txt size="sm" weight="600" color={t.colors.textMuted}>{countLabel(cm, circle.memberCount, 'cm.members1', 'cm.membersN')}</Txt></Row>
          <Row gap={5}><Ionicons name="chatbubbles-outline" size={15} color={t.colors.primary} /><Txt size="sm" weight="600" color={t.colors.textMuted}>{countLabel(cm, circle.groupCount ?? 0, 'cm.groups1', 'cm.groupsN')}</Txt></Row>
        </Row>
      </View>
    </Pressable>
  )
}

/** Main list card: cover, photo over the cover's edge, name, short description, groups · members, Open / Join. */
export function CommunityCard({ circle, onPress, actionTitle, onAction, busy }: {
  circle: CircleView; onPress: () => void; actionTitle: string; onAction: () => void; busy?: boolean
}) {
  const t = useTheme()
  const cm = useCmT()
  const [scale] = useState(() => new Animated.Value(1))
  const press = (to: number) => Animated.timing(scale, { toValue: to, duration: 110, easing: Easing.out(Easing.quad), useNativeDriver: true }).start()
  return (
    <Animated.View style={{ transform: [{ scale }], marginHorizontal: 16, marginBottom: 14 }}>
      <Pressable onPress={onPress} onPressIn={() => press(0.98)} onPressOut={() => press(1)} accessibilityRole="button" accessibilityLabel={circle.name}
        style={{ borderRadius: 20, backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.border, overflow: 'hidden', shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 }}>
        <CommunityCover circle={circle} />
        <View style={{ paddingHorizontal: 14, paddingBottom: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', marginTop: -26, gap: 10 }}>
            <CommunityAvatar circle={circle} size={60} ring />
            <View style={{ flex: 1 }} />
            <Pressable onPress={onAction} disabled={busy} accessibilityRole="button" accessibilityLabel={`${actionTitle} ${circle.name}`} hitSlop={6}
              style={({ pressed }) => [{ minWidth: 76, height: 34, paddingHorizontal: 16, borderRadius: 17, backgroundColor: t.colors.primary, alignItems: 'center', justifyContent: 'center', marginBottom: 2 }, pressed && { opacity: 0.8 }]}>
              {busy ? <ActivityIndicator size="small" color={t.colors.primaryText} /> : <Txt size="sm" weight="800" color={t.colors.primaryText}>{actionTitle}</Txt>}
            </Pressable>
          </View>
          <Row gap={6} style={{ marginTop: 8 }}>
            <Txt size="lg" weight="800" numberOfLines={1} style={{ flexShrink: 1 }}>{circle.name}</Txt>
            {circle.myRole && <RoleChip role={circle.myRole as CommunityRole} small />}
          </Row>
          {!!circle.description && <Txt size="sm" muted numberOfLines={2} style={{ marginTop: 3 }}>{circle.description}</Txt>}
          <Row gap={14} style={{ marginTop: 10 }}>
            <Row gap={5}><Ionicons name="chatbubbles-outline" size={15} color={t.colors.primary} /><Txt size="sm" weight="600" color={t.colors.textMuted}>{countLabel(cm, circle.groupCount ?? 0, 'cm.groups1', 'cm.groupsN')}</Txt></Row>
            <Row gap={5}><Ionicons name="people-outline" size={15} color={t.colors.primary} /><Txt size="sm" weight="600" color={t.colors.textMuted}>{countLabel(cm, circle.memberCount, 'cm.members1', 'cm.membersN')}</Txt></Row>
          </Row>
        </View>
      </Pressable>
    </Animated.View>
  )
}

/**
 * 3 Dec (owner): circles are listed like chats and groups — round photo, name, one line of detail — on the
 * normal background, instead of cards with a purple cover strip. `actionTitle` shows a small button (Join for
 * an invitation); without it the whole row opens the circle.
 */
export function CommunityRow({ circle, onPress, actionTitle, onAction, busy }: {
  circle: CircleView; onPress: () => void; actionTitle?: string; onAction?: () => void; busy?: boolean
}) {
  const t = useTheme()
  const cm = useCmT()
  const detail = `${countLabel(cm, circle.groupCount ?? 0, 'cm.groups1', 'cm.groupsN')} · ${countLabel(cm, circle.memberCount, 'cm.members1', 'cm.membersN')}`
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${circle.name}, ${detail}`}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: t.spacing.lg, paddingVertical: 10 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <CommunityAvatar circle={circle} size={54} round />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Row gap={6}>
          <Txt weight="700" numberOfLines={1} style={{ flexShrink: 1, fontSize: 16 }}>{circle.name}</Txt>
          {circle.myRole && <RoleChip role={circle.myRole as CommunityRole} small />}
        </Row>
        <Txt size="sm" muted numberOfLines={1} style={{ marginTop: 2 }}>{circle.description?.trim() ? `${detail} · ${circle.description.trim()}` : detail}</Txt>
      </View>
      {actionTitle && onAction && (
        <Pressable onPress={onAction} disabled={busy} accessibilityRole="button" accessibilityLabel={`${actionTitle} ${circle.name}`} hitSlop={6}
          style={({ pressed }) => [{ minWidth: 64, height: 32, paddingHorizontal: 14, borderRadius: 16, backgroundColor: t.colors.primary, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.8 }]}>
          {busy ? <ActivityIndicator size="small" color={t.colors.primaryText} /> : <Txt size="sm" weight="800" color={t.colors.primaryText}>{actionTitle}</Txt>}
        </Pressable>
      )}
    </Pressable>
  )
}

/** "New circle" as the first/last row of a circle list (dashed round icon, like the home list footer). */
export function NewCircleRow({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: t.spacing.lg, paddingVertical: 10 }, pressed && { opacity: 0.6 }]}>
      <View style={{ width: 54, height: 54, borderRadius: 27, borderWidth: 1.5, borderStyle: 'dashed', borderColor: t.colors.primary, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="add" size={24} color={t.colors.primary} />
      </View>
      <Txt weight="700" color={t.colors.primary}>{label}</Txt>
    </Pressable>
  )
}

/** Loading placeholder with a gentle pulse. */
export function SkeletonCard() {
  const t = useTheme()
  const [pulse] = useState(() => new Animated.Value(0.45))
  useEffect(() => {
    const a = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 650, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0.45, duration: 650, useNativeDriver: true })
    ]))
    a.start()
    return () => a.stop()
  }, [pulse])
  const block = (w: number | `${number}%`, h: number, r = 8) => <View style={{ width: w, height: h, borderRadius: r, backgroundColor: t.colors.surfaceAlt }} />
  return (
    <Animated.View style={{ opacity: pulse, marginHorizontal: 16, marginBottom: 14, borderRadius: 20, backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.border, overflow: 'hidden' }}>
      {block('100%', 92, 0)}
      <View style={{ padding: 14, gap: 8 }}>
        <View style={{ marginTop: -40 }}>{block(60, 60, 18)}</View>
        {block('60%', 18)}
        {block('90%', 12)}
        {block('40%', 12)}
      </View>
    </Animated.View>
  )
}

// ---------------------------------------------------------------- create / edit form

type Picked = { base64: string; uri: string }
export type FormResult = { details: CommunityDetails; avatar: Picked | null; cover: Picked | null }

async function pickImage(onPicked: (src: { uri: string; width: number; height: number }) => void) {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync()
  if (!perm.granted) return
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsEditing: false })
  if (r.canceled || !r.assets?.[0]) return
  const a = r.assets[0]
  onPicked({ uri: a.uri, width: a.width, height: a.height })
}

/**
 * Create (TC-247: name, description, profile image and cover banner are required; category, website, more
 * information and rules are optional — no sector, no verification) or edit (images optional: the current ones stay).
 * Images are cropped on the phone (cover 3:1, photo square) and previewed before anything is uploaded.
 */
type FormProps = {
  visible: boolean
  initial?: CircleView | null
  onClose: () => void
  onSubmit: (r: FormResult) => void
  submitting: boolean
  progress: string | null
}
/** 22 Dec (owner mockup): the icon drawn on each category chip. */
export const CATEGORY_ICON: Record<(typeof CATEGORIES)[number], keyof typeof Ionicons.glyphMap> = {
  TECHNOLOGY: 'laptop-outline', EDUCATION: 'school-outline', BUSINESS: 'briefcase-outline', JOBS: 'bag-handle-outline',
  GOVERNMENT: 'business-outline', HEALTH: 'heart-outline', SPORTS: 'trophy-outline', ARTS: 'color-palette-outline',
  NEIGHBOURHOOD: 'location-outline', FAMILY: 'people-outline', FRIENDS: 'people-circle-outline', OTHER: 'ellipsis-horizontal'
}
const ICON_PAD = { paddingLeft: 44 }
/** An input with its icon inside on the left (New Circle, 22 Dec mockup). */
function WithIcon({ icon, color, top, children }: { icon: keyof typeof Ionicons.glyphMap; color: string; top?: boolean; children: ReactNode }) {
  return (
    <View>
      {children}
      <View pointerEvents="none" style={{ position: 'absolute', left: 14, top: top ? 13 : 0, bottom: top ? undefined : 0, justifyContent: 'center' }}>
        <Ionicons name={icon} size={20} color={color} />
      </View>
    </View>
  )
}

export function CommunityForm(props: FormProps) {
  // A fresh form each time it opens (fields start from `initial`).
  return props.visible ? <FormBody key={props.initial?.id ?? 'new'} {...props} /> : null
}

function FormBody({ visible, initial, onClose, onSubmit, submitting, progress }: FormProps) {
  const t = useTheme()
  const cm = useCmT()
  const tr = useT()
  const u22 = useU1222T()
  const insets = useSafeAreaInsets()
  const editing = !!initial
  const [name, setName] = useState(initial?.name ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [category, setCategory] = useState<string | null>(initial?.category ?? null)
  const [website, setWebsite] = useState(initial?.website ?? '')
  const [info, setInfo] = useState(initial?.info ?? '')
  const [rules, setRules] = useState(initial?.rules ?? '')
  const [avatar, setAvatar] = useState<Picked | null>(null)
  const [cover, setCover] = useState<Picked | null>(null)
  const [crop, setCrop] = useState<{ kind: 'avatar' | 'cover'; src: { uri: string; width: number; height: number } } | null>(null)
  const [tried, setTried] = useState(false)
  const kbRef = useRef<View>(null)
  const kb = useKeyboardInset(kbRef)
  const existingAvatar = useAuthedImage(initial ? `c:${initial.id}:avatar` : null, initial?.avatarUpdatedAt ?? null, () => circlesApi.image(initial!.id, 'avatar'))
  const existingCover = useAuthedImage(initial ? `c:${initial.id}:cover` : null, initial?.coverUpdatedAt ?? null, () => circlesApi.image(initial!.id, 'cover'))


  const problems = formProblems({ name, description, hasAvatar: !!avatar || !!existingAvatar || !!initial?.avatarUpdatedAt, hasCover: !!cover || !!existingCover || !!initial?.coverUpdatedAt, website })
  const show = (p: Parameters<typeof problems.includes>[0]) => tried && problems.includes(p)

  function submit() {
    if (submitting) return
    setTried(true)
    if (problems.length) {
      Alert.alert(cm(editing ? 'cm.editCommunity' : 'cm.new'), problems.map((p) => '• ' + cm(`cm.missing.${p}` as CmKey)).join('\n'))
      return
    }
    onSubmit({ details: { name: name.trim(), description: description.trim(), category: category ?? '', website: website.trim() ? normalizeWebsite(website) : '', info: info.trim(), rules: rules.trim() }, avatar, cover })
  }

  function onCropped(p: CroppedPhoto) {
    const kind = crop?.kind
    setCrop(null)
    if (kind === 'avatar') setAvatar({ base64: p.base64, uri: p.uri })
    else if (kind === 'cover') setCover({ base64: p.base64, uri: p.uri })
  }

  const coverUri = cover?.uri ?? existingCover
  const avatarUri = avatar?.uri ?? existingAvatar
  const [preview, setPreview] = useState<{ uri: string; title: string } | null>(null)
  /**
   * 17 Dec (tester TC32/TC33): tapping the cover or the photo once one is set asks "Show … / Change …" (the
   * picker straight away when there's none yet).
   */
  function imageOptions(kind: 'avatar' | 'cover') {
    const uri = kind === 'cover' ? coverUri : avatarUri
    const change = () => void pickImage((src) => setCrop({ kind, src }))
    if (!uri) { change(); return }
    optionsAlert(cm(kind === 'cover' ? 'cm.cover' : 'cm.photo'), undefined, [
      { text: cm(kind === 'cover' ? 'cm.showCover' : 'cm.showPhoto'), onPress: () => setPreview({ uri, title: cm(kind === 'cover' ? 'cm.cover' : 'cm.photo') }) },
      { text: cm(kind === 'cover' ? 'cm.changeCoverPhoto' : 'cm.changeProfilePhoto'), onPress: change },
      { text: tr('common.cancel'), style: 'cancel' }
    ])
  }
  const input = { backgroundColor: t.colors.surface, borderRadius: 14, borderWidth: 1, borderColor: t.colors.border, color: t.colors.text, paddingHorizontal: 14, fontSize: 15 }
  const label = (k: CmKey, required?: boolean) => (
    <Row gap={6}><Txt size="sm" weight="700" color={t.colors.textMuted}>{cm(k)}</Txt>{required && <Txt size="xs" weight="700" color={t.colors.primary}>• {cm('cm.required')}</Txt>}</Row>
  )
  const err = (k: CmKey) => <Txt size="xs" color={t.colors.danger} style={{ marginTop: 2 }}>{cm(k)}</Txt>

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: t.colors.bg, paddingTop: 8 }}>
        <Row style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
          <IconButton name="close" onPress={onClose} />
          <Txt size="xl" weight="800" style={{ flex: 1, textAlign: 'center' }}>{cm(editing ? 'cm.editCommunity' : 'cm.new')}</Txt>
          <View style={{ width: 40 }} />
        </Row>
        <View ref={kbRef} onLayout={kb.onLayout} style={{ flex: 1, paddingBottom: kb.inset }}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}>
            {/* Cover + photo, previewed exactly as members will see them. */}
            <Pressable onPress={() => imageOptions('cover')} accessibilityRole="button" accessibilityLabel={cm(coverUri ? 'cm.changeCover' : 'cm.addCover')}
              style={{ marginHorizontal: 16, aspectRatio: COVER_ASPECT, borderRadius: 18, overflow: 'hidden', borderWidth: show('cover') ? 2 : 1, borderColor: show('cover') ? t.colors.danger : t.colors.border, borderStyle: coverUri ? 'solid' : 'dashed', backgroundColor: t.colors.surface, alignItems: 'center', justifyContent: 'center' }}>
              {coverUri ? <Image source={{ uri: coverUri }} style={{ position: 'absolute', width: '100%', height: '100%' }} resizeMode="cover" /> : null}
              {/* 21 Dec (tester rows 28-29): with a cover set, nothing is written over it — just a small camera button in the
                  bottom-right corner (its own edit button, like the photo's pencil). The "Add cover" prompt is only for an empty cover. */}
              {coverUri ? (
                <Pressable onPress={() => imageOptions('cover')} accessibilityRole="button" accessibilityLabel={cm('cm.changeCover')} hitSlop={8}
                  style={{ position: 'absolute', right: 10, bottom: 10, width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(0,0,0,0.55)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)', alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="camera" size={17} color="#fff" />
                </Pressable>
              ) : (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6 }}>
                  <Ionicons name="image-outline" size={18} color={t.colors.primary} />
                  <Txt size="sm" weight="700" color={t.colors.primary}>{cm('cm.addCover')}</Txt>
                </View>
              )}
            </Pressable>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', marginTop: -34, paddingHorizontal: 28, gap: 12 }}>
              <Pressable onPress={() => imageOptions('avatar')} accessibilityRole="button" accessibilityLabel={cm(avatarUri ? 'cm.changePhoto' : 'cm.addPhoto')}
                style={{ width: 84, height: 84, borderRadius: 26, borderWidth: 3, borderColor: show('avatar') ? t.colors.danger : t.colors.bg, backgroundColor: t.colors.surfaceAlt, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
                {avatarUri ? <Image source={{ uri: avatarUri }} style={{ width: '100%', height: '100%' }} /> : <Ionicons name="camera" size={28} color={t.colors.primary} />}
                <View style={{ position: 'absolute', right: 4, bottom: 4, width: 24, height: 24, borderRadius: 12, backgroundColor: t.colors.primary, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="pencil" size={12} color="#fff" />
                </View>
              </Pressable>
              <View style={{ flex: 1, paddingBottom: 6 }}>
                {/* 3 Dec (owner): optional now — only the name is required. 22 Dec (mockup): with the recommended size. */}
                <Txt size="sm" weight="700">{cm('cm.photo')} ({cm('cm.optional')})</Txt>
                <Txt size="xs" muted>{u22('u22.circle.photoSize')}</Txt>
              </View>
            </View>
            {show('avatar') && <View style={{ paddingHorizontal: 28 }}>{err('cm.missing.avatar')}</View>}
            {show('cover') && <View style={{ paddingHorizontal: 28 }}>{err('cm.missing.cover')}</View>}

            <View style={{ paddingHorizontal: 16, gap: 16, marginTop: 18 }}>
              <View style={{ gap: 6 }}>
                {label('cm.name', true)}
                <WithIcon icon="people-outline" color={t.colors.textMuted}>
                  <TextInput value={name} onChangeText={setName} maxLength={NAME_MAX} placeholder={cm('cm.namePh')} placeholderTextColor={t.colors.textFaint} style={[input, ICON_PAD, { height: 50 }, show('name') && { borderColor: t.colors.danger }]} />
                </WithIcon>
                {show('name') && err('cm.missing.name')}
              </View>
              <View style={{ gap: 6 }}>
                {label('cm.description')}
                <WithIcon icon="document-text-outline" color={t.colors.textMuted} top>
                  <TextInput value={description} onChangeText={setDescription} maxLength={DESCRIPTION_MAX} multiline placeholder={cm('cm.descriptionPh')} placeholderTextColor={t.colors.textFaint}
                    style={[input, ICON_PAD, { minHeight: 90, paddingTop: 12, textAlignVertical: 'top' }, show('description') && { borderColor: t.colors.danger }]} />
                </WithIcon>
                <Txt size="xs" faint style={{ alignSelf: 'flex-end' }}>{description.length} / {DESCRIPTION_MAX}</Txt>
                {show('description') && err('cm.missing.description')}
              </View>
              <View style={{ gap: 8 }}>
                {label('cm.category')}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {/* 22 Dec (owner mockup): each category with its icon; the chosen one outlined and glowing. */}
                  {CATEGORIES.map((c) => {
                    const on = category === c
                    return (
                      <Pressable key={c} onPress={() => setCategory(on ? null : c)} accessibilityRole="button" accessibilityState={{ selected: on }}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 13, height: 38, borderRadius: 19, backgroundColor: on ? t.colors.accentSoft : t.colors.surface, borderWidth: on ? 1.5 : 1, borderColor: on ? t.colors.primary : t.colors.border, ...(on ? { shadowColor: t.colors.primary, shadowOpacity: 0.6, shadowRadius: 8, shadowOffset: { width: 0, height: 0 }, elevation: 4 } : {}) }}>
                        <Ionicons name={CATEGORY_ICON[c]} size={16} color={on ? t.colors.text : t.colors.textMuted} />
                        <Txt size="sm" weight="600" color={on ? t.colors.text : t.colors.textMuted}>{cm(`cm.cat.${c}` as CmKey)}</Txt>
                      </Pressable>
                    )
                  })}
                </View>
              </View>
              <View style={{ gap: 6 }}>
                {label('cm.website')}
                <WithIcon icon="link-outline" color={t.colors.textMuted}>
                  <TextInput value={website} onChangeText={setWebsite} autoCapitalize="none" autoCorrect={false} keyboardType="url" maxLength={200} placeholder={cm('cm.websitePh')} placeholderTextColor={t.colors.textFaint}
                    style={[input, ICON_PAD, { height: 50 }, show('website') && { borderColor: t.colors.danger }]} />
                </WithIcon>
                {show('website') && err('cm.missing.website')}
              </View>
              <View style={{ gap: 6 }}>
                {label('cm.info')}
                <WithIcon icon="information-circle-outline" color={t.colors.textMuted} top>
                  <TextInput value={info} onChangeText={setInfo} maxLength={INFO_MAX} multiline placeholder={cm('cm.infoPh')} placeholderTextColor={t.colors.textFaint} style={[input, ICON_PAD, { minHeight: 70, paddingTop: 12, textAlignVertical: 'top' }]} />
                </WithIcon>
              </View>
              <View style={{ gap: 6 }}>
                {label('cm.rules')}
                <TextInput value={rules} onChangeText={setRules} maxLength={RULES_MAX} multiline placeholder={cm('cm.rulesPh')} placeholderTextColor={t.colors.textFaint} style={[input, { minHeight: 70, paddingTop: 12, textAlignVertical: 'top' }]} />
              </View>
            </View>
          </ScrollView>
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 10, paddingBottom: insets.bottom + 12, backgroundColor: t.colors.bg, borderTopWidth: 1, borderTopColor: t.colors.border, gap: 6 }}>
            {!!progress && <Txt size="sm" weight="600" color={t.colors.primary} style={{ textAlign: 'center' }}>{progress}</Txt>}
            <Button title={cm(editing ? 'cm.save' : 'cm.createBtn')} variant="gradient" icon={editing ? undefined : 'person-add-outline'} onPress={submit} loading={submitting} />
          </View>
        </View>
      </View>
      <ImagePreview uri={preview?.uri ?? null} title={preview?.title} onClose={() => setPreview(null)} />
      <PhotoCropper source={crop?.src ?? null} aspect={crop?.kind === 'cover' ? 3 : 1} outputWidth={crop?.kind === 'cover' ? 1200 : 640}
        title={crop?.kind === 'cover' ? cm('cm.cropCover') : cm('cm.cropPhoto')} hint={cm('cm.cropCoverHint')}
        onCancel={() => setCrop(null)} onDone={onCropped} />
    </Modal>
  )
}

/**
 * Upload the picked images for a community (after create, or on edit), reporting progress as text.
 * Returns the kinds that failed (the community itself is already saved).
 */
export async function uploadCommunityImages(circleId: string, r: Pick<FormResult, 'avatar' | 'cover'>, onProgress: (text: string | null) => void, cm: ReturnType<typeof useCmT>): Promise<('avatar' | 'cover')[]> {
  const failed: ('avatar' | 'cover')[] = []
  for (const kind of ['avatar', 'cover'] as const) {
    const img = kind === 'avatar' ? r.avatar : r.cover
    if (!img) continue
    try {
      const bytes = base64ToBytes(img.base64)
      const at = await circlesApi.setImage(circleId, kind, bytes, 'image/jpeg', (f) => onProgress(cm(kind === 'avatar' ? 'cm.uploadingPhoto' : 'cm.uploadingCover', { p: Math.round(f * 100) })))
      primeAuthedImage(`c:${circleId}:${kind}`, at, `data:image/jpeg;base64,${img.base64}`)
    } catch { failed.push(kind) }
  }
  onProgress(null)
  return failed
}

export function failAlert(cm: ReturnType<typeof useCmT>, e: unknown) { Alert.alert(cm('cm.failed'), errorMessage(e)) }
