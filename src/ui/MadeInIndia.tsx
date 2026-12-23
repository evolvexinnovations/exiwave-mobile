import { useEffect, useMemo, useRef } from 'react'
import { AccessibilityInfo, Animated, Easing, Image, Text, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import Svg, { Circle, Defs, Line, LinearGradient as SvgGradient, Path, Stop } from 'react-native-svg'

/**
 * "Made in India · Built by Evolve X Innovations" (4 Dec, owner). A tricolour that really waves (drawn in code:
 * emoji flags differ by phone), a spinning Ashoka Chakra, a light sweeping across a tricolour-edged card.
 * Motion stops when the phone is set to reduce motion. Same design as ExiWave Web.
 */
const SAFFRON = '#FF9933', GREEN = '#138808', NAVY = '#000080'
const SLICES = 16

function useLoop(ms: number, easing = Easing.linear) {
  const v = useRef(new Animated.Value(0)).current
  useEffect(() => {
    let anim: Animated.CompositeAnimation | null = null
    let cancelled = false
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled || reduce) return
      anim = Animated.loop(Animated.timing(v, { toValue: 1, duration: ms, easing, useNativeDriver: true }))
      anim.start()
    }).catch(() => {})
    return () => { cancelled = true; anim?.stop() }
  }, [v, ms, easing])
  return v
}

/** Wave height at a point of the cycle for a slice at this phase (0..1). */
const STEPS = Array.from({ length: 9 }, (_, i) => i / 8)
function waveRange(phase: number, amp: number) {
  return STEPS.map((p) => Math.sin(2 * Math.PI * (p + phase)) * amp)
}

function Chakra({ size }: { size: number }) {
  const spokes = Array.from({ length: 24 }, (_, i) => i * 15)
  return (
    <Svg width={size} height={size} viewBox="-10 -10 20 20">
      <Circle r={9} fill="none" stroke={NAVY} strokeWidth={1.3} />
      <Circle r={1.8} fill={NAVY} />
      {spokes.map((a) => <Line key={a} x1={0} y1={0} x2={0} y2={-9} stroke={NAVY} strokeWidth={0.6} transform={`rotate(${a})`} />)}
    </Svg>
  )
}

export function WavingFlag({ width = 46 }: { width?: number }) {
  const h = Math.round((width * 2) / 3)
  const w = width / SLICES
  const wave = useLoop(1600)
  const spin = useLoop(6000)
  const slices = useMemo(() => Array.from({ length: SLICES }, (_, i) => ({
    i, y: wave.interpolate({ inputRange: STEPS, outputRange: waveRange(i / SLICES, 1.6) }),
  })), [wave])
  const mid = wave.interpolate({ inputRange: STEPS, outputRange: waveRange(0.5, 1.6) })
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] })
  const c = Math.round(h / 3) - 1
  return (
    <View accessibilityRole="image" accessibilityLabel="Flag of India" style={{ width, height: h + 4, transform: [{ rotate: '-4deg' }] }}>
      {slices.map((s) => (
        <Animated.View key={s.i} style={{ position: 'absolute', left: s.i * w, top: 2, width: w + 1.5, height: h, transform: [{ translateY: s.y }] }}>
          <View style={{ flex: 1, backgroundColor: SAFFRON, borderTopLeftRadius: s.i === 0 ? 2 : 0 }} />
          <View style={{ flex: 1, backgroundColor: '#FFFFFF' }} />
          <View style={{ flex: 1, backgroundColor: GREEN, borderBottomLeftRadius: s.i === 0 ? 2 : 0 }} />
        </Animated.View>
      ))}
      <Animated.View style={{ position: 'absolute', left: (width - c) / 2, top: 2 + (h - c) / 2, transform: [{ translateY: mid }, { rotate }] }}>
        <Chakra size={c} />
      </Animated.View>
    </View>
  )
}

