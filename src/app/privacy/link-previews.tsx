import { ScrollView, Switch, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Header } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useR8T } from '../../core/i18n/extra/round8chat'
import { useU1222T } from '../../core/i18n/extra/ui1222'
import { useChatPrefs } from '../../features/chat/chatPrefs'

/**
 * Privacy → Link previews. 22 Dec (owner mockup): the switch, what it does, an example of a preview, and what
 * turning it off means. When off, no preview is built (and the link isn't visited) for links you send, and
 * previews aren't shown for links you get.
 */
export default function LinkPreviews() {
  const t = useTheme()
  const r8 = useR8T()
  const u = useU1222T()
  const router = useRouter()
  const on = useChatPrefs((s) => s.linkPreviews !== false)
  const setOn = useChatPrefs((s) => s.setLinkPreviews)
  return (
    <Screen>
      <Header title={r8('r8.lp.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.lg, paddingBottom: 40 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, height: 64, borderRadius: 18, backgroundColor: t.colors.surface, borderWidth: 1.5, borderColor: t.colors.primary }}>
          <Ionicons name="link-outline" size={24} color={t.colors.primary} />
          <Txt weight="700" style={{ flex: 1 }}>{r8('r8.lp.title')}</Txt>
          <Switch value={on} onValueChange={setOn} trackColor={{ true: t.colors.primary }} accessibilityLabel={r8('r8.lp.toggle')} />
        </View>
        <Txt muted style={{ paddingHorizontal: 4 }}>{u('u22.lp.onHint')}</Txt>
        {/* An example of what a preview looks like (not a real site). */}
        <View accessibilityLabel={u('u22.lp.example')} style={{ padding: 14, borderRadius: 18, backgroundColor: t.colors.surface, opacity: on ? 1 : 0.5 }}>
          <View style={{ flexDirection: 'row', gap: 14, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: t.colors.glassBorder, backgroundColor: t.colors.accentSoft }}>
            <View style={{ width: 96, height: 72, borderRadius: 10, backgroundColor: t.colors.primary, opacity: 0.85, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="image" size={36} color="rgba(255,255,255,0.9)" />
            </View>
            <View style={{ flex: 1, gap: 3, justifyContent: 'center' }}>
              <Txt weight="800">{u('u22.lp.exTitle')}</Txt>
              <Txt size="sm" muted numberOfLines={2}>{u('u22.lp.exDesc')}</Txt>
              <Txt size="xs" faint>www.example.com</Txt>
            </View>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 12, padding: 16, borderRadius: 18, backgroundColor: t.colors.accentSoft, borderWidth: 1, borderColor: t.colors.glassBorder }}>
          <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: t.colors.primary, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="information" size={18} color="#fff" />
          </View>
          <Txt style={{ flex: 1 }}>{r8('r8.lp.hint')}</Txt>
        </View>
      </ScrollView>
    </Screen>
  )
}
