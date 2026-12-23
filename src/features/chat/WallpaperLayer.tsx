import React, { memo, useMemo, useState } from 'react'
import { View, Image, Dimensions, StyleSheet, type ViewStyle } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { WALLPAPER_GRADIENTS, luminance, wallpaperIsDark, type Wallpaper, type PatternId } from './wallpaper'
import { frameRect, framingOf, clampDim } from '../wallpaper/wallpaperFrame'

/**
 * The wallpaper itself: an absolutely-positioned layer that sits behind a chat's message list (or a
 * preview box). Memoised on the wallpaper object, so scrolling / new messages never re-render it.
 * Patterns are a small fixed grid of tiles drawn with plain Views (no image assets).
 */
export const WallpaperLayer = memo(function WallpaperLayer({ wallpaper, width, height, style }: { wallpaper: Wallpaper; width?: number; height?: number; style?: ViewStyle }) {
  const win = Dimensions.get('window')
  const w = width ?? win.width
  const h = height ?? win.height
  if (wallpaper.kind === 'none') return null
  if (wallpaper.kind === 'color') return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: wallpaper.color }, style]} />
  if (wallpaper.kind === 'gradient') {
    const g = WALLPAPER_GRADIENTS.find((x) => x.id === wallpaper.id) ?? WALLPAPER_GRADIENTS[0]
    return <LinearGradient pointerEvents="none" colors={g.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, style]} />
  }
  if (wallpaper.kind === 'photo') return <PhotoLayer wallpaper={wallpaper} width={w} height={h} style={style} />
  return <PatternTiles id={wallpaper.id} tint={wallpaper.tint} width={w} height={h} style={style} />
})

/**
 * A photo wallpaper. With the photo's size and a framing from the editor (zoom + centre point), it is
 * placed exactly as chosen in the area it is drawn in (measured, so the chat and the editor agree);
 * older wallpapers without a framing are a plain "cover".
 */
