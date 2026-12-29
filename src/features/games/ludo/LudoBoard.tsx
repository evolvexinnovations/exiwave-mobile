import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../../ui/components'
import { useTheme, BRAND } from '../../../ui/theme'
import { useGamesT } from '../ui'
import { usePlayerName, useNow, PlayerAvatar, TEAM_ACCENT } from '../roomUi'
import { toMs, isBotPlayer, botName, teamOf, type LudoView, type RoomPlayer, type RoomView } from '../roomTypes'
import { shownRoll } from './lastRoll'
import {
  BOARD, TRACK, HOME_COLUMN, BASE_ORIGIN, SEAT_COLORS, cellFor, pixelCenter, homeRestCenter,
  isStarTrackIndex, startSeatOf, type Cell
} from './geometry'
import { ludoCellFor, LUDO_MIN_AREA } from './fit'
import { Token3D, HomePin, Sparkle, shade } from './Token3D'
import {
  LUDO_LAYOUT, LUDO_STEP_MS, seatStatus, iAmAway, robotChance, ludoPath, homeArrivals, diceSpot, canRollNow, seatsAtTable,
  type LudoSeatStatus
} from './r1123Ludo'
import { playDiceSound, playHomeSound } from './sounds'
import { useR1123GamesT, type R1123GamesKey } from '../../../core/i18n/extra/r1123Games'

const TURN_MS = 30_000
const AWAY_TURN_MS = 4_000
const GREY = '#9CA3AF'
/** Perceived brightness check so dice pips stay readable on yellow. */
function isLight(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16)
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) > 170
}
/** Board chrome: warm wooden tray + dark cell outlines, like a printed Ludo board. */
const FRAME = '#F7995B'
const FRAME_EDGE = '#D97A44'
const OUTLINE = '#1F2937'
/** Turn-in squares get an arrow pointing into the home column: track index -> rotation (deg, 0 = right). */
const ENTRY_ARROW: Record<number, number> = { 50: 0, 11: 90, 24: 180, 37: 270 }

/** Pixel centre of a seat's token at a position (home → its centre triangle). */
function centreOf(seat: number, pos: number, token: number, cell: number): { x: number; y: number } {
  if (pos >= 57) return homeRestCenter(seat, cell)
  return pixelCenter(cellFor(seat, pos, token) as Cell, cell)
}

/**
 * Exi Ludo table (tester round 23 Nov, rows 37 and 112–116). Server-authoritative — it renders `view` and reports
 * taps: dice → onRoll(), legal token → onMove(i), "I'm back" → onBack().
 *
 *   ┌ seat 0 (red) card ─┬─ seat 1 (green) card ┐   players sit at their own yard's corner, photo + name +
 *   │        15×15 board (fills what's left)     │   colour; the latest roll of another player tumbles as a
 *   └ seat 3 (blue) ─ [ big dice ] ─ seat 2 ─────┘   small dice beside THEIR photo; my roll is the big dice.
 *   one-line event ticker
 *
 * The board takes the height left after the fixed strips (fit.ts / r1123Ludo.LUDO_LAYOUT), so the whole game fits a
 * 360×640 dp phone without scrolling. Tokens are 3-D SVG pawns that walk square by square; Home arrivals become a pin
 * marker with a one-second sparkle; away players show the Away symbol and the robot's n of 5; eliminated players are
 * announced and their tokens leave the board.
 */
