import { View, Pressable } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row, Card, Divider, SettingTile } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { privacyApi } from '../../modules/privacy'
import type { BasePolicy } from '../../modules/types'
import { useT, type StringKey } from '../../core/i18n'
import { usePxT } from '../../core/i18n/extra/privacyx'
import { useParT } from '../../core/i18n/extra/parity'
import { useMe } from '../../hooks/useMe'
import { useR8T } from '../../core/i18n/extra/round8chat'
import { useChatPrefs, disappearLabel } from '../chat/chatPrefs'
import { useR8T as useR8MoreT } from '../../core/i18n/extra/round8more'
import { useR8Prefs } from '../security/r8Prefs'
import { useGuardT } from '../../core/i18n/extra/guard1204'
import { useTimer1212T, type Timer1212Key } from '../../core/i18n/extra/timer1212'
import { usePrivacy1215T } from '../../core/i18n/extra/privacy1215'
import { timerSummary, clockOffset } from './timerRuleModel'

export interface PrivacyRow { key: string; icon: keyof typeof Ionicons.glyphMap; label: string; value?: string; hint?: string; color: string; route: string }

const BASE_KEY: Record<BasePolicy, StringKey> = { EVERYONE: 'privacy.photo.everyone', CONTACTS_ONLY: 'privacy.base.contactsOnly', SELECTED_PEOPLE_ONLY: 'privacy.base.selected', NOBODY: 'privacy.base.nobody' }

/**
 * 15 Dec (owner): Privacy & Contact Control was one list of 16 rows. Now 6 categories:
 *   Chats · Groups · App lock · Two-step verification · Blocked contacts · Link preview
 * Chats = who can call / Calls / who can message / profile photo / restrict people / time rules / quiet hours /
 * last seen (+ "More": about, phone number, default timer, chat lock). Groups = who can add me, last seen & online
 * (shown in groups too), quiet hours. Every row opens the same screen as before.
 */