function PhotoLayer({ wallpaper, width, height, style }: { wallpaper: Extract<Wallpaper, { kind: 'photo' }>; width: number; height: number; style?: ViewStyle }) {
  const [box, setBox] = useState<{ width: number; height: number } | null>(null)
  const size = box ?? { width, height }
  const framed = !!(wallpaper.iw && wallpaper.ih)
  const rect = framed ? frameRect(size, { width: wallpaper.iw!, height: wallpaper.ih! }, framingOf(wallpaper)) : null
  const dim = clampDim(wallpaper.dim)
  return (
    <View pointerEvents="none" onLayout={(e) => { const l = e.nativeEvent.layout; if (!box || Math.abs(box.width - l.width) > 0.5 || Math.abs(box.height - l.height) > 0.5) setBox({ width: l.width, height: l.height }) }}
      style={[StyleSheet.absoluteFill, { backgroundColor: '#000', overflow: 'hidden' }, style]}>
      {rect
        ? <Image source={{ uri: wallpaper.uri }} style={{ position: 'absolute', left: rect.left, top: rect.top, width: rect.width, height: rect.height }} resizeMode="cover" />
        : <Image source={{ uri: wallpaper.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />}
      {dim > 0 && <View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(0,0,0,${dim})` }]} />}
    </View>
  )
}

const TILE = 56

function PatternTiles({ id, tint, width, height, style }: { id: PatternId; tint: string; width: number; height: number; style?: ViewStyle }) {
  const ink = luminance(tint) > 0.5 ? 'rgba(0,0,0,0.09)' : 'rgba(255,255,255,0.10)'
  const cols = Math.ceil(width / TILE) + 1
  const rows = Math.ceil(height / TILE) + 1
  const grid = useMemo(() => {
    const out: React.ReactNode[] = []
    for (let r = 0; r < rows; r++) {
      const cells: React.ReactNode[] = []
      for (let c = 0; c < cols; c++) cells.push(<Tile key={c} id={id} ink={ink} odd={(r + c) % 2 === 1} />)
      out.push(<View key={r} style={{ flexDirection: 'row' }}>{cells}</View>)
    }
    return out
  }, [id, ink, rows, cols])
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: tint, overflow: 'hidden' }, style]}>{grid}</View>
}

function Tile({ id, ink, odd }: { id: PatternId; ink: string; odd: boolean }) {
  const box: ViewStyle = { width: TILE, height: TILE, alignItems: 'center', justifyContent: 'center' }
  switch (id) {
    case 'dots':
      return <View style={box}><View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: ink }} /></View>
    case 'lines':
      return <View style={[box, { overflow: 'hidden' }]}><View style={{ width: TILE * 1.6, height: 1.5, backgroundColor: ink, transform: [{ rotate: '45deg' }] }} /></View>
    case 'chevrons':
      return (
        <View style={[box, { flexDirection: 'row', alignItems: 'flex-end', paddingBottom: TILE / 2 - 4 }]}>
          <View style={{ width: 16, height: 2, backgroundColor: ink, transform: [{ rotate: '-35deg' }, { translateX: 2 }] }} />
          <View style={{ width: 16, height: 2, backgroundColor: ink, transform: [{ rotate: '35deg' }, { translateX: -2 }] }} />
        </View>
      )
    case 'circles':
      return <View style={box}><View style={{ width: odd ? 30 : 18, height: odd ? 30 : 18, borderRadius: 15, borderWidth: 1.5, borderColor: ink }} /></View>
    case 'grid':
      return <View style={{ width: TILE, height: TILE, borderRightWidth: 1, borderBottomWidth: 1, borderColor: ink }} />
    case 'waves':
      return (
        <View style={[box, { justifyContent: 'flex-end' }]}>
          <View style={{ width: TILE, height: TILE / 2, borderTopWidth: 1.5, borderColor: ink, borderTopLeftRadius: TILE / 2, borderTopRightRadius: TILE / 2, marginBottom: odd ? 6 : 14 }} />
        </View>
      )
  }
}

/** Two sample bubbles on top of a wallpaper — used by Settings → Appearance and the picker. */
export function WallpaperPreview({ wallpaper, height = 200, inText, outText, style }: { wallpaper: Wallpaper; height?: number; inText: string; outText: string; style?: ViewStyle }) {
  const t = useTheme()
  const onWp = wallpaper.kind !== 'none'
  return (
    <View style={[{ height, borderRadius: t.radius.lg, overflow: 'hidden', backgroundColor: t.colors.bg, borderWidth: StyleSheet.hairlineWidth, borderColor: t.colors.border }, style]}>
      <WallpaperLayer wallpaper={wallpaper} height={height} />
      <View style={{ flex: 1, padding: 14, justifyContent: 'flex-end', gap: 8 }}>
        <View style={{ alignSelf: 'flex-start', maxWidth: '80%', backgroundColor: t.colors.bubbleTheirs, borderWidth: onWp ? 0 : 1, borderColor: t.colors.border, borderRadius: 16, borderBottomLeftRadius: 4, paddingHorizontal: 12, paddingVertical: 8, ...(onWp ? bubbleShadow : null) }}>
          <Txt color={t.colors.bubbleInText}>{inText}</Txt>
        </View>
        <LinearGradient colors={t.colors.bubbleMine} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ alignSelf: 'flex-end', maxWidth: '80%', borderRadius: 16, borderBottomRightRadius: 4, paddingHorizontal: 12, paddingVertical: 8, ...(onWp ? bubbleShadow : null) }}>
          <Txt color={t.colors.bubbleOutText}>{outText}</Txt>
        </LinearGradient>
      </View>
    </View>
  )
}

/** A slightly stronger shadow for bubbles sitting on a wallpaper (flat backgrounds don't need it). */
export const bubbleShadow: ViewStyle = { shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 2 }

/** Translucent pill colours for chips/notes/empty text drawn directly on the wallpaper. */
export function pillColors(wallpaper: Wallpaper, scheme: 'light' | 'dark'): { bg: string; text: string } {
  const dark = wallpaperIsDark(wallpaper, scheme)
  return dark ? { bg: 'rgba(0,0,0,0.38)', text: 'rgba(255,255,255,0.9)' } : { bg: 'rgba(255,255,255,0.72)', text: '#334155' }
}
