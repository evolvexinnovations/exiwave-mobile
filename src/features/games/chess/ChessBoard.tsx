import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Animated, Easing, Modal, Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { Txt, Row } from '../../../ui/components'
import { useTheme, BRAND } from '../../../ui/theme'
import { useGamesT } from '../ui'
import { usePlayerName, useNow, PlayerAvatar, BotBadge, DifficultyChip } from '../roomUi'
import { toMs, isBotPlayer, type ChessColor, type ChessView, type RoomPlayer, type RoomView } from '../roomTypes'
import { Piece, type PieceCode } from './pieces'

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
/** Classic wooden set: maple and walnut squares (same in light and dark app themes — it's a game surface). */
const WOOD = { light: '#EBD3A8', dark: '#B58654', lightOn: '#F2DE86', darkOn: '#CDA445' }
const FRAME = ['#8A5A33', '#5E3A1E'] as const
const FRAME_LINE = '#3E2412'
const AMBER = '#E0A458'
const CREAM = '#F6E7CB'
const PROMOTIONS: { code: 'q' | 'r' | 'b' | 'n'; label: 'bg.queen' | 'bg.rook' | 'bg.bishop' | 'bg.knight' }[] = [
  { code: 'q', label: 'bg.queen' }, { code: 'r', label: 'bg.rook' }, { code: 'b', label: 'bg.bishop' }, { code: 'n', label: 'bg.knight' }
]
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }

/** Board from the placement field of a FEN: map square ("e4") → piece code. */
export function parseFen(fen: string): Record<string, PieceCode> {
  const out: Record<string, PieceCode> = {}
  const rows = (fen.split(' ')[0] ?? '').split('/')
  rows.forEach((row, i) => {
    const rank = 8 - i
    let file = 0
    for (const ch of row) {
      if (/\d/.test(ch)) { file += Number(ch); continue }
      if (file < 8) out[`${FILES[file]}${rank}`] = ch as PieceCode
      file++
    }
  })
  return out
}
function isWhite(code: PieceCode): boolean { return code === code.toUpperCase() }
export function fmtClock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(s / 60)
  return `${m}:${String(s % 60).padStart(2, '0')}`
}

/**
 * Chess board — server-authoritative. Renders `view` (FEN, legal map, clocks, last move, check) and reports
 * intents: onMove(from, to, promotion?), onResign, onOfferDraw, onAcceptDraw, onDeclineDraw. The board is
 * always shown from the player's side; the clocks tick client-side from `turnStartedAt`.
 */