export function MadeInIndia({ compact }: { onDark?: boolean; compact?: boolean }) {
  const sweep = useLoop(5000, Easing.inOut(Easing.ease))
  const pulse = useLoop(2600, Easing.inOut(Easing.sin))
  const sweepX = sweep.interpolate({ inputRange: [0, 0.35, 0.75, 1], outputRange: [-260, -260, 260, 260] })
  const glow = pulse.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.45, 1, 0.45] })
  const r = compact ? 14 : 18
  return (
    <View style={{ alignItems: 'center', paddingVertical: compact ? 8 : 14 }} accessible accessibilityLabel="Made in India. Built by Evolve X Innovations.">
      {/* v2 colours (4 Dec): the same deep-navy card on every theme; tricolour only as ribbon, glows and flag. */}
      <LinearGradient colors={['#0B1026', '#151C40']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={{ borderRadius: r, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', paddingHorizontal: compact ? 16 : 24,
          paddingTop: compact ? 9 : 13, paddingBottom: compact ? 11 : 15, alignItems: 'center',
          shadowColor: '#0B1026', shadowOpacity: 0.35, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 8 }}>
        <LinearGradient pointerEvents="none" colors={['rgba(255,153,51,0.32)', 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 0.6, y: 0.8 }} style={{ position: 'absolute', top: 0, left: 0, width: 140, height: 80 }} />
        <LinearGradient pointerEvents="none" colors={['transparent', 'rgba(19,136,8,0.34)']} start={{ x: 0.4, y: 0.2 }} end={{ x: 1, y: 1 }} style={{ position: 'absolute', bottom: 0, right: 0, width: 140, height: 80 }} />
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: -20, bottom: -20, width: 90, transform: [{ translateX: sweepX }, { rotate: '18deg' }] }}>
          <LinearGradient colors={['transparent', 'rgba(255,255,255,0.10)', 'rgba(255,255,255,0.22)', 'rgba(255,255,255,0.10)', 'transparent']}
            start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ flex: 1 }} />
        </Animated.View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
          <Text style={{ color: 'rgba(255,255,255,0.62)', fontSize: compact ? 10 : 11.5, fontWeight: '600', letterSpacing: 2.6 }}>MADE IN</Text>
          <View>
            <Animated.Text style={{ position: 'absolute', color: '#FFFFFF', fontSize: compact ? 18 : 24, fontWeight: '900', opacity: glow,
              textShadowColor: 'rgba(255,153,51,0.95)', textShadowRadius: 16 }}>India</Animated.Text>
            <Text style={{ color: '#FFFFFF', fontSize: compact ? 18 : 24, fontWeight: '900', textShadowColor: 'rgba(255,153,51,0.45)', textShadowRadius: 8 }}>India</Text>
          </View>
          <WavingFlag width={compact ? 34 : 44} />
        </View>
        <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: compact ? 11 : 12, marginTop: 3 }}>
          Built by <Text style={{ fontWeight: '800', color: '#FFC35C' }}>Evolve X Innovations</Text>
        </Text>
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, flexDirection: 'row' }}>
          <View style={{ flex: 1, backgroundColor: SAFFRON }} /><View style={{ flex: 1, backgroundColor: '#FFFFFF' }} /><View style={{ flex: 1, backgroundColor: GREEN }} />
        </View>
      </LinearGradient>
    </View>
  )
}

// ── 4 Dec (owner's mock-ups): the slim footer under the tab bar, and the opening screen ─────────────────────

/** Evolve X Innovations' logo (the globe), square with slightly softened corners (owner, 4 Dec). */
export function EvolveXMark({ size = 18 }: { size?: number }) {
  return <Image source={require('../../assets/evolvex-logo.png')} accessibilityLabel="Evolve X Innovations logo" style={{ width: size, height: size, borderRadius: Math.max(2, Math.round(size * 0.12)) }} resizeMode="cover" />
}

/** A thin purple line that fades out at the far end (left or right of the footer text). */
function FadeLine({ toLeft, width }: { toLeft?: boolean; width?: number }) {
  return (
    <LinearGradient colors={toLeft ? ['transparent', 'rgba(167,139,250,0.9)'] : ['rgba(167,139,250,0.9)', 'transparent']}
      start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={width ? { width, height: 1.5, borderRadius: 1 } : { flex: 1, maxWidth: 64, minWidth: 6, height: 1.5, borderRadius: 1 }} />
  )
}

/** Footer: — Made in India 🇮🇳 • Built by Evolve X Innovations — (one line, under the bottom tab bar). */
export function MadeInIndiaStrip({ color, faint }: { color: string; faint: string }) {
  return (
    <View accessible accessibilityLabel="Made in India. Built by Evolve X Innovations."
      style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 4 }}>
      <FadeLine toLeft />
      <Text allowFontScaling={false} numberOfLines={1} style={{ color, fontSize: 11.5, fontWeight: '800' }}>Made in India</Text>
      <WavingFlag width={20} />
      <Text allowFontScaling={false} style={{ color: faint, fontSize: 11 }}>•</Text>
      <Text allowFontScaling={false} numberOfLines={1} style={{ color: faint, fontSize: 11, fontWeight: '600' }}>Built by</Text>
      <EvolveXMark size={16} />
      <Text allowFontScaling={false} numberOfLines={1} style={{ color, fontSize: 11.5, fontWeight: '800' }}>Evolve X Innovations</Text>
      <FadeLine />
    </View>
  )
}

