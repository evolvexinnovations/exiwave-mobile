import { View, ScrollView, Pressable, Switch, Platform } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Divider } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { useT } from '../../core/i18n'
import { useNotifUiT } from '../../core/i18n/extra/notifUi'
import { SOUNDS, SoundRow, RingtoneCard, playFile, SectionTitle } from '../../features/notifications/NotifParts'

/** Settings → Notifications → Notification tone: chat sounds, in-chat tones and the call ringtone (moved from the old single page). */
export default function NotificationTone() {
  const t = useTheme()
  const tr = useT()
  const nu = useNotifUiT()
  const router = useRouter()
  const chatTones = useAppPrefs((st) => st.chatTones)
  const setChatTones = useAppPrefs((st) => st.setChatTones)
  return (
    <Screen>
      <Header title={nu('nu.tone')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, paddingTop: 4, gap: t.spacing.md, paddingBottom: 40 }}>
        <SectionTitle text={tr('notif.sounds')} />
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {SOUNDS.map((s, i) => (
            <View key={s.key}>
              {i > 0 && <Divider />}
              <SoundRow s={s} />
            </View>
          ))}
        </Card>
        <Txt size="xs" muted>{tr('notif.legend')}</Txt>

        {/* In-chat conversation tones (send "pop" / receive "ding"), like WhatsApp */}
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <Row style={{ padding: t.spacing.md }} gap={10}>
            <Ionicons name="musical-notes-outline" size={20} color={t.colors.textMuted} />
            <View style={{ flex: 1 }}><Txt weight="600">{tr('notif.chatTones')}</Txt><Txt size="sm" muted>{tr('notif.chatTonesHint')}</Txt></View>
            <Pressable onPress={() => playFile(require('../../../assets/sounds/sent.wav'))} hitSlop={8}><Ionicons name="arrow-up-circle-outline" size={26} color={FEATURE.chats} /></Pressable>
            <Pressable onPress={() => playFile(require('../../../assets/sounds/received.wav'))} hitSlop={8}><Ionicons name="arrow-down-circle-outline" size={26} color={FEATURE.chats} /></Pressable>
            <Switch accessibilityLabel={tr('notif.chatTones')} value={chatTones} onValueChange={setChatTones} trackColor={{ true: t.colors.primary }} />
          </Row>
        </Card>

        {Platform.OS !== 'web' && <RingtoneCard />}
      </ScrollView>
    </Screen>
  )
}