export function ChessBoard({ room, view, busy, onMove, onResign, onOfferDraw, onAcceptDraw, onDeclineDraw }:
  { room: RoomView; view: ChessView; busy: boolean; onMove: (from: string, to: string, promotion?: 'q' | 'r' | 'b' | 'n') => void; onResign: () => void; onOfferDraw: () => void; onAcceptDraw: () => void; onDeclineDraw: () => void }) {
  const t = useTheme()
  const g = useGamesT()
  const name = usePlayerName()
  const { width } = useWindowDimensions()
  // Leave room for the wooden frame (≈ 0.28 cell per side) inside the screen width.
  const cell = Math.floor(Math.min(width - 24, 500) / 8.56)
  const boardSize = cell * 8
  const framePad = Math.round(cell * 0.28)
  const me: ChessColor = view.mySide ?? (room.mySeat === 1 ? 'b' : 'w')
  const flipped = me === 'b'
  const myTurn = room.state === 'PLAYING' && view.turn === me && !view.result
  const pieces = useMemo(() => parseFen(view.fen), [view.fen])
  const [selected, setSelected] = useState<string | null>(null)
  const [promo, setPromo] = useState<{ from: string; to: string } | null>(null)
  const [movesOpen, setMovesOpen] = useState(false)
  // A new position clears the selection (adjusted while rendering, not in an effect).
  const [selFen, setSelFen] = useState(view.fen)
  if (selFen !== view.fen) { setSelFen(view.fen); setSelected(null) }
  const legalFrom = selected && myTurn ? view.legal[selected] ?? [] : []
  const legalSet = new Set(legalFrom)
  const seatOf = (c: ChessColor): RoomPlayer | undefined => room.players.find((p) => p.seat === (c === 'w' ? 0 : 1))
  const opp = seatOf(me === 'w' ? 'b' : 'w')
  const mine = seatOf(me)
  const colors = WOOD
  const kingSquare = view.inCheck ? Object.keys(pieces).find((sq) => pieces[sq] === (view.turn === 'w' ? 'K' : 'k')) ?? null : null
  // clocks
  const now = useNow(room.state === 'PLAYING' && !view.result, 200)
  const turnStart = toMs(view.turnStartedAt) ?? now
  const clockFor = (c: ChessColor) => (view.clocks ? (view.turn === c && !view.result ? Math.max(0, view.clocks[c] - (now - turnStart)) : view.clocks[c]) : null)

  const tap = (sq: string) => {
    if (!myTurn || busy) return
    const piece = pieces[sq]
    if (selected && legalSet.has(sq)) {
      const moving = pieces[selected]
      const lastRank = sq.endsWith(me === 'w' ? '8' : '1')
      if (moving && moving.toLowerCase() === 'p' && lastRank) { setPromo({ from: selected, to: sq }); return }
      onMove(selected, sq); setSelected(null); return
    }
    if (piece && isWhite(piece) === (me === 'w') && view.legal[sq]) { setSelected(sq === selected ? null : sq); return }
    setSelected(null)
  }
  const confirmResign = () => Alert.alert(g('bg.resignConfirm'), g('bg.resignHint'), [
    { text: g('rooms.cancel'), style: 'cancel' }, { text: g('bg.resign'), style: 'destructive', onPress: onResign }
  ])
  const confirmDraw = () => Alert.alert(g('bg.offerDrawConfirm'), g('bg.offerDrawHint'), [
    { text: g('rooms.cancel'), style: 'cancel' }, { text: g('bg.offerDraw'), onPress: onOfferDraw }
  ])
  const myOffer = view.drawOffer != null && view.drawOffer === room.mySeat
  const theirOffer = view.drawOffer != null && view.drawOffer !== room.mySeat
  const status = view.result ? null
    : theirOffer ? `${opp ? name(opp.userId) : '…'} ${g('bg.offersDraw')}`
    : myOffer ? g('bg.drawOffered')
    : myTurn ? (view.inCheck ? `${g('bg.check')} · ${g('games.yourMove')}` : g('games.yourMove'))
    : opp && isBotPlayer(opp) ? g('bg.thinking') : `${opp ? name(opp.userId) : '…'} · ${g('games.theirMove')}`

  // squares in display order (row 0 at the top)
  const squares: string[] = []
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    const file = flipped ? 7 - f : f
    const rank = flipped ? r + 1 : 8 - r
    squares.push(`${FILES[file]}${rank}`)
  }
  const posOf = (sq: string) => {
    const f = FILES.indexOf(sq[0]); const rk = Number(sq[1])
    return { x: (flipped ? 7 - f : f) * cell, y: (flipped ? rk - 1 : 8 - rk) * cell }
  }
  const last = view.lastMove

  return (
    <View style={{ gap: 10 }}>
      <SideBar player={opp} color={me === 'w' ? 'b' : 'w'} room={room} clock={clockFor(me === 'w' ? 'b' : 'w')} active={!view.result && view.turn !== me} captured={view.captured} />

      {/* board: walnut frame around maple/walnut squares */}
      <LinearGradient colors={FRAME} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ alignSelf: 'center', padding: framePad, borderRadius: framePad + 8, borderWidth: 1, borderColor: FRAME_LINE, shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 10 }}>
      <View style={{ width: boardSize, height: boardSize, borderRadius: 6, overflow: 'hidden', borderWidth: 1, borderColor: FRAME_LINE }}>
        {squares.map((sq, i) => {
          const f = i % 8; const r = Math.floor(i / 8)
          const fileIdx = FILES.indexOf(sq[0]); const rank = Number(sq[1])
          const lightSq = (fileIdx + rank) % 2 === 1
          const isLast = !!last && (last.from === sq || last.to === sq)
          const bg = isLast ? (lightSq ? colors.lightOn : colors.darkOn) : lightSq ? colors.light : colors.dark
          const coordColor = lightSq ? colors.dark : colors.light
          return (
            <Pressable key={sq} onPress={() => tap(sq)} accessibilityLabel={sq} style={{ position: 'absolute', left: f * cell, top: r * cell, width: cell, height: cell, backgroundColor: bg }}>
              {sq === selected && <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(255,214,102,0.55)' }} />}
              {sq === kingSquare && <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(239,68,68,0.55)', borderRadius: cell / 2 }} />}
              {f === 0 && <Txt style={{ position: 'absolute', left: 2, top: 1, fontSize: Math.max(8, cell * 0.22), lineHeight: Math.max(10, cell * 0.28), fontWeight: '700', color: coordColor }}>{rank}</Txt>}
              {r === 7 && <Txt style={{ position: 'absolute', right: 2, bottom: 0, fontSize: Math.max(8, cell * 0.22), lineHeight: Math.max(10, cell * 0.28), fontWeight: '700', color: coordColor }}>{sq[0]}</Txt>}
            </Pressable>
          )
        })}
        {/* pieces (above squares, taps fall through to the square) */}
        {Object.entries(pieces).map(([sq, code]) => {
          const p = posOf(sq)
          const slideFrom = last && last.to === sq ? posOf(last.from) : null
          return <PieceSprite key={`${sq}-${code}`} code={code} x={p.x} y={p.y} fromX={slideFrom?.x ?? null} fromY={slideFrom?.y ?? null} size={cell} />
        })}
        {/* legal-move markers */}
        {legalFrom.map((sq) => {
          const p = posOf(sq)
          const capture = !!pieces[sq]
          return (
            <View key={`dot-${sq}`} pointerEvents="none" style={{ position: 'absolute', left: p.x, top: p.y, width: cell, height: cell, alignItems: 'center', justifyContent: 'center' }}>
              {capture
                ? <View style={{ width: cell * 0.92, height: cell * 0.92, borderRadius: cell * 0.46, borderWidth: cell * 0.09, borderColor: 'rgba(60,36,14,0.45)' }} />
                : <View style={{ width: cell * 0.3, height: cell * 0.3, borderRadius: cell * 0.15, backgroundColor: 'rgba(60,36,14,0.4)' }} />}
            </View>
          )
        })}
      </View>
      </LinearGradient>

      <SideBar player={mine} color={me} room={room} clock={clockFor(me)} active={!view.result && view.turn === me} captured={view.captured} you />

      {/* status + draw offer */}
      {status && (
        <View style={{ borderRadius: 14, padding: 10, backgroundColor: theirOffer ? 'rgba(224,164,88,0.12)' : t.colors.card, borderWidth: theirOffer ? 1 : 0.5, borderColor: theirOffer ? AMBER : t.colors.border, gap: 8 }}>
          <Row>
            <Ionicons name={theirOffer ? 'hand-left-outline' : view.inCheck && myTurn ? 'alert-circle' : myTurn ? 'play-circle' : 'hourglass-outline'} size={18} color={theirOffer ? AMBER : view.inCheck && myTurn ? '#EF4444' : myTurn ? BRAND.green : t.colors.textMuted} />
            <Txt weight="700" style={{ flex: 1 }} color={view.inCheck && myTurn ? '#EF4444' : myTurn && !theirOffer ? BRAND.green : undefined}>{status}</Txt>
          </Row>
          {theirOffer && (
            <Row>
              <Pressable disabled={busy} onPress={onDeclineDraw} accessibilityRole="button" style={{ flex: 1, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.surfaceAlt }}><Txt weight="700">{g('bg.declineDraw')}</Txt></Pressable>
              <Pressable disabled={busy} onPress={onAcceptDraw} accessibilityRole="button" style={{ flex: 1, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: AMBER }}><Txt weight="700" color="#fff">{g('bg.acceptDraw')}</Txt></Pressable>
            </Row>
          )}
        </View>
      )}

      {/* actions */}
      {!view.result && (
        <Row gap={8}>
          <ActionChip icon="list-outline" label={`${g('bg.moves')} · ${view.moves.length}`} onPress={() => setMovesOpen((v) => !v)} active={movesOpen} />
          <ActionChip icon="hand-left-outline" label={g('bg.offerDraw')} onPress={confirmDraw} disabled={busy || myOffer || !!(opp && isBotPlayer(opp))} />
          <ActionChip icon="flag-outline" label={g('bg.resign')} onPress={confirmResign} disabled={busy} danger />
        </Row>
      )}

      {(movesOpen || !!view.result) && <MoveList moves={view.moves} />}

      {/* promotion picker */}
      <Modal visible={!!promo} transparent animationType="fade" onRequestClose={() => setPromo(null)}>
        <Pressable onPress={() => setPromo(null)} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: t.colors.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, paddingBottom: 36, gap: 14 }}>
            <Txt weight="800" size="lg">{g('bg.promoteTo')}</Txt>
            <Row gap={10}>
              {PROMOTIONS.map((p) => (
                <Pressable key={p.code} accessibilityRole="button" onPress={() => { if (promo) onMove(promo.from, promo.to, p.code); setPromo(null); setSelected(null) }} style={({ pressed }) => [{ flex: 1, alignItems: 'center', gap: 6, paddingVertical: 12, borderRadius: 16, backgroundColor: t.colors.surface, borderWidth: 0.5, borderColor: t.colors.border }, pressed && { opacity: 0.7 }]}>
                  <Piece code={(me === 'w' ? p.code.toUpperCase() : p.code) as PieceCode} size={48} />
                  <Txt size="xs" weight="700" numberOfLines={1}>{g(p.label)}</Txt>
                </Pressable>
              ))}
            </Row>
          </View>
        </Pressable>
      </Modal>
    </View>
  )
}

