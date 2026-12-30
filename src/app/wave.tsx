import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Header, Button } from '../ui/components'
import { useTheme } from '../ui/theme'
import { useRMiscT } from '../core/i18n/extra/r1116Misc'

/**
 * TC-301: Wave file sharing is discontinued. Nothing in the app links here any more; this route only catches old
 * links, shortcuts or a restored navigation state that still point at /wave, and says the feature has ended
 * instead of showing a blank or broken screen.
 */
export default function WaveDiscontinued() {
  const t = useTheme()
  const rm = useRMiscT()
  const router = useRouter()
  const toChats = () => router.replace('/(tabs)')
  return (
    <Screen edges={['top', 'bottom']}>
      <Header title={rm('rmisc.waveGone.title')} onBack={() => { if (router.canGoBack()) router.back(); else toChats() }} />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: t.spacing.xl, gap: 14 }}>
        <Ionicons name="information-circle-outline" size={56} color={t.colors.textMuted} />
        <Txt size="lg" weight="800" style={{ textAlign: 'center' }}>{rm('rmisc.waveGone.title')}</Txt>
        <Txt muted style={{ textAlign: 'center' }}>{rm('rmisc.waveGone.body')}</Txt>
        <Button title={rm('rmisc.waveGone.ok')} variant="gradient" onPress={toChats} style={{ alignSelf: 'stretch', marginTop: 8 }} />
      </View>
    </Screen>
  )
}
