import { memo, useEffect, useMemo, useState } from 'react'
import { Animated, Easing, Pressable, View, useWindowDimensions } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../../ui/components'
import { useTheme, BRAND } from '../../../ui/theme'
import { useGamesT } from '../ui'
import { usePlayerName, useNow, PlayerAvatar, BotBadge } from '../roomUi'
import { toMs, isBotPlayer, SUDOKU_MAX_MISTAKES, SUDOKU_MAX_HINTS, SUDOKU_HINT_PENALTY_MS, type RoomView, type SudokuView } from '../roomTypes'

const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9]
const WRONG_FLASH_MS = 900

export function fmtElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(s / 60)
  return `${m}:${String(s % 60).padStart(2, '0')}`
}
function digitAt(board: string, i: number): number { const ch = board[i]; return ch && ch !== '.' && ch !== '0' ? Number(ch) : 0 }
function boxOf(r: number, c: number): number { return Math.floor(r / 3) * 3 + Math.floor(c / 3) }

/**
 * Sudoku — server-authoritative. Shows the viewer's own board (`view.mine`), pencil notes kept on the device,
 * the number pad with remaining counts, mistakes, hints, the timer and, in a race, the other racers' progress.
 * Reports onEnter(r, c, v) and onHint(); wrong digits come back as `mine.last.ok === false` and flash red.
 */