export function LudoBoard({ room, view, busy, onRoll, onMove, onBack }:
  { room: RoomView; view: LudoView; busy: boolean; onRoll: () => void; onMove: (token: number) => void; onBack?: () => void }) {
  const t = useTheme()
  const g = useGamesT()
  const rg = useR1123GamesT()
  const name = usePlayerName()
  const [area, setArea] = useState<{ w: number; h: number } | null>(null)
  const cell = area ? ludoCellFor(area.w, area.h) : 0
  const size = cell * BOARD
  const mySeat = room.mySeat
  const seatPlayer = (s: number): RoomPlayer | undefined => room.players.find((p) => p.seat === s)
  const seatUsed = (s: number) => !!seatPlayer(s) || !!view.tokens[String(s)]
  const colorOf = (s: number) => (seatUsed(s) ? SEAT_COLORS[s] : GREY)
  const playerName = (p: RoomPlayer | undefined, s: number) => (p ? (isBotPlayer(p) ? botName(p.userId, p.displayName) : name(p.userId)) : `${g('rooms.seat')} ${s + 1}`)
  const myAway = iAmAway(view, mySeat)
  const myTurn = room.myTurn && view.turnSeat === mySeat && room.state === 'PLAYING'
  const canRoll = canRollNow(room, view, busy)
  const canMove = myTurn && view.phase === 'MOVE' && !busy
  const legal = new Set(canMove ? view.legalTokens : [])
  const roll = shownRoll(view)
  const now = useNow(room.state === 'PLAYING', 250)
  const endsAt = toMs(view.turnEndsAt)
  const turnLen = (view.away ?? []).includes(view.turnSeat) ? AWAY_TURN_MS : TURN_MS
  const remaining = endsAt ? Math.max(0, Math.min(1, (endsAt - now) / turnLen)) : null

  // ---- sounds: every new roll tumbles with a sound (mine louder); my tap plays at once, not again on the answer
  const tapSound = useRef(false)
  const lastRollKey = useRef<string | null>(roll?.key ?? null)
  useEffect(() => {
    if (!roll || roll.key === lastRollKey.current) return
    lastRollKey.current = roll.key
    const mine = roll.seat === mySeat
    if (mine && tapSound.current) { tapSound.current = false; return }
    playDiceSound(mine)
  }, [roll, mySeat])
  const doRoll = () => { tapSound.current = true; playDiceSound(true); onRoll() }

  // ---- Home arrivals → pin + 1 s sparkle (+ chime); eliminations → a notice
  const prevTokens = useRef(view.tokens)
  const [sparkles, setSparkles] = useState<Record<number, number>>({})
  const prevElim = useRef<number[]>(view.eliminated ?? [])
  const [notice, setNotice] = useState<{ seat: number; at: number } | null>(null)
  // Every server frame is a new object, so these timers are only cleared on unmount (not when the next frame lands).
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  useEffect(() => () => { timers.current.forEach(clearTimeout); timers.current = [] }, [])
  useEffect(() => {
    const arrived = homeArrivals(prevTokens.current, view.tokens)
    prevTokens.current = view.tokens
    const seats = Object.keys(arrived).map(Number)
    if (!seats.length) return
    // wait for the walk into the centre to finish before the burst
    timers.current.push(setTimeout(() => {
      setSparkles((s) => { const n = { ...s }; seats.forEach((x) => { n[x] = (n[x] ?? 0) + 1 }); return n })
      playHomeSound()
    }, 6 * LUDO_STEP_MS))
  }, [view.tokens])
  useEffect(() => {
    const next = view.eliminated ?? []
    const fresh = next.filter((s) => !prevElim.current.includes(s))
    prevElim.current = next
    if (!fresh.length) return
    const at = Date.now()
    setNotice({ seat: fresh[fresh.length - 1], at })
    timers.current.push(setTimeout(() => setNotice((cur) => (cur && cur.at === at ? null : cur)), 5000))
  }, [view.eliminated])

  // ---- tokens: stacks on one square spread out; tokens at Home are drawn as the seat's pin instead
  const sprites = useMemo(() => {
    const list: { key: string; seat: number; token: number; pos: number; x: number; y: number; color: string }[] = []
    for (let s = 0; s < 4; s++) {
      const arr = view.tokens[String(s)]
      if (!arr) continue
      arr.forEach((pos, i) => {
        const p = centreOf(s, pos, i, cell)
        list.push({ key: `${s}-${i}`, seat: s, token: i, pos, x: p.x, y: p.y, color: SEAT_COLORS[s] })
      })
    }
    const groups = new Map<string, typeof list>()
    for (const sp of list) {
      if (sp.pos >= 57) continue
      const k = `${Math.round(sp.x)},${Math.round(sp.y)}`
      const arr = groups.get(k) ?? []
      arr.push(sp)
      groups.set(k, arr)
    }
    const out: (typeof list[number] & { scale: number })[] = list.filter((sp) => sp.pos >= 57).map((sp) => ({ ...sp, scale: 1 }))
    groups.forEach((arr) => {
      if (arr.length === 1) { out.push({ ...arr[0], scale: 1 }); return }
      const r = cell * 0.22
      arr.forEach((sp, i) => {
        const a = (i / arr.length) * Math.PI * 2 - Math.PI / 2
        out.push({ ...sp, x: sp.x + Math.cos(a) * r, y: sp.y + Math.sin(a) * r, scale: arr.length > 2 ? 0.66 : 0.78 })
      })
    })
    return out.sort((a, b) => (a.seat === mySeat ? 1 : 0) - (b.seat === mySeat ? 1 : 0))
  }, [view.tokens, cell, mySeat])
  const homeCounts = [0, 1, 2, 3].map((s) => (view.tokens[String(s)] ?? []).filter((x) => x >= 57).length)

  // ---- players around the board: each at its own yard's corner
  const tableSeats = seatsAtTable(room.players, view)
  const cardFor = (s: number, side: 'left' | 'right') => {
    if (!tableSeats.includes(s)) return <View key={s} style={{ flex: 1 }} />
    const p = seatPlayer(s)
    const st = seatStatus(view, s, p ?? null, room.state === 'PLAYING')
    const showDice = roll && roll.seat === s && diceSpot(roll.seat, mySeat) === 'avatar'
    return (
      <PlayerCard key={s} side={side} seat={s} player={p} label={s === mySeat ? g('games.you') : playerName(p, s)}
        status={st} color={colorOf(s)} remaining={st.kind === 'turn' || st.robotNow ? remaining : null}
        team={room.mode === 'TEAM' && p ? teamOf(p) : null}
        dice={showDice ? { value: roll!.value, key: roll!.key } : null} rg={rg} />
    )
  }

  // ---- the big dice at the bottom centre: mine to roll on my turn (and my latest roll); otherwise whose turn it is
  const turnPlayer = seatPlayer(view.turnSeat)
  const myRollShown = roll && diceSpot(roll.seat, mySeat) === 'center'
  const bigValue = canRoll ? null : myRollShown ? roll!.value : null
  // Short: this sits in a 96-px column under the dice (the dice already shows the number to move).
  const centerLabel = canRoll ? rg('rg.play.tapToRoll')
    : canMove && view.dice ? rg('rg.play.pickShort')
    : myTurn ? '…'
    : room.state !== 'PLAYING' || view.phase === 'DONE' ? ''
    : rg(view.phase === 'MOVE' ? 'rg.play.moving' : 'rg.play.rolling').replace('{name}', playerName(turnPlayer, view.turnSeat))

  const last = view.log?.length ? view.log[view.log.length - 1] : null
  const ticker = last ? `${playerName(seatPlayer(last.seat), last.seat)} · ${logText(last.t, last.v, g, rg)}` : ''
  const noticePlayer = notice ? seatPlayer(notice.seat) : undefined
  const myStatus = mySeat != null ? seatStatus(view, mySeat, seatPlayer(mySeat) ?? null) : null
  const chance = myStatus ? robotChance(myStatus) : null

  return (
    <View style={{ flex: 1, gap: 6 }}>
      {/* top: the players whose yards are at the top (red, green) */}
      <Row gap={8} style={{ height: LUDO_LAYOUT.topStrip }}>
        {cardFor(0, 'left')}
        {cardFor(1, 'right')}
      </Row>

      {/* board — classic look: wooden frame, flat colour yards, outlined white track, stars and arrows */}
      <View style={{ flex: 1, minHeight: LUDO_MIN_AREA }} onLayout={(e) => { const { width: w, height: h } = e.nativeEvent.layout; setArea((a) => (a && Math.abs(a.w - w) < 1 && Math.abs(a.h - h) < 1 ? a : { w, h })) }}>
        {cell > 0 && (
          <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
            <View style={{ alignSelf: 'center', padding: Math.round(cell * 0.42), paddingBottom: Math.round(cell * 0.42) + 5, borderRadius: Math.round(cell * 1.1), backgroundColor: FRAME, shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 10 }}>
              <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: Math.round(cell * 0.9), borderBottomLeftRadius: Math.round(cell * 1.1), borderBottomRightRadius: Math.round(cell * 1.1), backgroundColor: FRAME_EDGE }} />
              <View style={{ width: size, height: size, backgroundColor: '#FFFFFF', borderRadius: Math.round(cell * 0.35), overflow: 'hidden', borderWidth: 1, borderColor: FRAME_EDGE }}>
                {BASE_ORIGIN.map(([r0, c0], s) => (
                  <View key={`base${s}`} style={{ position: 'absolute', left: c0 * cell, top: r0 * cell, width: 6 * cell, height: 6 * cell, backgroundColor: SEAT_COLORS[s], opacity: (view.eliminated ?? []).includes(s) ? 0.45 : 1 }}>
                    <View style={{ position: 'absolute', left: cell, top: cell, width: 4 * cell, height: 4 * cell, backgroundColor: '#FFFFFF', borderRadius: cell * 0.45, borderWidth: 1, borderColor: OUTLINE }}>
                      {[0, 1, 2, 3].map((i) => (
                        <View key={i} style={{ position: 'absolute', left: (i % 2 === 0 ? 1 : 3) * cell - cell * 0.46, top: (i < 2 ? 1 : 3) * cell - cell * 0.46, width: cell * 0.92, height: cell * 0.92, borderRadius: cell * 0.46, backgroundColor: shade(SEAT_COLORS[s], -0.08), borderWidth: 1, borderColor: OUTLINE, opacity: seatUsed(s) ? 0.55 : 0.35 }} />
                      ))}
                    </View>
                  </View>
                ))}
                {TRACK.map(([r, c], i) => {
                  const startSeat = startSeatOf(i)
                  const star = isStarTrackIndex(i)
                  const arrow = ENTRY_ARROW[i]
                  return (
                    <View key={`t${i}`} style={{ position: 'absolute', left: c * cell, top: r * cell, width: cell, height: cell, borderWidth: 0.75, borderColor: OUTLINE, backgroundColor: startSeat >= 0 ? SEAT_COLORS[startSeat] : '#FFFFFF', alignItems: 'center', justifyContent: 'center' }}>
                      {startSeat >= 0 && <Ionicons name="star" size={cell * 0.62} color="#FFFFFF" />}
                      {star && <Ionicons name="star" size={cell * 0.62} color="#111111" />}
                      {arrow != null && <Ionicons name="arrow-forward" size={cell * 0.55} color="#111111" style={{ transform: [{ rotate: `${arrow}deg` }] }} />}
                    </View>
                  )
                })}
                {HOME_COLUMN.map((col, s) => col.slice(0, 5).map(([r, c], i) => (
                  <View key={`h${s}-${i}`} style={{ position: 'absolute', left: c * cell, top: r * cell, width: cell, height: cell, backgroundColor: SEAT_COLORS[s], borderWidth: 0.75, borderColor: OUTLINE }} />
                )))}
                <View style={{ position: 'absolute', left: 6 * cell, top: 6 * cell, width: 3 * cell, height: 3 * cell, borderWidth: 0.75, borderColor: OUTLINE }}>
                  <View style={{ position: 'absolute', left: 0, top: 0, width: 0, height: 0, borderTopWidth: 1.5 * cell, borderBottomWidth: 1.5 * cell, borderLeftWidth: 1.5 * cell, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: SEAT_COLORS[0] }} />
                  <View style={{ position: 'absolute', left: 0, top: 0, width: 0, height: 0, borderLeftWidth: 1.5 * cell, borderRightWidth: 1.5 * cell, borderTopWidth: 1.5 * cell, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: SEAT_COLORS[1] }} />
                  <View style={{ position: 'absolute', left: 1.5 * cell, top: 0, width: 0, height: 0, borderTopWidth: 1.5 * cell, borderBottomWidth: 1.5 * cell, borderRightWidth: 1.5 * cell, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderRightColor: SEAT_COLORS[2] }} />
                  <View style={{ position: 'absolute', left: 0, top: 1.5 * cell, width: 0, height: 0, borderLeftWidth: 1.5 * cell, borderRightWidth: 1.5 * cell, borderBottomWidth: 1.5 * cell, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: SEAT_COLORS[3] }} />
                </View>
                {/* tokens (3-D pawns walking square by square) */}
                {sprites.map((sp) => (
                  <TokenSprite key={sp.key} seat={sp.seat} token={sp.token} pos={sp.pos} cell={cell} x={sp.x} y={sp.y} size={cell * 0.98 * sp.scale} color={sp.color}
                    legal={sp.seat === mySeat && legal.has(sp.token)} mine={sp.seat === mySeat} onPress={() => onMove(sp.token)} />
                ))}
                {/* Home: one pin per seat with the count, sparkling for a second on each arrival */}
                {homeCounts.map((n, s) => {
                  if (n <= 0) return null
                  const c = homeRestCenter(s, cell)
                  const pin = cell * 0.95
                  return (
                    <View key={`pin${s}`} pointerEvents="none" style={{ position: 'absolute', left: c.x, top: c.y, zIndex: 5 }}>
                      {sparkles[s] ? <Sparkle size={cell * 1.2} color={SEAT_COLORS[s]} burstKey={sparkles[s]} /> : null}
                      <PinPop burstKey={sparkles[s] ?? 0} style={{ position: 'absolute', left: -pin / 2, top: -pin * 1.25 }}>
                        <HomePin size={pin} color={SEAT_COLORS[s]} count={n} />
                      </PinPop>
                    </View>
                  )
                })}
              </View>
            </View>
          </View>
        )}
        {/* my away banner (with "I'm back") / eliminated / someone else eliminated */}
        {myStatus?.kind === 'eliminated' ? (
          <Banner icon="close-circle" color={t.colors.danger} text={rg('rg.play.youEliminated').replace(/\{max\}/g, String(myStatus.maxRobotTurns))} />
        ) : myAway && chance ? (
          <Banner icon="moon" color="#F59E0B" text={rg('rg.play.youAway').replace('{n}', String(chance.used)).replace(/\{max\}/g, String(chance.max))}
            action={onBack ? { label: rg('rg.play.imBack'), onPress: onBack } : undefined} />
        ) : notice && notice.seat !== mySeat ? (
          <Banner icon="person-remove" color={t.colors.danger} title={rg('rg.play.elimNotice').replace('{name}', playerName(noticePlayer, notice.seat))} text={rg('rg.play.elimNoticeBody')} />
        ) : null}
      </View>

      {/* bottom: blue and yellow yards' players with the big dice between them */}
      <Row gap={6} style={{ height: LUDO_LAYOUT.bottomStrip, alignItems: 'center' }}>
        {cardFor(3, 'left')}
        <View style={{ width: 96, alignItems: 'center', justifyContent: 'center', gap: 3 }}>
          {canRoll || myRollShown || (myTurn && view.phase === 'MOVE') ? (
            <View style={{ padding: 4, borderRadius: 18, backgroundColor: canRoll ? `${colorOf(view.turnSeat)}26` : 'transparent', borderWidth: canRoll ? 2 : 0, borderColor: colorOf(mySeat ?? 0), shadowColor: colorOf(mySeat ?? 0), shadowOpacity: canRoll ? 0.8 : 0, shadowRadius: 14, shadowOffset: { width: 0, height: 0 }, elevation: canRoll ? 8 : 0 }}>
              <Dice value={bigValue} rollKey={canRoll ? undefined : roll?.key} enabled={canRoll} onPress={doRoll} color={colorOf(mySeat ?? 0)} size={58} showLabel={false} />
            </View>
          ) : (
            <View style={{ width: 58, height: 58, borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colorOf(view.turnSeat), alignItems: 'center', justifyContent: 'center', opacity: 0.8 }}>
              <Ionicons name="hourglass-outline" size={22} color={colorOf(view.turnSeat)} />
            </View>
          )}
          {/* Long names ("Pixel is moving…") and other languages shrink to fit instead of being cut off. */}
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ width: 96, color: canRoll ? colorOf(mySeat ?? 0) : t.colors.textMuted, fontSize: 10.5, lineHeight: 13, fontWeight: '700', textAlign: 'center' }}>{centerLabel}</Text>
        </View>
        {cardFor(2, 'right')}
      </Row>

      {/* one-line event ticker */}
      <View style={{ height: LUDO_LAYOUT.ticker, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 11, backgroundColor: t.colors.card, borderWidth: 0.5, borderColor: t.colors.border }}>
        <Txt size="xs" numberOfLines={1} muted>{ticker}</Txt>
      </View>
    </View>
  )
}