function Divider() {
  return <LinearGradient colors={['transparent', 'rgba(167,139,250,0.75)', 'transparent']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ width: 230, height: 1.2 }} />
}

/** Glowing purple waves in the top-left and bottom-right corners. */
function CornerWaves({ bottom }: { bottom?: boolean }) {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', [bottom ? 'bottom' : 'top']: 0, [bottom ? 'right' : 'left']: 0, transform: [{ rotate: bottom ? '180deg' : '0deg' }] }}>
      <Svg width={320} height={240} viewBox="0 0 320 240">
        <Defs>
          <SvgGradient id={`cw${bottom ? 'b' : 't'}`} x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#7C3AED" stopOpacity="0.95" /><Stop offset="1" stopColor="#A855F7" stopOpacity="0" /></SvgGradient>
        </Defs>
        <Path d="M0 210 C 70 150, 120 60, 300 0" stroke={`url(#cw${bottom ? 'b' : 't'})`} strokeWidth={2.2} fill="none" />
        <Path d="M0 170 C 80 120, 140 40, 250 0" stroke={`url(#cw${bottom ? 'b' : 't'})`} strokeWidth={1.4} fill="none" opacity={0.7} />
        <Path d="M0 120 C 60 90, 110 30, 190 0" stroke={`url(#cw${bottom ? 'b' : 't'})`} strokeWidth={1} fill="none" opacity={0.5} />
        <Path d="M0 240 L0 120 C 60 90, 110 30, 190 0 L 0 0 Z" fill="#6D28D9" opacity={0.12} />
      </Svg>
    </View>
  )
}

/**
 * The opening screen (owner, 4 Dec): logo, ExiWave, "Chat • Call • Collaborate • Business", Made in India,
 * Built by Evolve X Innovations — then into the app. Same black as the system launch screen, so the hand-over
 * is seamless. The caller decides how long it stays; it fades out by itself when `leaving` turns true.
 */
export function BrandIntro({ leaving, onGone }: { leaving: boolean; onGone: () => void }) {
  const enter = useRef(new Animated.Value(0)).current
  const out = useRef(new Animated.Value(1)).current
  useEffect(() => {
    Animated.timing(enter, { toValue: 1, duration: 700, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start()
  }, [enter])
  useEffect(() => {
    if (!leaving) return
    Animated.timing(out, { toValue: 0, duration: 380, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => onGone())
  }, [leaving, out, onGone])
  const logoScale = enter.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1] })
  const rise = (from: number) => enter.interpolate({ inputRange: [0, 1], outputRange: [from, 0] })
  return (
    <Animated.View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 1000, elevation: 1000, backgroundColor: '#000000', opacity: out }}
      accessible accessibilityLabel="ExiWave. Chat, call, collaborate, business. Made in India. Built by Evolve X Innovations.">
      <CornerWaves />
      <CornerWaves bottom />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 40 }}>
        <Animated.Image source={require('../../assets/logo-mark.png')} resizeMode="contain"
          style={{ width: 118, height: 118, borderRadius: 30, opacity: enter, transform: [{ scale: logoScale }] }} />
        <Animated.Text style={{ color: '#FFFFFF', fontSize: 46, fontWeight: '800', marginTop: 18, letterSpacing: 0.5, opacity: enter, transform: [{ translateY: rise(10) }] }}>ExiWave</Animated.Text>
        <Animated.Text style={{ color: 'rgba(255,255,255,0.78)', fontSize: 15, marginTop: 6, letterSpacing: 0.3, opacity: enter, transform: [{ translateY: rise(14) }] }}>
          Chat  •  Call  •  Collaborate  •  Business
        </Animated.Text>
      </View>
      <Animated.View style={{ alignItems: 'center', gap: 10, paddingBottom: 110, opacity: enter, transform: [{ translateY: rise(18) }] }}>
        <Divider />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <WavingFlag width={42} />
          <Text style={{ color: '#FFFFFF', fontSize: 19, fontWeight: '800' }}>Made in India</Text>
          <WavingFlag width={42} />
        </View>
        <Divider />
        <Text style={{ color: 'rgba(255,255,255,0.72)', fontSize: 14, marginTop: 2 }}>Built by</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <EvolveXMark size={34} />
          <Text style={{ color: '#FFFFFF', fontSize: 19, fontWeight: '800' }}>Evolve X Innovations</Text>
        </View>
        <Divider />
      </Animated.View>
    </Animated.View>
  )
}
