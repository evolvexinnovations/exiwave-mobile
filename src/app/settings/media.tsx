import { View, ScrollView, Switch, Pressable } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Header, Card, Divider, Row } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useMediaPrefs, type MediaKind } from '../../features/chat/mediaPrefs'
import { useParT, type ParKey } from '../../core/i18n/extra/parity'

const KINDS: { k: MediaKind; label: ParKey }[] = [{ k: 'photos', label: 'par.ad.photos' }, { k: 'videos', label: 'par.ad.videos' }, { k: 'docs', label: 'par.ad.docs' }]

/** Settings → Media and chats: auto-download on Wi-Fi / mobile data and photo upload quality. */
export default function MediaSettings() {
  const t = useTheme()
  const par = useParT()
  const router = useRouter()
  const p = useMediaPrefs()
  const section = (title: string) => <Txt weight="700" muted size="sm" style={{ marginTop: 8 }}>{title.toUpperCase()}</Txt>
  const rules = (net: 'wifi' | 'cellular') => (
    <Card style={{ padding: 0, overflow: 'hidden' }}>
      {KINDS.map((x, i) => (
        <View key={x.k}>
          {i > 0 && <Divider />}
          <Row style={{ padding: t.spacing.md }}>
            <Txt weight="600" style={{ flex: 1 }}>{par(x.label)}</Txt>
            <Switch value={p[net][x.k]} onValueChange={(v) => p.setRule(net, x.k, v)} trackColor={{ true: t.colors.primary }} accessibilityLabel={`${par(net === 'wifi' ? 'par.ad.wifi' : 'par.ad.mobile')} ${par(x.label)}`} />
          </Row>
        </View>
      ))}
    </Card>
  )
  const choice = <T extends string>(items: { k: T; label: ParKey }[], value: T, set: (v: T) => void) => (
    <Card style={{ padding: 0, overflow: 'hidden' }}>
      {items.map((x, i) => (
        <View key={x.k}>
          {i > 0 && <Divider />}
          <Pressable onPress={() => set(x.k)} accessibilityRole="radio" accessibilityState={{ checked: value === x.k }} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
            <Row>
              <Txt weight="600" style={{ flex: 1 }}>{par(x.label)}</Txt>
              <Ionicons name={value === x.k ? 'radio-button-on' : 'radio-button-off'} size={22} color={value === x.k ? t.colors.primary : t.colors.textFaint} />
            </Row>
          </Pressable>
        </View>
      ))}
    </Card>
  )
  return (
    <Screen>
      <Header title={par('par.ad.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md, paddingBottom: 40 }}>
        {section(par('par.ad.wifi'))}
        {rules('wifi')}
        {section(par('par.ad.mobile'))}
        {rules('cellular')}
        <Txt size="xs" muted>{par('par.ad.hint')}</Txt>
        {section(par('par.media.quality'))}
        {choice<'standard' | 'hd'>([{ k: 'standard', label: 'par.media.sd' }, { k: 'hd', label: 'par.media.hd' }], p.photoQuality, p.setPhotoQuality)}
        {/* 23 Dec (owner: confusing here): Font size moved to Settings → Themes. */}
      </ScrollView>
    </Screen>
  )
}