function logText(type: string, v: number | undefined, g: ReturnType<typeof useGamesT>, rg: (k: R1123GamesKey) => string): string {
  switch (type) {
    case 'roll': return `${g('rooms.logRoll')} ${v ?? ''}`
    case 'capture': return g('rooms.logCapture')
    case 'home': return g('rooms.logHome')
    case 'move': return g('rooms.logMove')
    case 'noMove': return g('rooms.noMove')
    case 'threeSixes': return g('rooms.logThreeSixes')
    case 'timeout': return g('rooms.logTimeout')
    case 'left': return g('rooms.left')
    case 'finished': return g('rooms.finishedOrder')
    case 'away': return rg('rg.log.away')
    case 'robot': return `${rg('rg.log.robot')}${v ? ` (${v}/5)` : ''}`
    case 'eliminated': return rg('rg.log.eliminated')
    case 'back': return rg('rg.log.back')
    default: return type
  }
}

// ---------------------------------------------------------------- player card

function PlayerCard({ side, seat, player, label, status, color, remaining, team, dice, rg }: {
  side: 'left' | 'right'; seat: number; player: RoomPlayer | undefined; label: string; status: LudoSeatStatus; color: string
  remaining: number | null; team: number | null; dice: { value: number; key: string } | null; rg: (k: R1123GamesKey) => string
}) {
  const t = useTheme()
  const active = status.kind === 'turn' || status.robotNow
  const out = status.kind === 'eliminated' || status.kind === 'left'
  const chance = robotChance(status)
  let line: string
  let lineColor: string = t.colors.textMuted
  let icon: keyof typeof Ionicons.glyphMap | null = 'home'
  switch (status.kind) {
    case 'away': line = status.robotNow ? `${rg('rg.play.robotNow')} ${chance.used}/${chance.max}` : `${rg('rg.play.away')} · ${rg('rg.play.robot').replace('{n}', String(chance.used)).replace('{max}', String(chance.max))}`; lineColor = '#F59E0B'; icon = 'moon'; break
    case 'eliminated': line = rg('rg.play.eliminated'); lineColor = t.colors.danger; icon = 'close-circle'; break
    case 'left': line = rg('rg.play.left'); icon = 'exit-outline'; break
    case 'finished': line = rg('rg.play.finished').replace('{n}', String(status.place ?? 1)); lineColor = BRAND.green; icon = 'trophy'; break
    default: line = rg('rg.play.home').replace('{n}', String(status.home)).replace('{m}', String(status.total)); if (active) lineColor = color
  }
  const avatar = 34
  const accent = team != null ? TEAM_ACCENT[team] : null
  return (
    <View style={{ flex: 1, height: '100%', maxHeight: LUDO_LAYOUT.topStrip, minWidth: 0, borderRadius: 14, paddingHorizontal: 7, flexDirection: side === 'left' ? 'row' : 'row-reverse', alignItems: 'center', gap: 7, overflow: 'hidden',
      backgroundColor: active ? `${color}1F` : accent ? `${accent}0D` : t.colors.card, borderWidth: active ? 2 : 0.5, borderColor: active ? color : accent ? `${accent}66` : t.colors.border, opacity: out ? 0.6 : 1 }}>
      <View collapsable={false}>
        <View style={{ borderRadius: avatar / 2 + 3, borderWidth: 2.5, borderColor: color, padding: 1 }}>
          {player ? <PlayerAvatar id={player.userId} name={label} size={avatar} bot={isBotPlayer(player)} /> : <View style={{ width: avatar, height: avatar, borderRadius: avatar / 2, backgroundColor: t.colors.surfaceAlt }} />}
        </View>
        {/* Away symbol (moon) instead of the normal online look; robot chip while it plays; cross when out */}
        {(status.kind === 'away' || status.kind === 'eliminated') && (
          <View style={{ position: 'absolute', ...(side === 'left' ? { left: -3 } : { right: -3 }), bottom: -3, width: 18, height: 18, borderRadius: 9, backgroundColor: status.kind === 'away' ? '#F59E0B' : t.colors.danger, borderWidth: 2, borderColor: t.colors.card, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={status.kind === 'away' ? (status.robotNow ? 'hardware-chip' : 'moon') : 'close'} size={10} color="#fff" />
          </View>
        )}
      </View>
      {/* the latest roll of this player, tumbling right beside their photo */}
      {dice && <Dice value={dice.value} rollKey={dice.key} enabled={false} onPress={() => undefined} color={color} size={24} showLabel={false} tint={color} />}
      <View style={{ flex: 1, minWidth: 0, alignItems: side === 'left' ? 'flex-start' : 'flex-end' }}>
        <Txt size="sm" weight="800" numberOfLines={1} style={{ maxWidth: '100%' }}>{label}</Txt>
        <Row gap={3} style={{ alignItems: 'center', flexDirection: side === 'left' ? 'row' : 'row-reverse' }}>
          {icon && <Ionicons name={icon} size={11} color={lineColor} />}
          <Txt size="xs" weight={active || status.kind !== 'idle' ? '700' : '500'} numberOfLines={1} color={lineColor} style={{ flexShrink: 1, fontSize: 11 }}>{line}</Txt>
        </Row>
      </View>
      {remaining != null && (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: 'rgba(0,0,0,0.08)' }}>
          <View style={{ width: `${Math.max(2, remaining * 100)}%`, height: '100%', backgroundColor: remaining < 0.25 ? BRAND.pink : color, alignSelf: side === 'left' ? 'flex-start' : 'flex-end' }} />
        </View>
      )}
    </View>
  )
}