export function SudokuBoard({ room, view, busy, onEnter, onHint }:
  { room: RoomView; view: SudokuView; busy: boolean; onEnter: (r: number, c: number, v: number) => void; onHint: () => void }) {
  const t = useTheme()
  const g = useGamesT()
  const name = usePlayerName()
  const { width } = useWindowDimensions()
  const boardSize = Math.min(width - 24, 460)
  const cell = boardSize / 9
  const mine = view.mine
  const board = mine?.board ?? view.givens
  const givens = view.givens
  const [selected, setSelected] = useState<number | null>(null)
  const [notesMode, setNotesMode] = useState(false)
  const [notes, setNotes] = useState<Record<number, number[]>>({})
  const [pending, setPending] = useState<{ i: number; v: number } | null>(null)
  const [wrong, setWrong] = useState<{ i: number; v: number } | null>(null)
  const over = !!mine && (mine.done || mine.eliminated) || !!view.result || room.state !== 'PLAYING'
  const canAct = !over && !busy && !!mine

  // Server verdict for the last entry: a wrong digit flashes red in its cell, a right one lands (and clears peer notes).
  const lastKey = mine?.last ? `${mine.last.r}${mine.last.c}${mine.last.v}${mine.last.ok}${mine.mistakes}${board}` : null
  // Applied while rendering when a NEW verdict arrives (not in an effect); only the flash timer is an effect.
  const [seenLast, setSeenLast] = useState<string | null>(null)
  if (mine?.last && lastKey !== seenLast) {
    setSeenLast(lastKey)
    const i = mine.last.r * 9 + mine.last.c
    setPending(null)
    if (!mine.last.ok && !mine.last.hint) {
      setWrong({ i, v: mine.last.v })
    } else {
      // correct: drop this digit from notes in the same row / column / box
      const r = mine.last.r, c = mine.last.c, v = mine.last.v
      setWrong(null)
      setNotes((n) => {
        const next = { ...n }
        delete next[i]
        for (let k = 0; k < 81; k++) {
          const kr = Math.floor(k / 9), kc = k % 9
          if ((kr === r || kc === c || boxOf(kr, kc) === boxOf(r, c)) && next[k]?.includes(v)) next[k] = next[k].filter((d) => d !== v)
        }
        return next
      })
    }
  }
  useEffect(() => {
    if (!wrong) return
    const timer = setTimeout(() => setWrong(null), WRONG_FLASH_MS)
    return () => clearTimeout(timer)
  }, [wrong])
  // The board is the source of truth: any pending digit the server has now placed (or rejected) stops being pending.
  const [pendingBoard, setPendingBoard] = useState(board)
  if (pendingBoard !== board) {
    setPendingBoard(board)
    if (pending && digitAt(board, pending.i)) setPending(null)
  }

  const counts = useMemo(() => {
    const c: Record<number, number> = {}
    for (const d of DIGITS) c[d] = 0
    for (let i = 0; i < 81; i++) { const d = digitAt(board, i); if (d) c[d]++ }
    return c
  }, [board])
  const totalBlanks = useMemo(() => givens.split('').filter((ch) => ch === '0' || ch === '.').length, [givens])
  const myFilled = useMemo(() => { let n = 0; for (let i = 0; i < 81; i++) if (!digitAt(givens, i) && digitAt(board, i)) n++; return n }, [board, givens])
  const selectedDigit = selected != null ? digitAt(board, selected) : 0

  // timer: from startedAt, +30 s per hint used, frozen once done / eliminated
  const now = useNow(!over, 500)
  const started = toMs(view.startedAt)
  const hintsUsed = mine ? SUDOKU_MAX_HINTS - mine.hintsLeft : 0
  const elapsed = mine?.elapsedMs ?? (started ? now - started + hintsUsed * SUDOKU_HINT_PENALTY_MS : 0)

  const enter = (v: number) => {
    if (selected == null || !canAct) return
    if (digitAt(givens, selected) || digitAt(board, selected)) return
    if (notesMode) {
      setNotes((n) => { const cur = n[selected] ?? []; return { ...n, [selected]: cur.includes(v) ? cur.filter((d) => d !== v) : [...cur, v].sort() } })
      return
    }
    setPending({ i: selected, v })
    onEnter(Math.floor(selected / 9), selected % 9, v)
  }
  const erase = () => { if (selected != null) setNotes((n) => { const next = { ...n }; delete next[selected]; return next }) }
  const mistakes = mine?.mistakes ?? 0
  const line = t.dark ? '#334155' : '#CBD5E1'
  const thick = t.dark ? '#94A3B8' : '#334155'
  const selRow = selected != null ? Math.floor(selected / 9) : -1
  const selCol = selected != null ? selected % 9 : -1
  const selBox = selected != null ? boxOf(selRow, selCol) : -1
  const others = view.others ?? []

  return (
    <View style={{ gap: 10 }}>
      {/* header strip: mistakes · time · hints */}
      <Row style={{ borderRadius: 14, padding: 10, backgroundColor: t.colors.card, borderWidth: 0.5, borderColor: t.colors.border, justifyContent: 'space-between' }}>
        <View style={{ gap: 2 }}>
          <Txt size="xs" muted>{g('bg.mistakes')}</Txt>
          <Row gap={3}>
            {Array.from({ length: SUDOKU_MAX_MISTAKES }).map((_, i) => <Ionicons key={i} name="close" size={18} color={i < mistakes ? '#EF4444' : t.colors.border} />)}
          </Row>
        </View>
        <View style={{ alignItems: 'center', gap: 2 }}>
          <Txt size="xs" muted>{g('bg.time')}</Txt>
          <Txt weight="800" size="lg" style={{ fontVariant: ['tabular-nums'] }}>{fmtElapsed(elapsed)}</Txt>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 2 }}>
          <Txt size="xs" muted>{g('bg.filled')}</Txt>
          <Txt weight="800" size="lg" style={{ fontVariant: ['tabular-nums'] }}>{myFilled}/{totalBlanks}</Txt>
        </View>
      </Row>

      {mistakes === SUDOKU_MAX_MISTAKES - 1 && !over && (
        <Row gap={6} style={{ alignSelf: 'center' }}><Ionicons name="warning-outline" size={14} color="#F59E0B" /><Txt size="xs" weight="700" color="#F59E0B">{g('bg.lastChance')}</Txt></Row>
      )}

      {/* grid */}
      <View style={{ alignSelf: 'center', width: boardSize, height: boardSize, borderRadius: 16, overflow: 'hidden', borderWidth: 3, borderColor: '#4C3AA8', shadowColor: BRAND.violet, shadowOpacity: 0.45, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 10, backgroundColor: t.dark ? '#141A33' : '#FFFFFF' }}>
        {Array.from({ length: 81 }).map((_, i) => {
          const r = Math.floor(i / 9), c = i % 9
          const given = digitAt(givens, i)
          const value = digitAt(board, i) || (pending?.i === i ? pending.v : 0)
          const isPending = !digitAt(board, i) && pending?.i === i
          const isWrong = wrong?.i === i
          const shown = isWrong ? wrong.v : value
          const isSel = selected === i
          const peer = selected != null && !isSel && (r === selRow || c === selCol || boxOf(r, c) === selBox)
          const same = !!selectedDigit && shown === selectedDigit && !isSel
          const bg = isSel ? (t.dark ? 'rgba(79,107,255,0.45)' : 'rgba(79,107,255,0.28)') : same ? (t.dark ? 'rgba(124,58,237,0.35)' : 'rgba(124,58,237,0.18)') : peer ? (t.dark ? 'rgba(148,163,184,0.12)' : 'rgba(148,163,184,0.16)') : 'transparent'
          return (
            <Pressable key={i} onPress={() => setSelected(i)} accessibilityLabel={`${r + 1},${c + 1}`} style={{ position: 'absolute', left: c * cell, top: r * cell, width: cell, height: cell, backgroundColor: bg, borderRightWidth: c === 8 ? 0 : c % 3 === 2 ? 2 : 0.5, borderBottomWidth: r === 8 ? 0 : r % 3 === 2 ? 2 : 0.5, borderColor: line, borderRightColor: c % 3 === 2 ? thick : line, borderBottomColor: r % 3 === 2 ? thick : line, alignItems: 'center', justifyContent: 'center' }}>
              {shown ? (
                <DigitCell value={shown} size={cell} given={!!given} wrong={isWrong} pending={isPending} />
              ) : notes[i]?.length ? (
                <View style={{ width: cell, height: cell, flexDirection: 'row', flexWrap: 'wrap', padding: 1 }}>
                  {DIGITS.map((d) => (
                    <View key={d} style={{ width: (cell - 2) / 3, height: (cell - 2) / 3, alignItems: 'center', justifyContent: 'center' }}>
                      {notes[i].includes(d) && <Txt style={{ fontSize: Math.max(7, cell * 0.24), lineHeight: Math.max(9, cell * 0.28) }} weight={d === selectedDigit ? '800' : '500'} color={d === selectedDigit ? BRAND.violet : t.colors.textMuted}>{d}</Txt>}
                    </View>
                  ))}
                </View>
              ) : null}
            </Pressable>
          )
        })}
      </View>

      {/* number pad */}
      <Row gap={4} style={{ alignSelf: 'center', width: boardSize }}>
        {DIGITS.map((d) => {
          const left = 9 - (counts[d] ?? 0)
          const done = left <= 0
          return (
            <Pressable key={d} onPress={() => enter(d)} disabled={!canAct || done} accessibilityRole="button" accessibilityLabel={`${d}`} style={({ pressed }) => [{ flex: 1, height: 52, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: notesMode ? 'rgba(124,58,237,0.10)' : t.colors.surface, borderWidth: 0.5, borderColor: notesMode ? BRAND.violet : t.colors.border, opacity: done ? 0.3 : canAct ? 1 : 0.6 }, pressed && { transform: [{ scale: 0.94 }] }]}>
              <Txt weight="800" size="xl" color={notesMode ? BRAND.violet : t.colors.text} style={{ lineHeight: 26 }}>{d}</Txt>
              <Txt size="xs" faint style={{ fontSize: 10, lineHeight: 12 }}>{left}</Txt>
            </Pressable>
          )
        })}
      </Row>

      {/* tools */}
      <Row gap={8} style={{ alignSelf: 'center', width: boardSize }}>
        <Tool icon="create-outline" label={g('bg.notes')} active={notesMode} onPress={() => setNotesMode((v) => !v)} disabled={!canAct} />
        <Tool icon="backspace-outline" label={g('bg.erase')} onPress={erase} disabled={!canAct || selected == null || !notes[selected ?? -1]?.length} />
        <Tool icon="bulb-outline" label={`${g('bg.hint')} · ${mine?.hintsLeft ?? 0}`} onPress={onHint} disabled={!canAct || !mine || mine.hintsLeft <= 0} hint={g('bg.hintPenalty')} />
      </Row>

      {/* state banners */}
      {mine?.done && (
        <Celebration title={g('bg.solved')} subtitle={`${g('bg.solvedIn')} ${fmtElapsed(mine.elapsedMs ?? elapsed)}${others.length && !view.result ? ` · ${g('bg.waitingOthers')}` : ''}`} />
      )}
      {mine?.eliminated && (
        <Row gap={8} style={{ borderRadius: 14, padding: 12, backgroundColor: 'rgba(239,68,68,0.10)', borderWidth: 1, borderColor: '#EF4444' }}>
          <Ionicons name="close-circle" size={20} color="#EF4444" />
          <Txt weight="700" color="#EF4444" style={{ flex: 1 }}>{g('bg.outOfRace')}</Txt>
        </Row>
      )}

      {/* race strip */}
      {others.length > 0 && (
        <View style={{ borderRadius: 14, backgroundColor: t.colors.card, borderWidth: 0.5, borderColor: t.colors.border, padding: 10, gap: 8 }}>
          <Row><Txt size="sm" weight="700" muted style={{ flex: 1 }}>{g('rooms.opponents')}</Txt><Txt size="xs" faint>{g('bg.firstToFinish')}</Txt></Row>
          {others.map((o) => {
            const p = room.players.find((x) => x.seat === o.seat)
            const pct = totalBlanks ? Math.min(1, o.filled / totalBlanks) : 0
            return (
              <Row key={o.seat} gap={8}>
                {p ? <PlayerAvatar id={p.userId} name={name(p.userId)} size={28} bot={isBotPlayer(p)} /> : <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: t.colors.surfaceAlt }} />}
                <View style={{ flex: 1, gap: 4 }}>
                  <Row gap={6}>
                    <Txt size="sm" weight="700" numberOfLines={1} style={{ flexShrink: 1 }}>{p ? name(p.userId) : `${g('rooms.seat')} ${o.seat + 1}`}</Txt>
                    {p && isBotPlayer(p) && <BotBadge compact />}
                    <View style={{ flex: 1 }} />
                    {o.done ? <Txt size="xs" weight="800" color={BRAND.green}>{g('bg.done')}</Txt> : o.eliminated ? <Txt size="xs" weight="800" color="#EF4444">{g('bg.out')}</Txt> : <Txt size="xs" muted style={{ fontVariant: ['tabular-nums'] }}>{o.filled}/{totalBlanks}</Txt>}
                    <Row gap={1}>{Array.from({ length: SUDOKU_MAX_MISTAKES }).map((_, i) => <Ionicons key={i} name="close" size={12} color={i < o.mistakes ? '#EF4444' : t.colors.border} />)}</Row>
                  </Row>
                  <View style={{ height: 5, borderRadius: 3, backgroundColor: t.colors.surfaceAlt, overflow: 'hidden' }}>
                    <View style={{ width: `${Math.max(2, pct * 100)}%`, height: '100%', backgroundColor: o.done ? BRAND.green : o.eliminated ? '#EF4444' : BRAND.blue }} />
                  </View>
                </View>
              </Row>
            )
          })}
        </View>
      )}
    </View>
  )
}