// ---------------------------------------------------------------- pieces of the screen

const PieceSprite = memo(function PieceSprite({ code, x, y, fromX, fromY, size }: { code: PieceCode; x: number; y: number; fromX: number | null; fromY: number | null; size: number }) {
  const [slide] = useState(() => new Animated.ValueXY({ x: fromX != null ? fromX - x : 0, y: fromY != null ? fromY - y : 0 }))
  useEffect(() => {
    Animated.timing(slide, { toValue: { x: 0, y: 0 }, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start()
  }, [slide])
  return (
    <Animated.View pointerEvents="none" style={{ position: 'absolute', left: x, top: y, width: size, height: size, alignItems: 'center', justifyContent: 'center', transform: [{ translateX: slide.x }, { translateY: slide.y }] }}>
      <Piece code={code} size={size * 0.94} />
    </Animated.View>
  )
})

/** Player bar: avatar, name, captured pieces (with material edge) and the clock. */
function SideBar({ player, color, room, clock, active, captured, you }: { player: RoomPlayer | undefined; color: ChessColor; room: RoomView; clock: number | null; active: boolean; captured: ChessView['captured']; you?: boolean }) {
  const t = useTheme()
  const g = useGamesT()
  const name = usePlayerName()
  const taken = captured?.[color] ?? []
  const other = captured?.[color === 'w' ? 'b' : 'w'] ?? []
  const diff = taken.reduce((a, c) => a + (VALUE[c.toLowerCase()] ?? 0), 0) - other.reduce((a, c) => a + (VALUE[c.toLowerCase()] ?? 0), 0)
  const low = clock != null && clock < 30_000
  return (
    <Row style={{ borderRadius: 14, padding: 8, backgroundColor: t.colors.card, borderWidth: active ? 1.5 : 0.5, borderColor: active ? AMBER : t.colors.border, shadowColor: AMBER, shadowOpacity: active ? 0.5 : 0, shadowRadius: 10, shadowOffset: { width: 0, height: 0 }, elevation: active ? 5 : 0 }}>
      <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: color === 'w' ? '#F7F1E3' : '#2A2A2E', borderWidth: 1, borderColor: t.colors.border }} />
      {player ? <PlayerAvatar id={player.userId} name={name(player.userId)} size={34} bot={isBotPlayer(player)} /> : <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: t.colors.surfaceAlt }} />}
      <View style={{ flex: 1, gap: 2 }}>
        <Row gap={6} style={{ flexWrap: 'wrap' }}>
          <Txt weight="700" numberOfLines={1} style={{ flexShrink: 1 }}>{you ? g('games.you') : player ? name(player.userId) : '…'}</Txt>
        </Row>
        <Row gap={2} style={{ flexWrap: 'wrap', minHeight: 16 }}>
          {taken.length === 0 ? <Txt size="xs" faint>{color === 'w' ? g('bg.white') : g('bg.black')}</Txt> : taken.map((c, i) => <View key={i} style={{ marginLeft: i ? -5 : 0 }}><Piece code={c as PieceCode} size={16} /></View>)}
          {diff > 0 && <Txt size="xs" weight="700" muted style={{ marginLeft: 4 }}>+{diff}</Txt>}
        </Row>
      </View>
      {clock != null && (
        <View style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, minWidth: 72, alignItems: 'center', backgroundColor: active ? (low ? '#7F1D1D' : '#3A2616') : t.colors.surfaceAlt, borderWidth: active ? 1 : 0, borderColor: low ? '#EF4444' : AMBER }}>
          <Txt weight="800" size="lg" color={active ? (low ? '#FECACA' : CREAM) : t.colors.textMuted} style={{ fontVariant: ['tabular-nums'] }}>{fmtClock(clock)}</Txt>
        </View>
      )}
    </Row>
  )
}

