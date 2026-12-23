import { useState } from 'react'
import { View, ScrollView, Pressable, Platform } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Card, Header } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { useT } from '../../core/i18n'
import { useNotifUiT, type NotifUiKey } from '../../core/i18n/extra/notifUi'
import { notificationsApi } from '../../modules/notifications'
import { applyNotifStyle } from '../../core/push/push'
import { setUnreadBadge } from '../../features/chat/notifier'
import { useMessageStore } from '../../features/chat/messageStore'
import { NOTIF_CATEGORIES, type NotifStyle } from '../../features/notifications/notifStyle'
import { NavRow, SwitchRow, InsetDivider, SectionTitle, PushStatusCard, CallsCheck, CATEGORY_ICON } from '../../features/notifications/NotifParts'


/**
 * Settings → Notifications (2 Dec layout): Notification Preferences (tone, vibration, pop-up, lock screen,
 * badge) and Notification Categories (each opens its own page). Troubleshooting is folded at the bottom.
 */
export default function NotificationSettings() {
  const t = useTheme()
  const tr = useT()
  const nu = useNotifUiT()
  const router = useRouter()
  const style = useAppPrefs((s) => s.notifStyle)
  const setStyle = useAppPrefs((s) => s.setNotifStyle)
  const prefs = useQuery({ queryKey: ['notifPrefs'], queryFn: notificationsApi.preferences })
  const [trouble, setTrouble] = useState(false)

  function change(patch: Partial<NotifStyle>) {
    setStyle(patch)
    void applyNotifStyle(useAppPrefs.getState().notifStyle)
    // Badge on/off takes effect on the launcher icon straight away.
    if ('badge' in patch) setUnreadBadge(useMessageStore.getState().unreadTotal())
  }

  return (
    <Screen>
      <Header title={tr('notif.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, paddingTop: 4, gap: t.spacing.md, paddingBottom: 40 }}>
        <SectionTitle text={nu('nu.prefs')} />
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <NavRow icon="notifications-outline" title={nu('nu.tone')} sub={nu('nu.toneDefault')} onPress={() => router.push('/settings/notification-tone' as never)} />
          <InsetDivider />
          <SwitchRow icon="phone-portrait-outline" title={nu('nu.vibration')} value={style.vibrate} onChange={(v) => change({ vibrate: v })} />
          <InsetDivider />
          <SwitchRow icon="chatbubble-ellipses-outline" title={nu('nu.popup')} value={style.popup} onChange={(v) => change({ popup: v })} />
          <InsetDivider />
          <SwitchRow icon="lock-closed-outline" title={nu('nu.lock')} value={style.lockScreen} onChange={(v) => change({ lockScreen: v })} />
          <InsetDivider />
          <SwitchRow icon="apps-outline" title={nu('nu.badge')} sub={nu('nu.badgeHint')} value={style.badge} onChange={(v) => change({ badge: v })} />
        </Card>
        <Txt size="xs" faint style={{ marginHorizontal: 4 }}>{nu('nu.styleNote')}</Txt>

        <SectionTitle text={nu('nu.cats')} />
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {NOTIF_CATEGORIES.map((c, i) => {
            const off = prefs.data?.[c] === false
            const sub = nu(`nu.cat.${c}.sub` as NotifUiKey) + (off ? ` · ${nu('nu.off')}` : '')
            return (
              <View key={c}>
                {i > 0 && <InsetDivider />}
                <NavRow icon={CATEGORY_ICON[c]} title={nu(`nu.cat.${c}` as NotifUiKey)} sub={sub} onPress={() => router.push({ pathname: '/settings/notification-category', params: { cat: c } } as never)} />
              </View>
            )
          })}
        </Card>

        <Pressable onPress={() => setTrouble((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: trouble }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, marginHorizontal: 4 }}>
          <Ionicons name="help-circle-outline" size={18} color={t.colors.primary} />
          <Txt weight="600" color={t.colors.primary} style={{ flex: 1 }}>{nu('nu.trouble')}</Txt>
          <Ionicons name={trouble ? 'chevron-up' : 'chevron-down'} size={18} color={t.colors.primary} />
        </Pressable>
        {trouble && (
          <>
            <PushStatusCard />
            {Platform.OS === 'android' && <CallsCheck />}
            <Txt faint size="xs" style={{ textAlign: 'center', paddingHorizontal: 12 }}>{tr('notif.footer')}</Txt>
          </>
        )}
      </ScrollView>
    </Screen>
  )
}
