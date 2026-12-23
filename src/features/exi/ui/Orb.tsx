import { useEffect, useState } from 'react'
import { Animated, Easing, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { Ionicons } from '@expo/vector-icons'
import { BRAND } from '../../../ui/theme'

export type OrbMood = 'idle' | 'thinking' | 'listening' | 'speaking'

/**
 * Exi's mark: a cyan→blue→violet ring around a deep core. The one element on the screen that is
 * allowed to move on its own — it breathes while Exi thinks and holds a steady glow while it
 * listens or speaks. Decorative: hidden from screen readers.
 */
export function Orb({ size = 120, mood = 'idle' }: { size?: number; mood?: OrbMood }) {
  const [breath] = useState(() => new Animated.Value(0))
  const [glow] = useState(() => new Animated.Value(0))

  useEffect(() => {
    const target = mood === 'idle' ? 0 : mood === 'thinking' ? 0.55 : 1
    Animated.timing(glow, { toValue: target, duration: 260, useNativeDriver: true }).start()
    if (mood !== 'thinking') { Animated.timing(breath, { toValue: 0, duration: 200, useNativeDriver: true }).start(); return }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(breath, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(breath, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true })
    ]))
    loop.start()
    return () => loop.stop()
  }, [mood, breath, glow])

  const ring = Math.max(2, Math.round(size * 0.09))
  const scale = breath.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] })
  const haloColor = mood === 'listening' ? BRAND.cyan : mood === 'speaking' ? BRAND.violet : BRAND.blue
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessible={false} importantForAccessibility="no-hide-descendants">
      <Animated.View pointerEvents="none" style={{ position: 'absolute', width: size * 1.5, height: size * 1.5, borderRadius: size * 0.75, backgroundColor: haloColor, opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0, 0.22] }), transform: [{ scale: breath.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.05] }) }] }} />
      <Animated.View style={{ width: size, height: size, transform: [{ scale }] }}>
        <LinearGradient colors={BRAND.orb} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, borderRadius: size / 2, padding: ring }}>
          <View style={{ flex: 1, borderRadius: size / 2, backgroundColor: '#0B1026', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="sparkles" size={Math.round(size * 0.38)} color={BRAND.cyan} />
          </View>
        </LinearGradient>
      </Animated.View>
    </View>
  )
}
