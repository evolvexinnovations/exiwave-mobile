import { useEffect, useState } from 'react'
import { Animated, Easing, View } from 'react-native'

/** Three dots that rise and fade one after another (the "typing…" indicator in the chat list). */
export function TypingDots({ color, size = 4 }: { color: string; size?: number }) {
  const [v] = useState(() => [new Animated.Value(0), new Animated.Value(0), new Animated.Value(0)])
  useEffect(() => {
    const one = (x: Animated.Value) => Animated.sequence([
      Animated.timing(x, { toValue: 1, duration: 260, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(x, { toValue: 0, duration: 260, easing: Easing.in(Easing.quad), useNativeDriver: true })
    ])
    const loop = Animated.loop(Animated.sequence([Animated.stagger(140, v.map(one)), Animated.delay(220)]))
    loop.start()
    return () => loop.stop()
  }, [v])
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: size * 0.75, height: size * 3, marginLeft: 2 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {v.map((x, i) => (
        <Animated.View key={i} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color,
          opacity: x.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }),
          transform: [{ translateY: x.interpolate({ inputRange: [0, 1], outputRange: [0, -size * 0.9] }) }] }} />
      ))}
    </View>
  )
}