function Banner({ icon, color, title, text, action }: { icon: keyof typeof Ionicons.glyphMap; color: string; title?: string; text: string; action?: { label: string; onPress: () => void } }) {
  const t = useTheme()
  return (
    <View style={{ position: 'absolute', left: 4, right: 4, top: 4, borderRadius: 14, padding: 10, backgroundColor: t.colors.card, borderWidth: 1.5, borderColor: color, flexDirection: 'row', alignItems: 'center', gap: 10, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 12, zIndex: 20 }} accessibilityLiveRegion="polite">
      <Ionicons name={icon} size={22} color={color} />
      <View style={{ flex: 1 }}>
        {title && <Txt size="sm" weight="800">{title}</Txt>}
        <Txt size="xs" weight="600">{text}</Txt>
      </View>
      {action && (
        <Pressable onPress={action.onPress} accessibilityRole="button" hitSlop={6} style={{ minHeight: 36, paddingHorizontal: 12, borderRadius: 18, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
          <Txt size="sm" weight="800" color="#fff">{action.label}</Txt>
        </Pressable>
      )}
    </View>
  )
}

/** The pin pops in (spring) whenever its seat's Home count goes up. */
function PinPop({ burstKey, style, children }: { burstKey: number; style: object; children: React.ReactNode }) {
  const [s] = useState(() => new Animated.Value(1))
  useEffect(() => {
    if (!burstKey) return
    s.setValue(0.2)
    Animated.spring(s, { toValue: 1, friction: 4, tension: 120, useNativeDriver: true }).start()
  }, [burstKey, s])
  return <Animated.View style={[style, { transform: [{ scale: s }] }]}>{children}</Animated.View>
}

// ---------------------------------------------------------------- token

const TokenSprite = memo(function TokenSprite({ seat, token, pos, cell, x, y, size, color, legal, mine, onPress }:
  { seat: number; token: number; pos: number; cell: number; x: number; y: number; size: number; color: string; legal: boolean; mine: boolean; onPress: () => void }) {
  const [xy] = useState(() => new Animated.ValueXY({ x, y }))
  const [hop] = useState(() => new Animated.Value(0))
  const [pulse] = useState(() => new Animated.Value(1))
  const [fade] = useState(() => new Animated.Value(pos >= 57 ? 0 : 1))
  const prev = useRef({ pos, cell })
  useEffect(() => {
    const from = prev.current
    prev.current = { pos, cell }
    // Board resized (rotation / first layout): jump, don't walk.
    if (from.cell !== cell || from.pos === pos) {
      if (from.cell !== cell) xy.setValue({ x, y }); else Animated.spring(xy, { toValue: { x, y }, friction: 7, tension: 60, useNativeDriver: true }).start()
      fade.setValue(pos >= 57 ? 0 : 1)
      return
    }
    // Row 114: walk the dice value one square at a time (with a little hop), then settle on the exact spot.
    const path = ludoPath(from.pos, pos)
    const points = path.slice(0, -1).map((p) => centreOf(seat, p, token, cell))
    points.push({ x, y })
    const steps = points.map((pt) => Animated.parallel([
      Animated.timing(xy, { toValue: pt, duration: path.length > 1 ? LUDO_STEP_MS : 320, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.sequence([
        Animated.timing(hop, { toValue: 1, duration: (path.length > 1 ? LUDO_STEP_MS : 320) / 2, useNativeDriver: true }),
        Animated.timing(hop, { toValue: 0, duration: (path.length > 1 ? LUDO_STEP_MS : 320) / 2, useNativeDriver: true })
      ])
    ]))
    fade.setValue(1)
    const anim = Animated.sequence([...steps, ...(pos >= 57 ? [Animated.timing(fade, { toValue: 0, duration: 200, useNativeDriver: true })] : [])])
    anim.start()
    return () => anim.stop()
  }, [pos, cell, x, y, seat, token, xy, hop, fade])
  useEffect(() => {
    if (!legal) { pulse.setValue(1); return }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1.16, duration: 450, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 1, duration: 450, easing: Easing.inOut(Easing.quad), useNativeDriver: true })
    ]))
    loop.start()
    return () => loop.stop()
  }, [legal, pulse])
  // The whole hit area is the touch target; the glow is drawn inside the SVG under the pawn.
  const hit = Math.max(size * 1.6, 36)
  const lift = hop.interpolate({ inputRange: [0, 1], outputRange: [0, -cell * 0.35] })
  return (
    <Animated.View pointerEvents={legal ? 'box-none' : 'none'} style={{ position: 'absolute', left: -hit / 2, top: -hit / 2, width: hit, height: hit, alignItems: 'center', justifyContent: 'center', opacity: fade, transform: [{ translateX: xy.x }, { translateY: xy.y }], zIndex: legal ? 3 : mine ? 2 : 1 }}>
      <Pressable onPress={legal ? onPress : undefined} disabled={!legal} hitSlop={8} accessibilityRole="button" accessibilityState={{ disabled: !legal }} style={{ width: hit, height: hit, alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View style={{ marginTop: -size * 0.28, transform: [{ translateY: lift }, { scale: pulse }] }}>
          <Token3D size={size} color={color} glow={legal} />
        </Animated.View>
      </Pressable>
    </Animated.View>
  )
})

// ---------------------------------------------------------------- dice

const PIPS: Record<number, [number, number][]> = {
  1: [[1, 1]],
  2: [[0, 0], [2, 2]],
  3: [[0, 0], [1, 1], [2, 2]],
  4: [[0, 0], [0, 2], [2, 0], [2, 2]],
  5: [[0, 0], [0, 2], [1, 1], [2, 0], [2, 2]],
  6: [[0, 0], [0, 2], [1, 0], [1, 2], [2, 0], [2, 2]]
}

/**
 * Dice face. When the server's `value` changes the die tumbles for ~600ms (cycling faces in a fixed
 * order — purely cosmetic) and then shows the SERVER value; nothing here invents an outcome.
 * `tint` colours the edge of a non-interactive die (another player's roll beside their photo).
 */
export function Dice({ value, rollKey, enabled, onPress, color, size = 52, showLabel = true, tint }: { value: number | null; rollKey?: string | number; enabled: boolean; onPress: () => void; color: string; size?: number; showLabel?: boolean; tint?: string }) {
  const t = useTheme()
  const g = useGamesT()
  const [spin] = useState(() => new Animated.Value(0))
  const [shown, setShown] = useState<number | null>(value)
  const [rolling, setRolling] = useState(false)
  const [prev, setPrev] = useState<number | null>(value)
  const [prevKey, setPrevKey] = useState(rollKey)
  const [rollId, setRollId] = useState(0)
  if (value !== prev || rollKey !== prevKey) {
    setPrev(value)
    setPrevKey(rollKey)
    if (value == null) setShown(null)
    else { setRolling(true); setRollId((n) => n + 1) }
  }
  useEffect(() => {
    if (rollId === 0 || value == null) return
    spin.setValue(0)
    Animated.timing(spin, { toValue: 1, duration: 600, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start()
    let step = 0
    const timer = setInterval(() => { step++; setShown(((step % 6) + 1)); if (step >= 7) { clearInterval(timer); setShown(value); setRolling(false) } }, 80)
    return () => clearInterval(timer)
  }, [rollId, value, spin])
  // An idle "tap me" wobble on the big dice while it's mine to roll.
  const [wobble] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (!enabled) { wobble.setValue(0); return }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(wobble, { toValue: 1, duration: 140, useNativeDriver: true }),
      Animated.timing(wobble, { toValue: -1, duration: 220, useNativeDriver: true }),
      Animated.timing(wobble, { toValue: 0, duration: 140, useNativeDriver: true }),
      Animated.delay(900)
    ]))
    loop.start()
    return () => loop.stop()
  }, [enabled, wobble])
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] })
  const tilt = wobble.interpolate({ inputRange: [-1, 1], outputRange: ['-9deg', '9deg'] })
  const scale = spin.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.25, 1] })
  const pip = size * 0.16
  const faceBg = enabled ? color : t.dark ? '#EDEFF3' : '#FFFFFF'
  const pipColor = enabled ? (isLight(color) ? '#111827' : '#fff') : '#111827'
  return (
    <Pressable onPress={enabled ? onPress : undefined} disabled={!enabled} accessibilityRole="button" accessibilityLabel={g('rooms.rollDice')} accessibilityState={{ disabled: !enabled }} hitSlop={6} style={{ alignItems: 'center', gap: 2, minWidth: showLabel ? 56 : undefined }}>
      <Animated.View style={{ width: size, height: size, borderRadius: size * 0.22, backgroundColor: faceBg, borderWidth: tint ? 1.5 : 1, borderColor: tint ?? (enabled ? 'rgba(255,255,255,0.6)' : t.colors.border), transform: [{ rotate }, { rotate: tilt }, { scale }], alignItems: 'center', justifyContent: 'center', elevation: enabled ? 4 : 2, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 3, shadowOffset: { width: 0, height: 2 } }}>
        {shown == null ? <Ionicons name="dice-outline" size={size * 0.55} color={pipColor} /> : (
          <View style={{ width: size * 0.7, height: size * 0.7 }}>
            {PIPS[shown]?.map(([r, c], i) => (
              <View key={i} style={{ position: 'absolute', left: c * (size * 0.7 - pip) / 2, top: r * (size * 0.7 - pip) / 2, width: pip, height: pip, borderRadius: pip / 2, backgroundColor: pipColor }} />
            ))}
          </View>
        )}
      </Animated.View>
      {showLabel && <Txt size="xs" weight="700" color={enabled ? color : t.colors.textFaint}>{rolling ? g('rooms.rolling') : enabled ? g('rooms.rollDice') : ''}</Txt>}
    </Pressable>
  )
}
