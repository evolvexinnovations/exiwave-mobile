import { memo, useEffect, useState } from 'react'
import { Animated, Easing, Text, View } from 'react-native'
import Svg, { Circle, Defs, Ellipse, Path, RadialGradient, LinearGradient as SvgLinear, Stop } from 'react-native-svg'
import { HOME_SPARKLE_MS } from './r1123Ludo'

/** Lighten (amt > 0) or darken (amt < 0) a #RRGGBB colour. */
export function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16)
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt))))
  const r = f((n >> 16) & 255), g = f((n >> 8) & 255), b = f(n & 255)
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`
}

/**
 * Tester row 114: an attractive 3-D Ludo pawn in the player's colour, drawn with react-native-svg — a soft contact
 * shadow, a bevelled base disc, a glossy dome body (radial gradient lit from the top-left), a round head with a
 * specular highlight. `glow` adds a white ring (the token can be moved). Viewbox 100 × 116.
 */
export const Token3D = memo(function Token3D({ size, color, glow }: { size: number; color: string; glow?: boolean }) {
  const id = color.replace('#', '')
  const light = shade(color, 0.55), mid = color, dark = shade(color, -0.45), edge = shade(color, -0.6)
  return (
    <Svg width={size} height={size * 1.16} viewBox="0 0 100 116">
      <Defs>
        <RadialGradient id={`b${id}`} cx="38%" cy="30%" r="75%">
          <Stop offset="0" stopColor={light} />
          <Stop offset="0.45" stopColor={mid} />
          <Stop offset="1" stopColor={dark} />
        </RadialGradient>
        <RadialGradient id={`h${id}`} cx="36%" cy="32%" r="70%">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.95" />
          <Stop offset="0.25" stopColor={light} />
          <Stop offset="1" stopColor={dark} />
        </RadialGradient>
        <SvgLinear id={`e${id}`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={mid} />
          <Stop offset="1" stopColor={edge} />
        </SvgLinear>
      </Defs>
      {/* contact shadow */}
      <Ellipse cx="50" cy="104" rx="38" ry="10" fill="#000" fillOpacity={0.35} />
      {glow && <Ellipse cx="50" cy="88" rx="47" ry="20" fill="none" stroke="#FFFFFF" strokeWidth={5} />}
      {/* base disc: rim + top face */}
      <Ellipse cx="50" cy="92" rx="40" ry="14" fill={`url(#e${id})`} />
      <Ellipse cx="50" cy="86" rx="40" ry="13" fill={`url(#b${id})`} stroke={edge} strokeWidth={1.5} />
      {/* dome body */}
      <Path d="M24 86 C24 58 36 46 50 46 C64 46 76 58 76 86 Z" fill={`url(#b${id})`} stroke={edge} strokeWidth={1.5} />
      {/* collar */}
      <Ellipse cx="50" cy="47" rx="15" ry="5" fill={dark} />
      {/* head */}
      <Circle cx="50" cy="30" r="20" fill={`url(#h${id})`} stroke={edge} strokeWidth={1.5} />
      {/* specular highlights */}
      <Ellipse cx="43" cy="23" rx="6" ry="4" fill="#FFFFFF" fillOpacity={0.85} />
      <Path d="M33 80 C33 66 38 58 45 54" stroke="#FFFFFF" strokeOpacity={0.45} strokeWidth={4} strokeLinecap="round" fill="none" />
    </Svg>
  )
})

/** Row 114: the pin-shaped marker for tokens that reached Home (count badge when more than one). */
export const HomePin = memo(function HomePin({ size, color, count }: { size: number; color: string; count: number }) {
  const id = `p${color.replace('#', '')}`
  return (
    <View style={{ width: size, height: size * 1.3, alignItems: 'center' }} pointerEvents="none">
      <Svg width={size} height={size * 1.3} viewBox="0 0 100 130">
        <Defs>
          <RadialGradient id={id} cx="35%" cy="30%" r="80%">
            <Stop offset="0" stopColor={shade(color, 0.5)} />
            <Stop offset="0.5" stopColor={color} />
            <Stop offset="1" stopColor={shade(color, -0.45)} />
          </RadialGradient>
        </Defs>
        <Ellipse cx="50" cy="124" rx="18" ry="5" fill="#000" fillOpacity={0.3} />
        <Path d="M50 122 C42 100 12 78 12 46 A38 38 0 1 1 88 46 C88 78 58 100 50 122 Z" fill={`url(#${id})`} stroke="#FFFFFF" strokeWidth={5} />
        <Circle cx="50" cy="46" r="20" fill="#FFFFFF" />
      </Svg>
      <View style={{ position: 'absolute', top: size * 0.355 - size * 0.16, width: size * 0.32, height: size * 0.32, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: Math.max(8, size * 0.26), lineHeight: Math.max(10, size * 0.32), fontWeight: '800', color: shade(color, -0.4) }}>{count}</Text>
      </View>
    </View>
  )
})

/**
 * Row 114: a one-second sparkle burst (eight little stars flying out and fading) around a spot. Renders nothing
 * once done; give it a new `burstKey` to play again.
 */
export function Sparkle({ size, color, burstKey }: { size: number; color: string; burstKey: string | number }) {
  const [t] = useState(() => new Animated.Value(0))
  const [done, setDone] = useState(false)
  const [seenKey, setSeenKey] = useState(burstKey)
  if (seenKey !== burstKey) { setSeenKey(burstKey); setDone(false) }
  useEffect(() => {
    t.setValue(0)
    const anim = Animated.timing(t, { toValue: 1, duration: HOME_SPARKLE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true })
    anim.start(({ finished }) => { if (finished) setDone(true) })
    return () => anim.stop()
  }, [burstKey, t])
  if (done) return null
  const r = size * 0.9
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: -size, top: -size, width: size * 2, height: size * 2, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={{ position: 'absolute', width: size * 1.4, height: size * 1.4, borderRadius: size * 0.7, borderWidth: 2, borderColor: '#FFFFFF', opacity: t.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.9, 0] }), transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1.5] }) }] }} />
      {Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2
        const c = i % 2 === 0 ? '#FFFFFF' : i % 4 === 1 ? '#FDE047' : shade(color, 0.4)
        return (
          <Animated.View key={i} style={{ position: 'absolute', opacity: t.interpolate({ inputRange: [0, 0.15, 0.7, 1], outputRange: [0, 1, 0.9, 0] }), transform: [
            { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(a) * r] }) },
            { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, Math.sin(a) * r] }) },
            { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) },
            { scale: t.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0.3, 1.1, 0.5] }) }
          ] }}>
            <Svg width={size * 0.36} height={size * 0.36} viewBox="0 0 20 20">
              <Path d="M10 0 L12.4 7.6 L20 10 L12.4 12.4 L10 20 L7.6 12.4 L0 10 L7.6 7.6 Z" fill={c} />
            </Svg>
          </Animated.View>
        )
      })}
    </View>
  )
}
