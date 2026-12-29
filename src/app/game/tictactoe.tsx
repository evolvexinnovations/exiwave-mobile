import { memo, useEffect, useRef, useState } from 'react'
import { View, Pressable, Animated, Alert } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { LinearGradient } from 'expo-linear-gradient'
import { Screen, Txt, Row, Header, Loader } from '../../ui/components'
import { useTheme, BRAND } from '../../ui/theme'
import { useT, fill } from '../../core/i18n'
import { useGames } from '../../features/games/store'
import { useChallenge, useMatchContext, useGamesT, MatchHeader, ResultCard, MatchGate, GradientButton } from '../../features/games/ui'
import { ChallengePicker } from '../../features/games/ChallengePicker'
import { GAME_ROUTES, type Cell, type ChallengeView, type Mark, type TicTacToeState } from '../../features/games/types'

type Mode = 'exi' | 'two'

const LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6]
]

function winner(b: Cell[]): { who: Cell; line: number[] } | null {
  for (const l of LINES) {
    const [a, c, d] = l
    if (b[a] && b[a] === b[c] && b[a] === b[d]) return { who: b[a], line: l }
  }
  return null
}

// Minimax: O (Exi) maximizes, X minimizes.
function minimax(b: Cell[], turn: Mark): number {
  const w = winner(b)
  if (w) return w.who === 'O' ? 10 : -10
  if (b.every(Boolean)) return 0
  const scores: number[] = []
  b.forEach((cell, i) => {
    if (!cell) {
      const next = b.slice()
      next[i] = turn
      scores.push(minimax(next, turn === 'O' ? 'X' : 'O'))
    }
  })
  return turn === 'O' ? Math.max(...scores) : Math.min(...scores)
}

function bestMove(b: Cell[]): number {
  let best = -Infinity
  let move = -1
  b.forEach((cell, i) => {
    if (!cell) {
      const next = b.slice()
      next[i] = 'O'
      const score = minimax(next, 'X')
      if (score > best) { best = score; move = i }
    }
  })
  return move
}

/** Back that always works: opened from a notification or chat there is no screen to go back to. */
function useSafeBack() {
  const router = useRouter()
  return () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/games' as never))
}

export default function TicTacToe() {
  const { challenge } = useLocalSearchParams<{ challenge?: string }>()
  return challenge ? <OnlineTicTacToe id={challenge} /> : <LocalTicTacToe />
}

// ---------------------------------------------------------------- shared board

function Board({ board, line, onPress, disabled, size = 300 }: { board: Cell[]; line: number[] | null; onPress: (i: number) => void; disabled?: boolean; size?: number }) {
  const t = useTheme()
  const cell = (size - 16) / 3
  return (
    <View collapsable={false} style={{ width: size, height: size, flexDirection: 'row', flexWrap: 'wrap', gap: 8, opacity: disabled ? 0.85 : 1 }}>
      {board.map((c, i) => {
        const isWin = line?.includes(i)
        return (
          <Pressable key={i} onPress={() => onPress(i)} disabled={disabled} accessibilityRole="button" accessibilityLabel={c ?? `${i + 1}`} style={({ pressed }) => [{ width: cell, height: cell, borderRadius: 16, overflow: 'hidden' }, pressed && !c && { transform: [{ scale: 0.96 }] }]}>
            {isWin ? (
              <LinearGradient colors={BRAND.gradient} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                <MarkGlyph mark={c} color="#fff" size={cell} />
              </LinearGradient>
            ) : (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: t.dark ? `rgba(${BRAND.accentRgb},0.12)` : `rgba(${BRAND.accentRgb},0.07)`, borderWidth: 1, borderColor: `rgba(${BRAND.accentRgb},0.4)` }}>
                <MarkGlyph mark={c} color={c === 'X' ? '#22D3EE' : '#F472B6'} size={cell} />
              </View>
            )}
          </Pressable>
        )
      })}
    </View>
  )
}

