import { useState } from 'react'
import { View, ScrollView, Switch, Platform, Linking, Pressable } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { useNotifUiT, type NotifUiKey } from '../../core/i18n/extra/notifUi'
import { notificationsApi } from '../../modules/notifications'
import { CHANNELS } from '../../core/push/push'
import { applyPreviewSetting } from '../../features/chat/notifier'
import { contentOf, serverLevel, NOTIF_CONTENTS, type NotifContent } from '../../features/chat/notifGroupModel'
import { useNotif1211T } from '../../core/i18n/extra/notif1211'
import { isNotifCategory, type NotifCategory } from '../../features/notifications/notifStyle'
import { SOUNDS, SoundRow, NavRow, InsetDivider, IconTile, CATEGORY_ICON, openChannelSettings } from '../../features/notifications/NotifParts'

/** Which chat sound / Android channel belongs to a category (others use the phone's app-level settings). */
const SOUND_OF: Partial<Record<NotifCategory, typeof SOUNDS[number]['key']>> = { messages: 'personal', groups: 'group', circles: 'community' }
const CHANNEL_OF: Partial<Record<NotifCategory, string>> = { status: CHANNELS.default, security: CHANNELS.default, reminders: CHANNELS.default, calls: CHANNELS.calls }

/**
 * Settings → Notifications → one category. "Allow notifications" is the account's server-side preference
 * (the server stops sending that kind of push); sounds / Android options are per phone.
 */
export default function NotificationCategory() {
  const t = useTheme()
  const nu = useNotifUiT()
  const router = useRouter()
  const qc = useQueryClient()
  const { cat: raw } = useLocalSearchParams<{ cat?: string }>()
  const cat: NotifCategory = isNotifCategory(raw) ? raw : 'messages'
  const prefs = useQuery({ queryKey: ['notifPrefs'], queryFn: notificationsApi.preferences })
  const [err, setErr] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const n12 = useNotif1211T()
  const content = useAppPrefs((s) => contentOf(s))
  const setContent = useAppPrefs((s) => s.setNotificationContent)
  // 11 Dec (owner: "user should configure"): name and message / name only / nothing. Saved on this phone (the app
  // writes its own notifications) and on the server (it decides whether its closed-app push may carry the chat name).
  async function chooseContent(v: NotifContent) {
    setContent(v)
    void applyPreviewSetting(v)
    try { await notificationsApi.update({ previewLevel: serverLevel(v) }) } catch { setErr(nu('nu.saveFailed')) }
  }
  const on = prefs.data?.[cat] ?? true

  async function setAllowed(v: boolean) {
    setErr(null)
    setSaving(true)
    // Show the change at once; put it back if the server didn't take it.
    qc.setQueryData(['notifPrefs'], (old: Record<string, boolean> | undefined) => ({ ...(old ?? {}), [cat]: v }))
    try { await notificationsApi.update({ [cat]: v }) } catch { setErr(nu('nu.saveFailed')) } finally {
      setSaving(false)
      void qc.invalidateQueries({ queryKey: ['notifPrefs'] })
    }
  }

  const sound = SOUND_OF[cat] ? SOUNDS.find((s) => s.key === SOUND_OF[cat]) : undefined
  const channel = sound?.channel ?? CHANNEL_OF[cat]
  return (
    <Screen>
      <Header title={nu(`nu.cat.${cat}` as NotifUiKey)} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, paddingTop: 4, gap: t.spacing.md, paddingBottom: 40 }}>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <Row gap={14} style={{ paddingHorizontal: 14, paddingVertical: 12 }}>
            <IconTile name={CATEGORY_ICON[cat]} />
            <View style={{ flex: 1 }}>
              <Txt weight="700" size="lg">{nu('nu.allow')}</Txt>
              <Txt size="sm" muted>{nu(`nu.cat.${cat}.sub` as NotifUiKey)}</Txt>
            </View>
            <Switch accessibilityLabel={nu('nu.allow')} value={on} disabled={saving || prefs.isLoading} onValueChange={(v) => void setAllowed(v)} trackColor={{ true: t.colors.primary }} />
          </Row>
          {(cat === 'messages' || cat === 'groups') && (
            <>
              <InsetDivider />
              <Txt weight="700" style={{ paddingHorizontal: 14, paddingTop: 12 }}>{n12('n12.show')}</Txt>
              {NOTIF_CONTENTS.map((v) => (
                <Pressable key={v} onPress={() => void chooseContent(v)} accessibilityRole="radio" accessibilityState={{ checked: content === v }}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 }}>
                  <Ionicons name={content === v ? 'radio-button-on' : 'radio-button-off'} size={22} color={content === v ? t.colors.primary : t.colors.textMuted} />
                  <View style={{ flex: 1 }}>
                    <Txt weight="600">{n12(`n12.${v}`)}</Txt>
                    <Txt size="sm" muted>{n12(`n12.${v}.sub`)}</Txt>
                  </View>
                </Pressable>
              ))}
              <Txt size="xs" muted style={{ paddingHorizontal: 14, paddingBottom: 12 }}>{n12('n12.closedNote')}</Txt>
            </>
          )}
          {cat === 'calls' && (
            <>
              <InsetDivider />
              <NavRow icon="musical-notes-outline" title={nu('nu.ringtone')} onPress={() => router.push('/settings/notification-tone' as never)} />
            </>
          )}
        </Card>
        {err && <Txt size="sm" color={t.colors.danger}>{err}</Txt>}
        {cat === 'security' && <Txt size="xs" muted style={{ marginHorizontal: 4 }}>{nu('nu.securityNote')}</Txt>}

        {sound && (
          <>
            <Txt weight="700" muted style={{ marginTop: 8, marginLeft: 4 }}>{nu('nu.sound')}</Txt>
            <Card style={{ padding: 0, overflow: 'hidden' }}><SoundRow s={sound} /></Card>
          </>
        )}

        {Platform.OS === 'android' && (
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            <NavRow icon="settings-outline" title={nu('nu.system')} sub={nu('nu.systemHint')} onPress={() => { if (channel) void openChannelSettings(channel); else void Linking.openSettings() }} />
          </Card>
        )}
        {Platform.OS !== 'android' && (
          <Row gap={8} style={{ marginHorizontal: 4 }}>
            <Ionicons name="settings-outline" size={16} color={t.colors.textMuted} />
            <Txt size="sm" muted style={{ flex: 1 }}>{nu('nu.systemHint')}</Txt>
          </Row>
        )}
      </ScrollView>
    </Screen>
  )
}
