import { View, Pressable } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { LinearGradient } from 'expo-linear-gradient'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../ui/components'
import { BRAND } from '../../ui/theme'
import { useT, type StringKey } from '../../core/i18n'

const FEATURES: { icon: keyof typeof Ionicons.glyphMap; label: StringKey }[] = [
  { icon: 'chatbubble-ellipses', label: 'onb.ready.f1' },
  { icon: 'call', label: 'onb.ready.f2' },
  { icon: 'game-controller', label: 'onb.ready.f3' },
  { icon: 'sparkles', label: 'onb.ready.f4' }
]

export default function Ready() {
  const router = useRouter()
  const tr = useT()
  const { name } = useLocalSearchParams<{ name?: string }>()
  const first = (name || '').split(' ')[0]

  return (
    <View style={{ flex: 1, backgroundColor: '#0A0A1A' }}>
      <LinearGradient colors={['#0B0B22', '#1A1142', '#0A0A17']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <LinearGradient colors={['rgba(124,58,237,0.35)', 'transparent']} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 0.6 }} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 420 }} />

      <SafeAreaView style={{ flex: 1, paddingHorizontal: 28 }}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          <View style={{ width: 132, height: 132, marginBottom: 10, shadowColor: BRAND.violet, shadowOpacity: 0.6, shadowRadius: 36, shadowOffset: { width: 0, height: 0 } }}>
            <LinearGradient colors={BRAND.orb} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, borderRadius: 66, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 112, height: 112, borderRadius: 56, backgroundColor: '#0C0C22', alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="checkmark" size={58} color={BRAND.cyan} />
              </View>
            </LinearGradient>
          </View>

          <Txt size="display" weight="800" color="#FFFFFF" style={{ fontSize: 32, textAlign: 'center' }}>{`${tr('onb.ready.allSet')}${first ? `, ${first}` : ''}!`}</Txt>
          <Txt color="rgba(255,255,255,0.7)" style={{ textAlign: 'center' }}>{tr('onb.ready.hint')}</Txt>

          <View style={{ alignSelf: 'stretch', gap: 10, marginTop: 20 }}>
            {FEATURES.map((f) => (
              <View key={f.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', borderRadius: 14, paddingHorizontal: 16, paddingVertical: 13 }}>
                <Ionicons name={f.icon} size={18} color={BRAND.cyan} />
                <Txt weight="600" color="#FFFFFF">{tr(f.label)}</Txt>
              </View>
            ))}
          </View>
        </View>

        <View style={{ paddingBottom: 16 }}>
          <Pressable onPress={() => router.replace('/(tabs)')}>
            <LinearGradient colors={BRAND.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 54, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }}>
              <Txt weight="700" color="#FFFFFF" size="lg">{tr('onb.ready.start')}</Txt>
            </LinearGradient>
          </Pressable>
        </View>
      </SafeAreaView>
    </View>
  )
}
