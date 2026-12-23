import { useEffect, useState } from 'react'
import { Animated, Easing, View, type StyleProp, type ViewStyle } from 'react-native'

/**
 * Small, native-driver-only motion primitives for the Exi screen. Everything here animates opacity
 * and transforms only, so it stays on the UI thread (60 fps) and never triggers layout.
 */

/** Fades + rises 8px once on mount. Used for each new turn; restored turns pass `animate={false}`. */
export function Appear({ children, animate = true, style }: { children: React.ReactNode; animate?: boolean; style?: StyleProp<ViewStyle> }) {
  const [v] = useState(() => new Animated.Value(animate ? 0 : 1))
  useEffect(() => {
    if (!animate) return
    Animated.timing(v, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start()
  }, [animate, v])
  return (
    <Animated.View style={[{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }, style]}>
      {children}
    </Animated.View>
  )
}

/**
 * Mounts/unmounts with a fade + slide. The child is kept mounted during the exit animation so it can
 * fade away. Position it absolutely (or give it a fixed slot) so appearing never shifts layout.
 */
export function Presence({ visible, children, style, dy = 6 }: { visible: boolean; children: React.ReactNode; style?: StyleProp<ViewStyle>; dy?: number }) {
  const [v] = useState(() => new Animated.Value(visible ? 1 : 0))
  const [mounted, setMounted] = useState(visible)
  if (visible && !mounted) setMounted(true) // mount synchronously with the show request
  useEffect(() => {
    Animated.timing(v, { toValue: visible ? 1 : 0, duration: visible ? 200 : 160, easing: Easing.out(Easing.quad), useNativeDriver: true })
      .start(({ finished }) => { if (finished && !visible) setMounted(false) })
  }, [visible, v])
  if (!mounted) return null
  return (
    <Animated.View pointerEvents={visible ? 'auto' : 'none'} style={[{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [dy, 0] }) }] }, style]}>
      {children}
    </Animated.View>
  )
}

/**
 * A row of bars that rise and fall out of phase — the "voice" of Exi. `active` drives the loop;
 * when idle the bars settle to a quiet baseline instead of disappearing (no layout jump).
 */
export function Bars({ active, count = 5, color, height = 16, width = 3, gap = 2, style }:
  { active: boolean; count?: number; color: string; height?: number; width?: number; gap?: number; style?: StyleProp<ViewStyle> }) {
  const [vals] = useState(() => Array.from({ length: count }, () => new Animated.Value(0.25)))
  useEffect(() => {
    if (!active) {
      vals.forEach((v) => Animated.timing(v, { toValue: 0.25, duration: 180, useNativeDriver: true }).start())
      return
    }
    const loops = vals.map((v, i) => {
      const peak = 0.6 + ((i * 7) % 5) / 10 // 0.6–1.0, staggered so bars never move in unison
      return Animated.loop(Animated.sequence([
        Animated.delay(i * 70),
        Animated.timing(v, { toValue: peak, duration: 300 + i * 40, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0.3, duration: 300 + ((count - i) * 40), easing: Easing.inOut(Easing.sin), useNativeDriver: true })
      ]))
    })
    loops.forEach((l) => l.start())
    return () => loops.forEach((l) => l.stop())
  }, [active, vals, count])
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap, height }, style]} accessible={false}>
      {vals.map((v, i) => (
        <Animated.View key={i} style={{ width, height, borderRadius: width / 2, backgroundColor: color, transform: [{ scaleY: v }] }} />
      ))}
    </View>
  )
}
