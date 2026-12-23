import { View, Pressable } from 'react-native'
import { versionLine } from '../../core/version/versionLabel'
import { MadeInIndiaStrip } from '../../ui/MadeInIndia'
import { APP_CONFIG } from '../../core/config'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import { LinearGradient } from 'expo-linear-gradient'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../ui/components'
import { BRAND } from '../../ui/theme'
import { useAuthStore } from '../../core/auth/authStore'
import { useT, type StringKey } from '../../core/i18n'

const FEATURES: { icon: keyof typeof Ionicons.glyphMap; label: StringKey }[] = [
  { icon: 'chatbubble-ellipses', label: 'onb.welcome.chat' },
  { icon: 'call', label: 'onb.welcome.call' },
  { icon: 'game-controller', label: 'onb.welcome.play' },
  { icon: 'sparkles', label: 'onb.welcome.askExi' }
]

export default function Welcome() {
  const router = useRouter()
  const tr = useT()
  const notice = useAuthStore((s) => s.notice)
  return (
    <View style={{ flex: 1, backgroundColor: '#0A0A1A' }}>
      <LinearGradient colors={['#0B0B22', '#1A1142', '#0A0A17']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <LinearGradient colors={['rgba(124,58,237,0.35)', 'transparent']} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 0.6 }}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 420 }} />

      <SafeAreaView style={{ flex: 1, paddingHorizontal: 28 }}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
          {/* Mascot / brand orb (placeholder for the Exi Wave mascot asset) */}
          <View style={{ width: 150, height: 150, marginBottom: 14, shadowColor: BRAND.violet, shadowOpacity: 0.6, shadowRadius: 40, shadowOffset: { width: 0, height: 0 } }}>
            <LinearGradient colors={BRAND.orb} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, borderRadius: 75, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 128, height: 128, borderRadius: 64, backgroundColor: '#0C0C22', alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="sparkles" size={58} color={BRAND.cyan} />
              </View>
            </LinearGradient>
          </View>

          <Txt size="display" weight="800" color="#FFFFFF" style={{ fontSize: 40, letterSpacing: 0.5 }}>Exi Wave</Txt>
          <Txt weight="700" color="#C4B5FD" size="lg">{tr('onb.welcome.tagline')}</Txt>
          <Txt color="rgba(255,255,255,0.65)" style={{ textAlign: 'center' }}>{tr('onb.welcome.desc')}</Txt>

          <View style={{ flexDirection: 'row', gap: 10, marginTop: 22, flexWrap: 'wrap', justifyContent: 'center' }}>
            {FEATURES.map((f) => (
              <View key={f.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
                <Ionicons name={f.icon} size={15} color={BRAND.cyan} />
                <Txt size="sm" weight="600" color="#FFFFFF">{tr(f.label)}</Txt>
              </View>
            ))}
          </View>
        </View>

        <View style={{ gap: 16, paddingBottom: 12 }}>
          {notice && <Txt color="#FCA5A5" size="sm" style={{ textAlign: 'center' }}>{notice}</Txt>}
          {/* One way in, like WhatsApp: your phone number + OTP. New numbers set up their profile right after. */}
          <Pressable onPress={() => router.push('/onboarding/phone')}>
            <LinearGradient colors={BRAND.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
              style={{ height: 54, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }}>
              <Txt weight="700" color="#FFFFFF" size="lg">{tr('onb.welcome.continue')}</Txt>
            </LinearGradient>
          </Pressable>
          <Txt color="rgba(255,255,255,0.6)" size="sm" style={{ textAlign: 'center' }}>{tr('onb.welcome.smsNote')}</Txt>
          <Txt faint size="xs" color="rgba(255,255,255,0.4)" style={{ textAlign: 'center' }}>
            {tr('onb.welcome.terms')}
          </Txt>
          <MadeInIndiaStrip color="#FFFFFF" faint="rgba(255,255,255,0.6)" />
          {/* Which build is installed (testers report this). */}
          <Txt size="xs" color="rgba(255,255,255,0.35)" style={{ textAlign: 'center' }}>{versionLine(APP_CONFIG.appVersion, APP_CONFIG.buildTime)}</Txt>
        </View>
      </SafeAreaView>
    </View>
  )
}
