import { createContext, memo, useContext } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Defs, Ellipse, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg'
import { useAppPrefs } from '../core/prefs/appPrefs'

/**
 * ExiWave's glowing backdrop: a deep navy canvas lit by soft violet / blue / magenta glows (no light
 * lines — removed on request). Pure vector (react-native-svg), no images. Drawn once per screen host,
 * never receives touches.
 */

/** True inside a host that already paints the aurora (the tab layout), so screens stay transparent. */
export const AuroraHost = createContext(false)
export const useInsideAurora = () => useContext(AuroraHost)

const VB_W = 390
const VB_H = 844

export const Aurora = memo(function Aurora({ dark = true, intensity = 1 }: { dark?: boolean; intensity?: number }) {
  // Black (the default, like WhatsApp): a plain black canvas, no coloured glow. Only Classic glows.
  const style = useAppPrefs((st) => st.colorStyle) ?? 'neon'
  if (style !== 'classic') return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#000000' }]} />
  const k = (dark ? 1 : 0.55) * intensity
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${VB_W} ${VB_H}`} preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="auBase" x1="0" y1="0" x2="0" y2="1">
            {(dark ? [['0', '#0D0B2C'], ['0.5', '#090A21'], ['1', '#0E0A2E']] : [['0', '#F1ECFF'], ['0.5', '#F6F4FF'], ['1', '#EEE7FF']]).map(([o, c]) => (
              <Stop key={o} offset={o} stopColor={c} />
            ))}
          </LinearGradient>
          <RadialGradient id="auTopRight" cx="0.5" cy="0.5" r="0.5">
            <Stop offset="0" stopColor="#9B5CFF" stopOpacity={0.75 * k} />
            <Stop offset="0.55" stopColor="#7C3AED" stopOpacity={0.18 * k} />
            <Stop offset="1" stopColor="#7C3AED" stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="auLeft" cx="0.5" cy="0.5" r="0.5">
            <Stop offset="0" stopColor="#3B5BFF" stopOpacity={0.4 * k} />
            <Stop offset="1" stopColor="#3B5BFF" stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="auBottom" cx="0.5" cy="0.5" r="0.5">
            <Stop offset="0" stopColor="#8B5CF6" stopOpacity={0.9 * k} />
            <Stop offset="0.5" stopColor="#6D28D9" stopOpacity={0.3 * k} />
            <Stop offset="1" stopColor="#6D28D9" stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="auMagenta" cx="0.5" cy="0.5" r="0.5">
            <Stop offset="0" stopColor="#D946EF" stopOpacity={0.5 * k} />
            <Stop offset="1" stopColor="#D946EF" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width={VB_W} height={VB_H} fill="url(#auBase)" />
        <Ellipse cx="350" cy="40" rx="300" ry="260" fill="url(#auTopRight)" />
        <Ellipse cx="-20" cy="430" rx="230" ry="260" fill="url(#auLeft)" />
        <Ellipse cx="195" cy="880" rx="400" ry="300" fill="url(#auBottom)" />
        <Ellipse cx="360" cy="820" rx="200" ry="170" fill="url(#auMagenta)" />
      </Svg>
    </View>
  )
})