/** X / O drawn as strokes (not glyphs), popping in when placed. */
const MarkGlyph = memo(function MarkGlyph({ mark, color, size }: { mark: Cell; color: string; size: number }) {
  const [pop] = useState(() => new Animated.Value(0.3))
  useEffect(() => {
    if (!mark) return
    pop.setValue(0.3)
    Animated.spring(pop, { toValue: 1, friction: 5, tension: 140, useNativeDriver: true }).start()
  }, [mark, pop])
  if (!mark) return null
  const s = size * 0.5
  const w = Math.max(5, size * 0.09)
  return (
    <Animated.View style={{ width: s, height: s, alignItems: 'center', justifyContent: 'center', transform: [{ scale: pop }] }}>
      {mark === 'O' ? <View style={{ width: s, height: s, borderRadius: s / 2, borderWidth: w, borderColor: color }} /> : (
        <>
          <View style={{ position: 'absolute', width: s * 1.25, height: w, borderRadius: w / 2, backgroundColor: color, transform: [{ rotate: '45deg' }] }} />
          <View style={{ position: 'absolute', width: s * 1.25, height: w, borderRadius: w / 2, backgroundColor: color, transform: [{ rotate: '-45deg' }] }} />
        </>
      )}
    </Animated.View>
  )
})

function ScoreChip({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <View style={{ alignItems: 'center', gap: 2 }}>
      <Txt size="xxl" weight="800" color={color}>{value}</Txt>
      <Txt size="xs" muted>{label}</Txt>
    </View>
  )
}

// ---------------------------------------------------------------- local play (vs Exi / two players)

function LocalTicTacToe() {
  const t = useTheme()
  const tr = useT()
  const g = useGamesT()
  const router = useRouter()
  const back = useSafeBack()
  const [mode, setMode] = useState<Mode>('exi')
  const [board, setBoard] = useState<Cell[]>(Array(9).fill(null))
  const [turn, setTurn] = useState<Mark>('X')
  const [score, setScore] = useState({ X: 0, O: 0, draw: 0 })
  const [picker, setPicker] = useState(false)

  const win = winner(board)
  const full = board.every(Boolean)
  const over = !!win || full

  function reset() { setBoard(Array(9).fill(null)); setTurn('X') }

  function commit(next: Cell[], justPlayed: Mark) {
    setBoard(next)
    const w = winner(next)
    if (w) { setScore((s) => ({ ...s, [w.who as Mark]: s[w.who as Mark] + 1 })); return }
    if (next.every(Boolean)) { setScore((s) => ({ ...s, draw: s.draw + 1 })); return }
    setTurn(justPlayed === 'X' ? 'O' : 'X')
  }

  function play(i: number) {
    if (board[i] || over) return
    if (mode === 'exi' && turn !== 'X') return
    const next = board.slice()
    next[i] = turn
    commit(next, turn)
  }

  useEffect(() => {
    if (mode !== 'exi' || turn !== 'O' || over) return
    const id = setTimeout(() => {
      const m = bestMove(board)
      if (m >= 0) {
        const next = board.slice()
        next[m] = 'O'
        commit(next, 'O')
      }
    }, 450)
    return () => clearTimeout(id)
  }, [turn, mode, board, over])

  const status = win
    ? (mode === 'exi' ? (win.who === 'X' ? tr('game.youWin') : tr('game.exiWins')) : `${win.who} ${tr('game.winsExcl')}`)
    : full ? tr('game.draw')
    : mode === 'exi' ? (turn === 'X' ? tr('game.yourTurn') : tr('game.exiThinking'))
    : `${turn}${tr('game.turnSuffix')}`

  return (
    <Screen>
      <Header title={tr('games.ttt')} subtitle={g('games.practice')} onBack={back} />
      <View style={{ flex: 1, padding: t.spacing.lg, alignItems: 'center', gap: t.spacing.lg }}>
        <Row style={{ backgroundColor: t.colors.surface, borderRadius: 12, padding: 4, gap: 4, borderWidth: 0.5, borderColor: t.colors.border }}>
          {(['exi', 'two'] as Mode[]).map((m) => (
            <Pressable key={m} onPress={() => { setMode(m); reset() }}
              accessibilityRole="radio" accessibilityState={{ selected: mode === m }} style={{ paddingHorizontal: 16, paddingVertical: 8, minHeight: 40, justifyContent: 'center', borderRadius: 9, backgroundColor: mode === m ? BRAND.violet : 'transparent' }}>
              <Txt weight="700" size="sm" color={mode === m ? '#fff' : t.colors.textMuted}>{m === 'exi' ? tr('game.vsExi') : tr('game.twoPlayers')}</Txt>
            </Pressable>
          ))}
          <Pressable onPress={() => setPicker(true)} accessibilityRole="button" style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 9, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="people" size={16} color={BRAND.violet} />
            <Txt weight="700" size="sm" color={BRAND.violet}>{g('rooms.playFriends')}</Txt>
          </Pressable>
        </Row>

        <Row style={{ gap: t.spacing.lg }}>
          <ScoreChip label={mode === 'exi' ? tr('game.youX') : 'X'} value={score.X} color={BRAND.blue} />
          <ScoreChip label={tr('game.draws')} value={score.draw} color={t.colors.textMuted} />
          <ScoreChip label={mode === 'exi' ? tr('game.exiO') : 'O'} value={score.O} color={BRAND.pink} />
        </Row>

        <Txt size="lg" weight="700" style={{ marginTop: 4 }}>{status}</Txt>

        <Board board={board} line={win?.line ?? null} onPress={play} />

        <View style={{ marginTop: 'auto', width: '100%' }}>
          <GradientButton title={over ? tr('game.playAgain') : tr('game.restart')} onPress={reset} />
        </View>
      </View>
      <ChallengePicker visible={picker} onClose={() => setPicker(false)} onSent={(c) => { setPicker(false); router.replace(`${GAME_ROUTES.TICTACTOE}?challenge=${c.id}` as never) }} />
    </Screen>
  )
}