function ActionChip({ icon, label, onPress, disabled, danger, active }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; disabled?: boolean; danger?: boolean; active?: boolean }) {
  const t = useTheme()
  const color = danger ? '#FCA5A5' : active ? AMBER : CREAM
  return (
    <Pressable onPress={disabled ? undefined : onPress} accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} style={({ pressed }) => [{ flex: 1, minHeight: 44, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 6, backgroundColor: '#3A2616', borderWidth: 1, borderColor: active ? AMBER : '#6B4426', opacity: disabled ? 0.45 : 1 }, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={16} color={color} />
      <Txt size="sm" weight="700" color={color} numberOfLines={1} style={{ flexShrink: 1 }}>{label}</Txt>
    </Pressable>
  )
}

/** SAN move list in numbered pairs, newest at the end (auto-scrolls there). */
export function MoveList({ moves }: { moves: string[] }) {
  const t = useTheme()
  const g = useGamesT()
  const ref = useRef<ScrollView>(null)
  useEffect(() => { ref.current?.scrollToEnd({ animated: true }) }, [moves.length])
  const pairs: [string, string | undefined][] = []
  for (let i = 0; i < moves.length; i += 2) pairs.push([moves[i], moves[i + 1]])
  return (
    <View style={{ borderRadius: 14, backgroundColor: t.colors.card, borderWidth: 0.5, borderColor: t.colors.border, padding: 10, gap: 6 }}>
      <Txt size="sm" weight="700" muted>{g('bg.moves')}</Txt>
      {pairs.length === 0 ? <Txt size="sm" faint>{g('bg.noMovesYet')}</Txt> : (
        <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
          {pairs.map(([w, b], i) => (
            <Row key={i} gap={4} style={{ paddingHorizontal: 8, height: 30, borderRadius: 8, backgroundColor: t.colors.surfaceAlt }}>
              <Txt size="xs" faint>{i + 1}.</Txt>
              <Txt size="sm" weight="700" style={{ fontVariant: ['tabular-nums'] }}>{w}</Txt>
              {b && <Txt size="sm" weight="700" muted style={{ fontVariant: ['tabular-nums'] }}>{b}</Txt>}
            </Row>
          ))}
        </ScrollView>
      )}
    </View>
  )
}
