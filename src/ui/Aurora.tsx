import { createContext, memo, useContext } from 'react'
import { StyleSheet, View } from 'react-native'

/**
 * ExiWave's glowing backdrop: a deep navy canvas lit by soft violet / blue / magenta glows (no light
 * lines — removed on request). Pure vector (react-native-svg), no images. Drawn once per screen host,
 * never receives touches.
 */

/** True inside a host that already paints the aurora (the tab layout), so screens stay transparent. */
export const AuroraHost = createContext(false)
export const useInsideAurora = () => useContext(AuroraHost)

/**
 * 21 Dec 2026 (owner): one look only — a plain black canvas; the cards and bars carry the violet glow.
 * (The older coloured aurora belonged to the removed "Classic" style.)
 */
export const Aurora = memo(function Aurora(_props: { dark?: boolean; intensity?: number }) {
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#000000' }]} />
})
