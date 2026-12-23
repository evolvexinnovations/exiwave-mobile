import { View } from 'react-native'
import Svg, { Circle, Defs, G, Line, LinearGradient as SvgGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { isRetiredGame, type AnyGameType, type HistoryGameType } from './roomTypes'

/**
 * Original vector artwork for every game tile (no stock images). Each tile is a 100×100 viewBox: a gradient
 * ground in the game's own two colours and one motif drawn from the game itself — the four Ludo bases, a
 * chequered chess corner with a king, a Sudoku block, the noughts-and-crosses grid, the three hands.
 * `size` scales the whole tile; `radius` rounds its corners.
 */
export type ArtGame = AnyGameType | 'CARROM'

export const GAME_PALETTE: Record<ArtGame, { from: string; to: string; ink: string }> = {
  LUDO: { from: '#F43F5E', to: '#F59E0B', ink: '#FFFFFF' },
  CHESS: { from: '#334155', to: '#0F172A', ink: '#F5EBD7' },
  SUDOKU: { from: '#14B8A6', to: '#2563EB', ink: '#FFFFFF' },
  TICTACTOE: { from: '#4F6BFF', to: '#7C3AED', ink: '#FFFFFF' },
  RPS: { from: '#22C55E', to: '#0EA5E9', ink: '#FFFFFF' },
  CARROM: { from: '#A16207', to: '#78350F', ink: '#FDE68A' }
}

export function GameArt({ game, size = 64, radius, locked }: { game: ArtGame; size?: number; radius?: number; locked?: boolean }) {
  const p = GAME_PALETTE[game]
  const r = radius ?? size * 0.28
  const id = `g-${game}`
  return (
    <View style={{ width: size, height: size, borderRadius: r, overflow: 'hidden', opacity: locked ? 0.55 : 1 }}>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Defs>
          <SvgGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={p.from} />
            <Stop offset="1" stopColor={p.to} />
          </SvgGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill={`url(#${id})`} />
        {/* soft highlight so the tiles read as objects, not flat swatches */}
        <Circle cx="22" cy="18" r="34" fill="#FFFFFF" opacity={0.12} />
        {game === 'LUDO' && <LudoMotif ink={p.ink} />}
        {game === 'CHESS' && <ChessMotif ink={p.ink} />}
        {game === 'SUDOKU' && <SudokuMotif ink={p.ink} />}
        {game === 'TICTACTOE' && <TttMotif ink={p.ink} />}
        {game === 'RPS' && <RpsMotif ink={p.ink} />}
        {game === 'CARROM' && <CarromMotif ink={p.ink} />}
      </Svg>
      {locked && (
        <View style={{ position: 'absolute', right: 6, bottom: 6, width: size * 0.3, height: size * 0.3, borderRadius: size * 0.09, backgroundColor: 'rgba(15,23,42,0.75)', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="lock-closed" size={size * 0.17} color="#fff" />
        </View>
      )}
    </View>
  )
}

function LudoMotif({ ink }: { ink: string }) {
  // four bases in the four corners, the cross between, a die in the middle
  const base = (x: number, y: number, c: string) => (
    <G key={c}>
      <Rect x={x} y={y} width="30" height="30" rx="7" fill={c} opacity={0.95} />
      <Rect x={x + 6} y={y + 6} width="18" height="18" rx="4" fill={ink} opacity={0.9} />
      <Circle cx={x + 11} cy={y + 11} r="2.6" fill={c} />
      <Circle cx={x + 19} cy={y + 11} r="2.6" fill={c} />
      <Circle cx={x + 11} cy={y + 19} r="2.6" fill={c} />
      <Circle cx={x + 19} cy={y + 19} r="2.6" fill={c} />
    </G>
  )
  return (
    <G>
      {base(10, 10, '#EF4444')}
      {base(60, 10, '#22C55E')}
      {base(10, 60, '#3B82F6')}
      {base(60, 60, '#FACC15')}
      <Rect x="41" y="10" width="18" height="80" fill={ink} opacity={0.22} />
      <Rect x="10" y="41" width="80" height="18" fill={ink} opacity={0.22} />
      <Rect x="36" y="36" width="28" height="28" rx="7" fill={ink} />
      <Circle cx="43" cy="43" r="3" fill="#0F172A" />
      <Circle cx="57" cy="43" r="3" fill="#0F172A" />
      <Circle cx="50" cy="50" r="3" fill="#0F172A" />
      <Circle cx="43" cy="57" r="3" fill="#0F172A" />
      <Circle cx="57" cy="57" r="3" fill="#0F172A" />
    </G>
  )
}

function ChessMotif({ ink }: { ink: string }) {
  // 4×4 chequer in the lower-right, a king silhouette standing on it
  const sq: React.ReactNode[] = []
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
    sq.push(<Rect key={`${r}${c}`} x={36 + c * 16} y={36 + r * 16} width="16" height="16" fill={(r + c) % 2 === 0 ? ink : '#1E293B'} opacity={(r + c) % 2 === 0 ? 0.9 : 0.8} />)
  }
  return (
    <G>
      {sq}
      {/* king: cross, crown, body, base */}
      <Path d="M30 14 h6 v6 h6 v6 h-6 v6 h-6 v-6 h-6 v-6 h6 z" fill={ink} />
      <Path d="M20 40 q13 -10 26 0 l-3 16 h-20 z" fill={ink} />
      <Path d="M22 58 h22 l3 14 h-28 z" fill={ink} />
      <Rect x="16" y="74" width="34" height="8" rx="3" fill={ink} />
    </G>
  )
}

function SudokuMotif({ ink }: { ink: string }) {
  const cells = [[0, 0, '5'], [1, 1, '3'], [2, 0, '8'], [1, 2, '1'], [0, 2, '9']] as const
  return (
    <G>
      <Rect x="18" y="18" width="64" height="64" rx="8" fill={ink} opacity={0.14} />
      {[1, 2].map((i) => <Line key={`v${i}`} x1={18 + i * 21.33} y1="18" x2={18 + i * 21.33} y2="82" stroke={ink} strokeWidth="2.2" opacity={0.95} />)}
      {[1, 2].map((i) => <Line key={`h${i}`} x1="18" y1={18 + i * 21.33} x2="82" y2={18 + i * 21.33} stroke={ink} strokeWidth="2.2" opacity={0.95} />)}
      <Rect x="18" y="18" width="64" height="64" rx="8" stroke={ink} strokeWidth="3" fill="none" />
      {cells.map(([c, r, d]) => (
        <SvgText key={`${c}${r}`} x={18 + c * 21.33 + 10.7} y={18 + r * 21.33 + 15.5} fontSize="15" fontWeight="800" fill={ink} textAnchor="middle">{d}</SvgText>
      ))}
    </G>
  )
}

function TttMotif({ ink }: { ink: string }) {
  return (
    <G>
      <Line x1="38" y1="16" x2="38" y2="84" stroke={ink} strokeWidth="4" strokeLinecap="round" opacity={0.85} />
      <Line x1="62" y1="16" x2="62" y2="84" stroke={ink} strokeWidth="4" strokeLinecap="round" opacity={0.85} />
      <Line x1="16" y1="38" x2="84" y2="38" stroke={ink} strokeWidth="4" strokeLinecap="round" opacity={0.85} />
      <Line x1="16" y1="62" x2="84" y2="62" stroke={ink} strokeWidth="4" strokeLinecap="round" opacity={0.85} />
      <Line x1="20" y1="20" x2="34" y2="34" stroke={ink} strokeWidth="5" strokeLinecap="round" />
      <Line x1="34" y1="20" x2="20" y2="34" stroke={ink} strokeWidth="5" strokeLinecap="round" />
      <Circle cx="50" cy="50" r="7.5" stroke={ink} strokeWidth="5" fill="none" />
      <Line x1="66" y1="66" x2="80" y2="80" stroke={ink} strokeWidth="5" strokeLinecap="round" />
      <Line x1="80" y1="66" x2="66" y2="80" stroke={ink} strokeWidth="5" strokeLinecap="round" />
    </G>
  )
}

function RpsMotif({ ink }: { ink: string }) {
  // rock (disc), paper (sheet), scissors (open V) in a ring
  return (
    <G>
      <Circle cx="34" cy="34" r="14" fill={ink} opacity={0.95} />
      <Rect x="54" y="20" width="26" height="30" rx="4" fill={ink} opacity={0.95} />
      <Line x1="60" y1="28" x2="74" y2="28" stroke="#0F172A" strokeWidth="2.5" opacity={0.35} />
      <Line x1="60" y1="35" x2="74" y2="35" stroke="#0F172A" strokeWidth="2.5" opacity={0.35} />
      <Line x1="60" y1="42" x2="70" y2="42" stroke="#0F172A" strokeWidth="2.5" opacity={0.35} />
      <Circle cx="40" cy="78" r="6" stroke={ink} strokeWidth="4" fill="none" />
      <Circle cx="58" cy="78" r="6" stroke={ink} strokeWidth="4" fill="none" />
      <Line x1="44" y1="73" x2="60" y2="54" stroke={ink} strokeWidth="4.5" strokeLinecap="round" />
      <Line x1="54" y1="73" x2="38" y2="54" stroke={ink} strokeWidth="4.5" strokeLinecap="round" />
    </G>
  )
}

function CarromMotif({ ink }: { ink: string }) {
  return (
    <G>
      <Rect x="14" y="14" width="72" height="72" rx="6" fill={ink} opacity={0.18} />
      <Rect x="20" y="20" width="60" height="60" rx="3" stroke={ink} strokeWidth="2" fill="none" opacity={0.8} />
      <Circle cx="50" cy="50" r="12" stroke={ink} strokeWidth="2" fill="none" opacity={0.8} />
      {([[24, 24], [76, 24], [24, 76], [76, 76]] as const).map(([x, y]) => <Circle key={`${x}${y}`} cx={x} cy={y} r="4" fill="#0F172A" opacity={0.6} />)}
      <Circle cx="50" cy="50" r="4" fill="#DC2626" />
      <Circle cx="42" cy="46" r="3.6" fill="#111827" />
      <Circle cx="58" cy="46" r="3.6" fill={ink} />
      <Circle cx="50" cy="58" r="3.6" fill="#111827" />
      <Circle cx="50" cy="72" r="5" fill="#F8FAFC" />
    </G>
  )
}

/** Square tile for lists and rows: the game's vector art, or a neutral archive tile for a retired game in history. */
export function GameTile({ game, size = 40 }: { game: HistoryGameType; size?: number }) {
  if (isRetiredGame(game)) {
    return (
      <LinearGradient colors={['#64748B', '#334155']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: size, height: size, borderRadius: size * 0.28, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="archive-outline" size={size * 0.5} color="#fff" />
      </LinearGradient>
    )
  }
  return <GameArt game={game} size={size} />
}