// ---------------------------------------------------------------- online challenge play

function OnlineTicTacToe({ id }: { id: string }) {
  const t = useTheme()
  const tr = useT()
  const g = useGamesT()
  const router = useRouter()
  const back = useSafeBack()
  const { challenge: c, error, reload } = useChallenge(id)
  // Which finished round's result card the user already closed (the board then shows the new, empty round).
  const [seenRound, setSeenRound] = useState<number | null>(null)
  const { myId, otherName, iAmChallenger, mySide } = useMatchContext(c)
  const move = useGames((s) => s.move)
  const accept = useGames((s) => s.accept)
  const [busy, setBusy] = useState(false)
  const [picker, setPicker] = useState(false)
  const [optimistic, setOptimistic] = useState<Cell[] | null>(null)
  const [flash] = useState(() => new Animated.Value(0))
  const lastTurn = useRef<boolean | null>(null)

  // Pulse the board when it becomes our turn.
  useEffect(() => {
    if (!c) return
    if (lastTurn.current === false && c.myTurn) {
      Animated.sequence([
        Animated.timing(flash, { toValue: 1, duration: 150, useNativeDriver: true }),
        Animated.timing(flash, { toValue: 0, duration: 450, useNativeDriver: true })
      ]).start()
    }
    lastTurn.current = c.myTurn
  }, [c?.myTurn, c, flash])
  // A new match state from the server replaces the optimistic move (adjusted while rendering, not in an effect).
  const [optFor, setOptFor] = useState(c?.matchState)
  if (optFor !== c?.matchState) { setOptFor(c?.matchState); setOptimistic(null) }
  // Safety net when a realtime update is missed (socket asleep): while waiting on the other player,
  // re-check every 5 s so the next round and the final result always arrive.
  const waiting = !!c && (c.state === 'PENDING' || (c.state === 'ACCEPTED' && !c.myTurn))
  useEffect(() => {
    if (!waiting) return
    const t = setInterval(reload, 5000)
    return () => clearInterval(t)
  }, [waiting, reload])

  if (error) return <Screen><Header title={tr('games.ttt')} onBack={back} /><MatchGate error={error} onRetry={reload}><View /></MatchGate></Screen>
  if (!c) return <Screen><Header title={tr('games.ttt')} onBack={back} /><Loader /></Screen>

  const state = c.matchState as TicTacToeState | null
  const myMark: Mark = iAmChallenger ? 'X' : 'O'
  // A finished round whose result card was closed shows the next round's empty board.
  const roundClosed = !!state?.roundOver && seenRound === state.round
  const board = optimistic ?? (roundClosed ? Array<Cell>(9).fill(null) : state?.board) ?? Array<Cell>(9).fill(null)
  const roundLine = state?.roundOver && !roundClosed ? state.line : null
  const showRoundCard = c.state === 'ACCEPTED' && !!state?.roundOver && !roundClosed && !optimistic

  async function play(i: number) {
    if (!c || !state || busy || !c.myTurn || c.state !== 'ACCEPTED') return
    if (!state.roundOver && board[i]) return
    const next = state.roundOver ? Array<Cell>(9).fill(null) : board.slice()
    next[i] = myMark
    setOptimistic(next)
    setBusy(true)
    try { await move(c.id, { cell: i }) }
    catch (e: unknown) { setOptimistic(null); Alert.alert(g('games.error'), e instanceof Error ? e.message : undefined) }
    finally { setBusy(false) }
  }

  const needed = Math.floor(c.bestOf / 2) + 1
  let status = ''
  if (c.state === 'PENDING') status = iAmChallenger ? g('games.waitingAccept') : g('games.challengedYou')
  else if (c.state === 'ACCEPTED' && state) {
    if (state.roundOver) {
      status = c.myTurn ? fill(g('games.tapToStart'), { n: String(state.round + 1) }) : fill(g('games.theyStartRound'), { name: otherName.split(' ')[0], n: String(state.round + 1) })
    } else status = c.myTurn ? g('games.yourMove') : g('games.theirMove')
  } else if (c.state === 'DECLINED') status = g('games.declined')
  else if (c.state === 'EXPIRED') status = g('games.expired')

  const subtitle = c.bestOf > 1 && state ? `${g('games.round')} ${state.round} · ${fill(g('games.firstTo'), { n: String(needed) })} · ${iAmChallenger ? g('games.youAreX') : g('games.youAreO')}` : (iAmChallenger ? g('games.youAreX') : g('games.youAreO'))
  const rematch = (o: ChallengeView) => router.replace(`${GAME_ROUTES.TICTACTOE}?challenge=${o.id}` as never)

  return (
    <Screen>
      <Header title={tr('games.ttt')} subtitle={g('games.online')} onBack={back} />
      <View style={{ flex: 1, padding: t.spacing.lg, alignItems: 'center', gap: t.spacing.md }}>
        <View style={{ width: '100%' }}>
          <MatchHeader c={c} myId={myId} otherName={otherName} subtitle={subtitle} />
        </View>

        {c.state === 'FINISHED' ? (
          <View style={{ width: '100%', gap: 12 }}>
            <View style={{ alignItems: 'center' }}><Board board={board} line={roundLine} onPress={() => undefined} disabled size={210} /></View>
            <ResultCard c={c} myId={myId} otherName={otherName} onBack={back} onRematch={() => setPicker(true)} />
          </View>
        ) : (
          <>
            {!!status && <Txt size="md" weight="700" style={{ textAlign: 'center' }} color={c.myTurn && c.state === 'ACCEPTED' ? BRAND.green : undefined}>{status}</Txt>}
            {c.state === 'ACCEPTED' && state && (
              <Animated.View style={{ transform: [{ scale: flash.interpolate({ inputRange: [0, 1], outputRange: [1, 1.03] }) }] }}>
                <Board board={board} line={roundLine} onPress={play} disabled={!c.myTurn || busy || showRoundCard} />
                {showRoundCard && (
                  <RoundResult
                    round={state.round}
                    outcome={state.roundWinner === 'draw' ? 'draw' : state.roundWinner === myMark ? 'won' : 'lost'}
                    otherName={otherName}
                    mine={iAmChallenger ? state.wins.challenger : state.wins.opponent}
                    theirs={iAmChallenger ? state.wins.opponent : state.wins.challenger}
                    myTurn={c.myTurn}
                    onNext={() => setSeenRound(state.round)}
                    onBack={back}
                  />
                )}
              </Animated.View>
            )}
            {c.state === 'ACCEPTED' && !showRoundCard && (
              <Pressable onPress={back} accessibilityRole="button" style={{ marginTop: 'auto', paddingVertical: 12, paddingHorizontal: 20 }}>
                <Txt weight="700" color={BRAND.violet}>{g('games.backToGames')}</Txt>
              </Pressable>
            )}
            {c.state === 'PENDING' && !iAmChallenger && (
              <View style={{ width: '100%', marginTop: 'auto' }}>
                <GradientButton title={g('games.accept')} disabled={busy} onPress={async () => { setBusy(true); try { await accept(c.id) } catch { Alert.alert(g('games.error')) } finally { setBusy(false) } }} />
              </View>
            )}
            {(c.state === 'DECLINED' || c.state === 'EXPIRED') && (
              <View style={{ width: '100%', marginTop: 'auto' }}><GradientButton title={g('games.challengeAgain')} onPress={() => setPicker(true)} /></View>
            )}
          </>
        )}
      </View>
      <ChallengePicker visible={picker} onClose={() => setPicker(false)} presetOpponent={mySide === 'challenger' ? c.opponentId : c.challengerId} onSent={(o) => { setPicker(false); rematch(o) }} />
    </Screen>
  )
}