export function usePrivacyRows() {
  const t = useTheme()
  const tr = useT()
  const tr12 = useTimer1212T()
  const px = usePxT()
  const par = useParT()
  const g = useGuardT()
  const p15 = usePrivacy1215T()
  const me = useMe()
  const r8 = useR8T()
  const r8m = useR8MoreT()
  const { data: p } = useQuery({ queryKey: ['policy'], queryFn: privacyApi.policy })
  const defaultTimer = useChatPrefs((s) => s.defaultTimer ?? 0)
  const linkPreviews = useChatPrefs((s) => s.linkPreviews !== false)
  const appLock = useR8Prefs((s) => s.appLock)
  const hasSecret = useR8Prefs((s) => s.hasSecret)
  const silence = useR8Prefs((s) => s.silenceUnknown)
  const baseLabel = (b: BasePolicy) => tr(BASE_KEY[b])

  const quiet: PrivacyRow = { key: 'quiet', icon: 'moon', label: tr('privacy.quietHours'), value: p?.quietHoursEnabled ? tr('common.on') : p?.dndEnabled ? tr('privacy.dnd') : tr('common.off'), color: FEATURE.circles, route: '/privacy/quiet-hours' }
  const lastSeen: PrivacyRow = { key: 'presence', icon: 'eye-outline', label: px('px.presenceTitle'), color: '#22D3EE', route: '/privacy/presence' }

  const chats: PrivacyRow[] = [
    // 21 Dec (tester row 19): "Who can call me?" is only inside Calls (the next row), not listed twice.
    { key: 'calls', icon: 'notifications-off', label: r8m('r8.sil.title'), value: silence ? r8m('r8.sil.label') : undefined, color: FEATURE.calls, route: '/privacy/calls' },
    { key: 'message', icon: 'chatbubble', label: tr('privacy.whoCanMessage'), value: p ? baseLabel(p.messageBase) : undefined, color: FEATURE.chats, route: '/privacy/message' },
    // 3 Dec (phone): show the current choice like the other rows.
    { key: 'photo', icon: 'image', label: tr('privacy.whoSeesPhoto'), value: tr(me.data?.photoVisibility === 'NOBODY' ? 'privacy.photo.nobody' : me.data?.photoVisibility === 'CONTACTS' ? 'privacy.photo.contacts' : 'privacy.photo.everyone'), color: FEATURE.share, route: '/privacy/profile-photo' },
    { key: 'people', icon: 'people', label: tr('privacy.people'), color: FEATURE.exi, route: '/privacy/people' },
    // 12 Dec: Timer Rules are start/end periods now - show whether one is in force or coming up.
    { key: 'time', icon: 'time', label: tr('privacy.timeRules'), value: tr12(`tr12.status.${timerSummary(p?.timerRules ?? [], Date.now() + clockOffset(p?.serverTime, Date.now()))}` as Timer1212Key), color: FEATURE.share, route: '/privacy/time-rules' },
    quiet,
    lastSeen
  ]
  const chatsMore: PrivacyRow[] = [
    { key: 'about', icon: 'information-circle', label: par('par.priv.about'), value: par(`par.vis.${me.data?.aboutVisibility ?? 'EVERYONE'}` as const), color: '#0EA5E9', route: '/privacy/visibility?kind=about' },
    // 4 Dec (EXI-SIP Privacy Guard): who sees my phone number.
    { key: 'phone', icon: 'call-outline', label: g('pv.phone'), value: par(`par.vis.${me.data?.phoneVisibility ?? 'EVERYONE'}` as const), color: '#16A34A', route: '/privacy/visibility?kind=phone' },
    { key: 'timer', icon: 'timer', label: r8('r8.dt.title'), value: disappearLabel(defaultTimer), color: '#F59E0B', route: '/privacy/default-timer' },
    { key: 'chatlock', icon: 'lock-closed', label: r8m('r8.cl.title'), value: hasSecret ? r8m('r8.cl.secret') : undefined, color: '#475569', route: '/privacy/chat-lock' }
  ]
  const groups: PrivacyRow[] = [
    { key: 'groupAdd', icon: 'people-circle', label: p15('pv15.whoCanAdd'), value: par(`par.vis.${me.data?.groupAddVisibility ?? 'EVERYONE'}` as const), color: '#8B5CF6', route: '/privacy/visibility?kind=groups' },
    lastSeen,
    quiet
  ]
  const categories: PrivacyRow[] = [
    { key: 'chats', icon: 'chatbubbles', label: p15('pv15.chats'), hint: p15('pv15.chatsHint'), color: FEATURE.chats, route: '/privacy/section?cat=chats' },
    { key: 'groups', icon: 'people', label: p15('pv15.groups'), hint: p15('pv15.groupsHint'), color: '#8B5CF6', route: '/privacy/section?cat=groups' },
    { key: 'applock', icon: 'finger-print', label: p15('pv15.appLock'), value: r8m(appLock === 'off' ? 'r8.al.off' : appLock === 'immediately' ? 'r8.al.immediately' : appLock === '1m' ? 'r8.al.1m' : 'r8.al.30m'), color: '#6366F1', route: '/privacy/app-lock' },
    { key: 'twostep', icon: 'key', label: p15('pv15.twoStep'), value: par(me.data?.twoStepEnabled ? 'par.2sv.on' : 'par.2sv.off'), color: '#10B981', route: '/settings/two-step' },
    { key: 'blocked', icon: 'ban', label: p15('pv15.blocked'), color: t.colors.danger, route: '/privacy/blocked' },
    { key: 'links', icon: 'link', label: p15('pv15.linkPreview'), value: linkPreviews ? tr('common.on') : tr('common.off'), color: '#14B8A6', route: '/privacy/link-previews' }
  ]
  return { categories, chats, chatsMore, groups }
}

export function PrivacyRowsCard({ rows }: { rows: PrivacyRow[] }) {
  const t = useTheme()
  const router = useRouter()
  return (
    <Card style={{ padding: 0, overflow: 'hidden' }}>
      {rows.map((r, i) => (
        <View key={r.key} collapsable={false}>
          {i > 0 && <Divider />}
          {/* 29 Dec (crash reports 1.1.29 on opening Quiet hours & DND): the tapped row gains a background while pressed;
              collapsable={false} keeps it one real view either way, so nothing under it is moved. */}
          <Pressable collapsable={false} onPress={() => router.push(r.route as never)} accessibilityRole="button" accessibilityLabel={r.value ? `${r.label}, ${r.value}` : r.label}
            style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
            <Row>
              <SettingTile icon={r.icon} size={38} iconSize={19} />
              <View collapsable={false} style={{ flex: 1, marginLeft: 12 }}>
                <Txt weight="600">{r.label}</Txt>
                {!!r.hint && <Txt size="xs" muted numberOfLines={2}>{r.hint}</Txt>}
              </View>
              {!!r.value && <Txt size="sm" muted style={{ marginLeft: 8 }}>{r.value}</Txt>}
              <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
            </Row>
          </Pressable>
        </View>
      ))}
    </Card>
  )
}
