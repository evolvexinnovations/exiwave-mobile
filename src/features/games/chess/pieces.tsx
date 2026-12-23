import { memo } from 'react'
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg'

/**
 * Chess pieces drawn as vector silhouettes (viewBox 0 0 44 44): one path language for all six so the set reads
 * as one family at any board size. White pieces are boxwood with a brown outline, black pieces are ebony with a
 * light detail line, so both sit on both square colours. Letters are FEN: uppercase white, lowercase black.
 */
export type PieceCode = 'K' | 'Q' | 'R' | 'B' | 'N' | 'P' | 'k' | 'q' | 'r' | 'b' | 'n' | 'p'

// Wooden set: ivory boxwood vs dark ebony, each with a top-lit gradient so pieces look turned, not flat.
const WHITE = { top: '#FFFDF7', bottom: '#E3CBA3', stroke: '#5A3A20', detail: '#7A5230', id: 'pcW' }
const BLACK = { top: '#6A4A33', bottom: '#20140C', stroke: '#120A05', detail: '#E8D5B0', id: 'pcB' }

export const Piece = memo(function Piece({ code, size }: { code: PieceCode; size: number }) {
  const white = code === code.toUpperCase()
  const c = white ? WHITE : BLACK
  const kind = code.toLowerCase()
  const common = { fill: `url(#${c.id})`, stroke: c.stroke, strokeWidth: 1.4, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const }
  return (
    <Svg width={size} height={size} viewBox="0 0 44 44">
      <Defs>
        <LinearGradient id={c.id} x1="0" y1="0" x2="0.35" y2="1">
          <Stop offset="0" stopColor={c.top} />
          <Stop offset="1" stopColor={c.bottom} />
        </LinearGradient>
      </Defs>
      <G>
        {kind === 'p' && (
          <>
            <Circle cx="22" cy="12" r="5.2" {...common} />
            <Path d="M17 20 q5 -4 10 0 l3 9 h-16 z" {...common} />
            <Path d="M12 31 h20 q2 0 2 2 v3 h-24 v-3 q0 -2 2 -2 z" {...common} />
          </>
        )}
        {kind === 'r' && (
          <>
            <Path d="M11 8 h5 v4 h4 v-4 h4 v4 h4 v-4 h5 v8 l-3 3 v11 l3 3 v3 h-22 v-3 l3 -3 v-11 l-3 -3 z" {...common} />
            <Path d="M14 19 h16" stroke={c.detail} strokeWidth="1.2" />
            <Path d="M14 30 h16" stroke={c.detail} strokeWidth="1.2" />
            <Path d="M9 36 h26" stroke={c.stroke} strokeWidth="1.4" strokeLinecap="round" />
          </>
        )}
        {kind === 'n' && (
          <>
            {/* Staunton-style horse head facing left: muzzle, ears, arched mane, neck flowing into the base */}
            <Path d="M14 35 C14 29.5 16.5 26.5 20.5 23.5 L16.2 25.4 C13.6 26.6 11 25.2 11.6 22.4 C12.1 20.2 15.5 16.8 17.6 14.2 L18.4 9.6 L20.6 12.2 L22.6 8.8 L24.4 12 C29.6 12.4 33.4 17 33.4 24 C33.4 28.6 32.4 32 31.6 35 Z" {...common} />
            <Path d="M24.6 12.6 C28 14.6 30 18.4 30.4 23.4" stroke={c.detail} strokeWidth="1.1" fill="none" strokeLinecap="round" />
            <Path d="M22.8 15 C25.6 17.2 26.8 20.4 26.8 24.2" stroke={c.detail} strokeWidth="1" fill="none" strokeLinecap="round" opacity="0.7" />
            <Circle cx="19.6" cy="16.8" r="1.25" fill={c.detail} />
            <Circle cx="13.6" cy="23.2" r="0.75" fill={c.detail} />
            <Path d="M11 35 h24 q1.5 0 1.5 1.5 v2.5 h-27 v-2.5 q0 -1.5 1.5 -1.5 z" {...common} />
          </>
        )}
        {kind === 'b' && (
          <>
            <Circle cx="22" cy="7.5" r="2.4" {...common} />
            <Path d="M22 10 c-6 5 -8 9 -8 14 c0 4 3 6 8 6 c5 0 8 -2 8 -6 c0 -5 -2 -9 -8 -14 z" {...common} />
            <Path d="M22 16 v9 M18.5 20.5 h7" stroke={c.detail} strokeWidth="1.3" />
            <Path d="M12 33 h20 l2 5 h-24 z" {...common} />
          </>
        )}
        {kind === 'q' && (
          <>
            <Circle cx="8" cy="12" r="2" {...common} />
            <Circle cx="15" cy="8" r="2" {...common} />
            <Circle cx="22" cy="6.5" r="2" {...common} />
            <Circle cx="29" cy="8" r="2" {...common} />
            <Circle cx="36" cy="12" r="2" {...common} />
            <Path d="M9 15 l6 12 h14 l6 -12 l-6 8 l-3 -13 l-4 11 l-4 -11 l-3 13 z" {...common} />
            <Path d="M14 28 h16 l2 6 h-20 z" {...common} />
            <Path d="M11 35 h22 l1 4 h-24 z" {...common} />
            <Path d="M15 31 h14" stroke={c.detail} strokeWidth="1.2" />
          </>
        )}
        {kind === 'k' && (
          <>
            <Path d="M22 4 v7 M18.5 7.5 h7" stroke={c.stroke} strokeWidth="2.2" strokeLinecap="round" />
            <Path d="M22 12 c-4 -4 -11 -2 -10 4 c0 4 5 7 10 12 c5 -5 10 -8 10 -12 c1 -6 -6 -8 -10 -4 z" {...common} />
            <Path d="M15 28 h14 l2 6 h-18 z" {...common} />
            <Path d="M12 35 h20 l1 4 h-22 z" {...common} />
            <Path d="M16 31 h12" stroke={c.detail} strokeWidth="1.2" />
          </>
        )}
      </G>
      {/* invisible hit-area filler keeps the svg square on every platform */}
      <Rect x="0" y="0" width="44" height="44" fill="transparent" />
    </Svg>
  )
})