/** Shown over the board when a round ends: who took it, the match score, and what happens next. */
function RoundResult({ round, outcome, otherName, mine, theirs, myTurn, onNext, onBack }:
  { round: number; outcome: 'won' | 'lost' | 'draw'; otherName: string; mine: number; theirs: number; myTurn: boolean; onNext: () => void; onBack: () => void }) {
  const t = useTheme()
  const tr = useT()
  const g = useGamesT()
  const first = otherName.split(' ')[0]
  const colors: readonly [string, string] = outcome === 'won' ? ['#22C55E', '#0EA5E9'] : outcome === 'lost' ? ['#EC4899', '#7C3AED'] : ['#64748B', '#334155']
  const title = outcome === 'won' ? g('games.roundWon') : outcome === 'lost' ? fill(g('games.theyTakeRound'), { name: first }) : tr('game.draw')
  const next = myTurn ? fill(g('games.youStartRound'), { n: String(round + 1) }) : fill(g('games.theyStartRound'), { name: first, n: String(round + 1) })
  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: t.dark ? 'rgba(10,10,34,0.72)' : 'rgba(255,255,255,0.72)', borderRadius: 16 }}>
      <View style={{ width: '86%', borderRadius: 20, overflow: 'hidden', backgroundColor: t.colors.card, borderWidth: 0.5, borderColor: t.colors.border }}>
        <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ padding: 16, alignItems: 'center', gap: 4 }}>
          <Txt size="xs" weight="700" color="rgba(255,255,255,0.85)">{fill(g('games.roundResult'), { n: String(round) })}</Txt>
          <Txt size="xl" weight="800" color="#fff" style={{ textAlign: 'center' }}>{title}</Txt>
          <Txt weight="800" color="#fff" size="lg">{mine} – {theirs}</Txt>
        </LinearGradient>
        <View style={{ padding: 14, gap: 10 }}>
          <Txt size="sm" muted style={{ textAlign: 'center' }}>{next}</Txt>
          <GradientButton title={g('games.nextRound')} onPress={onNext} />
          <Pressable onPress={onBack} accessibilityRole="button" style={{ alignItems: 'center', paddingVertical: 10 }}>
            <Txt weight="700" color={BRAND.violet}>{g('games.backToGames')}</Txt>
          </Pressable>
        </View>
      </View>
    </View>
  )
}