// ---------------------------------------------------------------- bits

/** A digit: givens are heavy ink, entries are brand blue, pending entries are faint, wrong ones are red. Entries pop in. */
const DigitCell = memo(function DigitCell({ value, size, given, wrong, pending }: { value: number; size: number; given: boolean; wrong: boolean; pending: boolean }) {
  const t = useTheme()
  const [pop] = useState(() => new Animated.Value(given ? 1 : 0.4))
  useEffect(() => {
    if (given) return
    pop.setValue(0.4)
    Animated.spring(pop, { toValue: 1, friction: 5, tension: 160, useNativeDriver: true }).start()
  }, [value, given, pop])
  const color = wrong ? '#EF4444' : given ? t.colors.text : pending ? t.colors.textFaint : t.dark ? '#93C5FD' : '#2563EB'
  return (
    <Animated.View style={{ transform: [{ scale: pop }] }}>
      <Txt weight={given ? '800' : '600'} color={color} style={{ fontSize: size * 0.55, lineHeight: size * 0.7 }}>{value}</Txt>
    </Animated.View>
  )
})

function Tool({ icon, label, onPress, active, disabled, hint }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; active?: boolean; disabled?: boolean; hint?: string }) {
  const t = useTheme()
  const color = active ? BRAND.violet : t.colors.text
  return (
    <Pressable onPress={disabled ? undefined : onPress} accessibilityRole="button" accessibilityState={{ selected: !!active, disabled: !!disabled }} accessibilityHint={hint} style={({ pressed }) => [{ flex: 1, minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 2, backgroundColor: active ? 'rgba(124,58,237,0.10)' : t.colors.surface, borderWidth: active ? 1 : 0.5, borderColor: active ? BRAND.violet : t.colors.border, opacity: disabled ? 0.45 : 1 }, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={18} color={color} />
      <Txt size="xs" weight="700" color={color} numberOfLines={1}>{label}</Txt>
    </Pressable>
  )
}

/** Completion banner with a small burst of confetti squares (plain Animated views). */
export function Celebration({ title, subtitle }: { title: string; subtitle?: string }) {
  const [scale] = useState(() => new Animated.Value(0.7))
  useEffect(() => { Animated.spring(scale, { toValue: 1, friction: 5, tension: 100, useNativeDriver: true }).start() }, [scale])
  return (
    <Animated.View style={{ transform: [{ scale }], borderRadius: 16, padding: 14, backgroundColor: 'rgba(34,197,94,0.12)', borderWidth: 1, borderColor: BRAND.green, overflow: 'hidden' }}>
      <Confetti />
      <Row gap={10}>
        <Ionicons name="checkmark-circle" size={26} color={BRAND.green} />
        <View style={{ flex: 1 }}>
          <Txt weight="800" size="lg" color={BRAND.green}>{title}</Txt>
          {subtitle && <Txt size="sm" muted>{subtitle}</Txt>}
        </View>
      </Row>
    </Animated.View>
  )
}

const CONFETTI = ['#22C55E', '#4F6BFF', '#F59E0B', '#EC4899', '#7C3AED', '#22D3EE']
export function Confetti({ count = 18 }: { count?: number }) {
  const [anims] = useState(() => Array.from({ length: count }, () => new Animated.Value(0)))
  // deterministic scatter (golden-angle hash) so the burst is pure and identical in light / dark
  const [seeds] = useState(() => Array.from({ length: count }, (_, i) => { const h = ((i * 137.508) % 360) / 360; return { x: (i / count) * 100, drift: (h - 0.5) * 40, delay: h * 300, rot: h * 720 - 360, c: CONFETTI[i % CONFETTI.length], w: 5 + h * 5 } }))
  useEffect(() => {
    Animated.stagger(20, anims.map((a, i) => Animated.timing(a, { toValue: 1, duration: 1400 + seeds[i].delay, easing: Easing.out(Easing.quad), useNativeDriver: true }))).start()
  }, [anims, seeds])
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: -10, height: 140 }}>
      {anims.map((a, i) => {
        const s = seeds[i]
        return (
          <Animated.View key={i} style={{ position: 'absolute', left: `${s.x}%`, top: 0, width: s.w, height: s.w * 1.6, borderRadius: 2, backgroundColor: s.c, opacity: a.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 1, 0] }), transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [0, 130] }) }, { translateX: a.interpolate({ inputRange: [0, 1], outputRange: [0, s.drift] }) }, { rotate: a.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${s.rot}deg`] }) }] }} />
        )
      })}
    </View>
  )
}
