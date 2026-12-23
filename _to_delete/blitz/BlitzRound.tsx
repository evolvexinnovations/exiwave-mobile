import { useEffect, useRef, useState } from 'react'
import { Animated, Easing, Pressable, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { Txt, Row } from '../../../ui/components'
import { useTheme, BRAND } from '../../../ui/theme'
import { useGamesT } from '../ui'
import { usePlayerName, useNow, PlayerAvatar, BotBadge, DifficultyChip, SeatName } from '../roomUi'
import { toMs, isBotPlayer, type BlitzKind, type BlitzPuzzle, type BlitzView, type RoomView } from '../roomTypes'
import type { GamesKey } from '../../../core/i18n/extra/games'

export interface BlitzAnswer { round: number; answer: unknown; ms: number; index?: number }

const KIND_META: Record<BlitzKind, { title: GamesKey; hint: GamesKey; icon: keyof typeof Ionicons.glyphMap; colors: readonly [string, string] }> = {
  LIGHTNING_TAP: { title: 'rooms.lightningTap', hint: 'rooms.lightningTapHint', icon: 'flash', colors: ['#F59E0B', '#EF4444'] },
  MEMORY_RUSH: { title: 'rooms.memoryRush', hint: 'rooms.memoryRushHint', icon: 'grid', colors: ['#8B5CF6', '#EC4899'] },
  BRAIN_BLITZ: { title: 'rooms.brainBlitz', hint: 'rooms.brainBlitzHint', icon: 'calculator', colors: ['#06B6D4', '#3B82F6'] },
  COLOR_CLASH: { title: 'rooms.colorClash', hint: 'rooms.colorClashHint', icon: 'color-palette', colors: ['#22C55E', '#06B6D4'] },
  FINAL_SHOWDOWN: { title: 'rooms.finalShowdown', hint: 'rooms.doublePoints', icon: 'trophy', colors: ['#F97316', '#7C3AED'] }
}

const COLOR_HEX: Record<string, string> = {
  red: '#EF4444', green: '#22C55E', blue: '#3B82F6', yellow: '#EAB308', purple: '#A855F7', violet: '#8B5CF6',
  orange: '#F97316', pink: '#EC4899', black: '#111827', white: '#F8FAFC', brown: '#92400E', cyan: '#06B6D4', grey: '#6B7280', gray: '#6B7280'
}
function hexFor(c: string | undefined, fallback: string): string {
  if (!c) return fallback
  if (c.startsWith('#')) return c
  return COLOR_HEX[c.toLowerCase()] ?? fallback
}

/** The mini-game actually played: `sub` (FINAL_SHOWDOWN wraps one of the four). */
function effectiveKind(view: BlitzView): BlitzKind {
  if (view.sub && view.sub !== 'FINAL_SHOWDOWN') return view.sub
  if (view.kind === 'FINAL_SHOWDOWN') {
    // Before PLAY the server doesn't say which mini-game the final is; show the generic card.
    return 'FINAL_SHOWDOWN'
  }
  return view.kind
}

/**
 * One Exi Blitz round: countdown → mini-game by `kind` → intermission with round results, plus the live
 * score strip. The server times everything (roundOpensAt / roundEndsAt); answers go out via onAnswer.
 */
export function BlitzRound({ room, view, busy, onAnswer }: { room: RoomView; view: BlitzView; busy: boolean; onAnswer: (a: BlitzAnswer) => void }) {
  const t = useTheme()
  const g = useGamesT()
  const now = useNow(room.state === 'PLAYING', 100)
  const opensAt = toMs(view.roundOpensAt)
  const endsAt = toMs(view.roundEndsAt)
  const kind = effectiveKind(view)
  const isFinal = view.kind === 'FINAL_SHOWDOWN'
  const meta = KIND_META[kind]
  const answered = view.myAnswer != null
  const progress = opensAt && endsAt && endsAt > opensAt ? Math.max(0, Math.min(1, (endsAt - now) / (endsAt - opensAt))) : null

  return (
    <View style={{ gap: 12 }}>
      {/* round header */}
      <LinearGradient colors={meta.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 16, padding: 12, gap: 8 }}>
        <Row>
          <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.22)', alignItems: 'center', justifyContent: 'center' }}><Ionicons name={meta.icon} size={20} color="#fff" /></View>
          <View style={{ flex: 1 }}>
            <Txt size="xs" weight="700" color="rgba(255,255,255,0.85)">{g('games.round')} {view.round} {g('games.of')} {view.totalRounds}</Txt>
            <Txt weight="800" color="#fff" numberOfLines={1}>{g(meta.title)}{isFinal ? ` · ${g('rooms.finalShowdown')}` : ''}</Txt>
          </View>
          {isFinal && <View style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.25)' }}><Txt size="xs" weight="800" color="#fff">{g('rooms.doublePoints')}</Txt></View>}
          {view.phase === 'PLAY' && endsAt && <Txt size="xl" weight="800" color="#fff">{Math.max(0, Math.ceil((endsAt - now) / 1000))}</Txt>}
        </Row>
        {view.phase === 'PLAY' && progress != null && (
          <View style={{ height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' }}>
            <View style={{ width: `${progress * 100}%`, height: '100%', backgroundColor: '#fff' }} />
          </View>
        )}
      </LinearGradient>

      <ScoreStrip room={room} view={view} />

      {/* body by phase */}
      <View style={{ borderRadius: 18, backgroundColor: t.colors.card, borderWidth: 0.5, borderColor: t.colors.border, padding: 14, minHeight: 300, justifyContent: 'center' }}>
        {view.phase === 'COUNTDOWN' && <Countdown opensAt={opensAt} now={now} kind={kind} />}
        {view.phase === 'PLAY' && (answered ? <Answered /> : (
          <Play kind={kind} puzzle={view.puzzle ?? null} opensAt={opensAt} now={now} busy={busy} onAnswer={(answer, ms, index) => onAnswer({ round: view.round, answer, ms, index })} />
        ))}
        {view.phase === 'INTERMISSION' && <Intermission room={room} view={view} now={now} opensAt={opensAt} />}
        {view.phase === 'DONE' && (
          <View style={{ alignItems: 'center', gap: 8 }}>
            <Ionicons name="hourglass-outline" size={34} color={t.colors.textFaint} />
            <Txt weight="700" muted>{g('games.waitingFinish')}</Txt>
          </View>
        )}
      </View>
    </View>
  )
}

// ---------------------------------------------------------------- pieces

function ScoreStrip({ room, view }: { room: RoomView; view: BlitzView }) {
  const t = useTheme()
  const g = useGamesT()
  const name = usePlayerName()
  const sorted = [...room.players].sort((a, b) => (view.scores[String(b.seat)] ?? 0) - (view.scores[String(a.seat)] ?? 0))
  return (
    <View style={{ borderRadius: 14, backgroundColor: t.colors.card, borderWidth: 0.5, borderColor: t.colors.border, padding: 8 }}>
      <Txt size="xs" weight="700" muted style={{ marginBottom: 6 }}>{g('rooms.liveScores').toUpperCase()}</Txt>
      <Row gap={6} style={{ flexWrap: 'wrap' }}>
        {sorted.map((p, i) => {
          const me = p.seat === room.mySeat
          const bot = isBotPlayer(p)
          return (
            <View key={p.userId} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 10, backgroundColor: me ? 'rgba(124,58,237,0.12)' : bot ? 'rgba(14,165,233,0.08)' : t.colors.surface, opacity: p.left ? 0.5 : 1 }}>
              <Txt size="xs" weight="800" color={i === 0 ? '#F59E0B' : t.colors.textMuted}>{i + 1}</Txt>
              <PlayerAvatar id={p.userId} name={name(p.userId)} size={22} bot={bot} />
              <Txt size="xs" weight="700" numberOfLines={1} style={{ maxWidth: 70 }}>{name(p.userId)}</Txt>
              {bot && <BotBadge compact />}
              {bot && <DifficultyChip difficulty={room.difficulty} />}
              <Txt size="sm" weight="800" color={BRAND.violet}>{view.scores[String(p.seat)] ?? 0}</Txt>
            </View>
          )
        })}
      </Row>
    </View>
  )
}

function Countdown({ opensAt, now, kind }: { opensAt: number | null; now: number; kind: BlitzKind }) {
  const g = useGamesT()
  const meta = KIND_META[kind]
  const secs = opensAt ? Math.max(0, Math.ceil((opensAt - now) / 1000)) : null
  const scale = useRef(new Animated.Value(1)).current
  useEffect(() => {
    scale.setValue(1.4)
    Animated.timing(scale, { toValue: 1, duration: 500, easing: Easing.out(Easing.back(1.5)), useNativeDriver: true }).start()
  }, [secs, scale])
  return (
    <View style={{ alignItems: 'center', gap: 10 }}>
      <Txt weight="700" muted>{g('rooms.getReady')}</Txt>
      <Animated.View style={{ transform: [{ scale }] }}>
        <Txt style={{ fontSize: 72, lineHeight: 80 }} weight="800" color={BRAND.violet}>{secs ?? '…'}</Txt>
      </Animated.View>
      <Txt size="lg" weight="800">{g(meta.title)}</Txt>
      <Txt size="sm" muted style={{ textAlign: 'center' }}>{g(meta.hint)}</Txt>
    </View>
  )
}

function Answered() {
  const g = useGamesT()
  return (
    <View style={{ alignItems: 'center', gap: 8 }}>
      <Ionicons name="checkmark-circle" size={44} color={BRAND.green} />
      <Txt weight="700" style={{ textAlign: 'center' }}>{g('rooms.answeredWait')}</Txt>
    </View>
  )
}

function Play({ kind, puzzle, opensAt, now, busy, onAnswer }:
  { kind: BlitzKind; puzzle: BlitzPuzzle | null; opensAt: number | null; now: number; busy: boolean; onAnswer: (answer: unknown, ms: number, index?: number) => void }) {
  switch (kind) {
    case 'LIGHTNING_TAP': return <LightningTap puzzle={puzzle} opensAt={opensAt} now={now} busy={busy} onAnswer={onAnswer} />
    case 'MEMORY_RUSH': return <MemoryRush puzzle={puzzle} opensAt={opensAt} now={now} busy={busy} onAnswer={onAnswer} />
    case 'BRAIN_BLITZ': return <BrainBlitz puzzle={puzzle} opensAt={opensAt} now={now} busy={busy} onAnswer={onAnswer} />
    case 'COLOR_CLASH': return <ColorClash puzzle={puzzle} opensAt={opensAt} now={now} busy={busy} onAnswer={onAnswer} />
    default: return <BrainBlitz puzzle={puzzle} opensAt={opensAt} now={now} busy={busy} onAnswer={onAnswer} />
  }
}

type MiniProps = { puzzle: BlitzPuzzle | null; opensAt: number | null; now: number; busy: boolean; onAnswer: (answer: unknown, ms: number, index?: number) => void }

function LightningTap({ puzzle, opensAt, now, busy, onAnswer }: MiniProps) {
  const t = useTheme()
  const g = useGamesT()
  // The server flips `green` (and pushes a 'state' frame) at its own random delay; the client never guesses.
  const greenAt = puzzle?.green ? (puzzle.greenAt ?? now) : null
  const green = greenAt != null
  const [early, setEarly] = useState(false)
  const tap = () => {
    if (busy) return
    if (!green) { setEarly(true); onAnswer('tap', 0); return }   // too early: server scores it 0 (one answer per round)
    onAnswer('tap', Math.max(0, Date.now() - greenAt))
  }
  return (
    <View style={{ alignItems: 'center', gap: 14 }}>
      <Txt size="sm" muted style={{ textAlign: 'center' }}>{g('rooms.lightningTapHint')}</Txt>
      <Pressable onPress={tap} disabled={busy} style={({ pressed }) => [{ width: 220, height: 220, borderRadius: 110, alignItems: 'center', justifyContent: 'center', backgroundColor: green ? BRAND.green : t.colors.surfaceAlt, borderWidth: 6, borderColor: green ? '#86EFAC' : t.colors.border }, pressed && { transform: [{ scale: 0.96 }] }]}>
        <Txt size="xxl" weight="800" color={green ? '#fff' : t.colors.textMuted}>{early ? g('rooms.tooEarly') : green ? g('rooms.tapNow') : g('rooms.waitForGreen')}</Txt>
      </Pressable>
    </View>
  )
}

const FALLBACK_SYMBOLS = ['★', '●', '▲', '■', '◆', '♥', '♣', '♠', '☀', '☾', '✿', '⚡']

function MemoryRush({ puzzle, opensAt, now, busy, onAnswer }: MiniProps) {
  const t = useTheme()
  const g = useGamesT()
  const sequence = puzzle?.sequence ?? []
  const length = puzzle?.length ?? sequence.length
  const showMs = puzzle?.showMs ?? 3000
  const revealUntil = (opensAt ?? 0) + showMs
  // Shown while the server still sends the sequence AND the local 3s window is open (whichever ends first).
  const showing = sequence.length > 0 && opensAt != null && now < revealUntil
  const symbols = (puzzle?.symbols && puzzle.symbols.length >= 4 ? puzzle.symbols : Array.from(new Set([...sequence, ...FALLBACK_SYMBOLS]))).slice(0, 12)
  const [picked, setPicked] = useState<string[]>([])
  const pick = (s: string) => {
    if (busy || showing) return
    const next = [...picked, s]
    setPicked(next)
    if (next.length >= length && length > 0) onAnswer(next, Math.max(0, Date.now() - revealUntil))
  }
  return (
    <View style={{ gap: 14 }}>
      <Txt size="sm" muted style={{ textAlign: 'center' }}>{showing ? g('rooms.memorise') : g('rooms.yourSequence')}</Txt>
      <Row gap={8} style={{ justifyContent: 'center', minHeight: 52 }}>
        {(showing ? sequence : Array.from({ length }, (_, i) => picked[i] ?? '')).map((s, i) => (
          <View key={i} style={{ width: 48, height: 48, borderRadius: 12, backgroundColor: showing ? BRAND.violet : t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: t.colors.border }}>
            <Txt size="xl" weight="800" color={showing ? '#fff' : t.colors.text}>{s}</Txt>
          </View>
        ))}
      </Row>
      {!showing && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
            {symbols.map((s, i) => (
              <Pressable key={`${s}${i}`} onPress={() => pick(s)} disabled={busy} style={({ pressed }) => [{ width: '22%', aspectRatio: 1, borderRadius: 14, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border, alignItems: 'center', justifyContent: 'center' }, pressed && { backgroundColor: 'rgba(124,58,237,0.15)' }]}>
                <Txt size="xxl" weight="800">{s}</Txt>
              </Pressable>
            ))}
          </View>
          <Row style={{ justifyContent: 'center' }}>
            <Pressable onPress={() => setPicked([])} style={{ paddingHorizontal: 16, paddingVertical: 8, borderRadius: 10, backgroundColor: t.colors.surfaceAlt }}><Txt weight="700">{g('rooms.clear')}</Txt></Pressable>
          </Row>
        </>
      )}
    </View>
  )
}

function BrainBlitz({ puzzle, opensAt, now, busy, onAnswer }: MiniProps) {
  const t = useTheme()
  const g = useGamesT()
  const question = puzzle?.question ?? '…'
  const options = puzzle?.options ?? []
  return (
    <View style={{ gap: 16 }}>
      <Txt size="sm" muted style={{ textAlign: 'center' }}>{g('rooms.brainBlitzHint')}</Txt>
      <Txt style={{ fontSize: 44, lineHeight: 52, textAlign: 'center' }} weight="800">{question}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' }}>
        {options.map((o, i) => (
          <Pressable key={i} disabled={busy} onPress={() => onAnswer(i, Math.max(0, Date.now() - (opensAt ?? now)), i)} style={({ pressed }) => [{ width: '47%', height: 64, borderRadius: 16, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border, alignItems: 'center', justifyContent: 'center' }, pressed && { backgroundColor: BRAND.violet }]}>
            {({ pressed }) => <Txt size="xl" weight="800" color={pressed ? '#fff' : t.colors.text}>{String(o)}</Txt>}
          </Pressable>
        ))}
      </View>
    </View>
  )
}

function ColorClash({ puzzle, opensAt, now, busy, onAnswer }: MiniProps) {
  const t = useTheme()
  const g = useGamesT()
  const rule = (puzzle?.rule ?? '').toUpperCase()
  const tapColor = rule.includes('COLOR') || rule.includes('COLOUR')
  const words: { text: string; color: string }[] = (puzzle?.options ?? []).map((o) => ({ text: String(o), color: String(o) }))
  const stimulus = puzzle?.word ? { text: puzzle.word, color: puzzle.color ?? '' } : null
  return (
    <View style={{ gap: 14 }}>
      <View style={{ alignSelf: 'center', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 10, backgroundColor: tapColor ? 'rgba(236,72,153,0.15)' : 'rgba(79,107,255,0.15)' }}>
        <Txt weight="800" color={tapColor ? BRAND.pink : BRAND.blue}>{tapColor ? g('rooms.tapColor') : g('rooms.tapWord')}</Txt>
      </View>
      {stimulus && <Txt style={{ fontSize: 48, lineHeight: 56, textAlign: 'center' }} weight="800" color={hexFor(stimulus.color, t.colors.text)}>{stimulus.text.toUpperCase()}</Txt>}
      {!stimulus && <Txt size="sm" muted style={{ textAlign: 'center' }}>{g('rooms.colorClashHint')}</Txt>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' }}>
        {words.map((w, i) => (
          <Pressable key={i} disabled={busy} onPress={() => onAnswer(i, Math.max(0, Date.now() - (opensAt ?? now)), i)} style={({ pressed }) => [{ width: '47%', height: 64, borderRadius: 16, backgroundColor: t.colors.surface, borderWidth: 2, borderColor: hexFor(w.color, t.colors.border), alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 }]}>
            <Txt size="xl" weight="800" color={hexFor(w.color, t.colors.text)}>{w.text.toUpperCase()}</Txt>
          </Pressable>
        ))}
      </View>
    </View>
  )
}

function Intermission({ room, view, now, opensAt }: { room: RoomView; view: BlitzView; now: number; opensAt: number | null }) {
  const t = useTheme()
  const g = useGamesT()
  const name = usePlayerName()
  const last = view.roundResults?.[view.roundResults.length - 1]
  const secs = opensAt && opensAt > now ? Math.ceil((opensAt - now) / 1000) : null
  const rows = room.players.map((p) => {
    const r = last?.results?.find((x) => x.seat === p.seat)
    return { p, points: r?.points ?? 0, correct: r ? (r.answered ? r.correct : undefined) : undefined, ms: r?.answered ? r.ms : undefined }
  }).sort((a, b) => b.points - a.points)
  return (
    <View style={{ gap: 10 }}>
      <Row>
        <Txt weight="800" style={{ flex: 1 }}>{g('rooms.roundResults')} · {g('games.round')} {last?.round ?? view.round}</Txt>
        {secs != null && <Txt size="sm" weight="700" muted>{g('rooms.nextRoundIn')} {secs}s</Txt>}
      </Row>
      {rows.map(({ p, points, correct, ms }) => (
        <Row key={p.userId} style={{ paddingVertical: 6, borderBottomWidth: 0.5, borderBottomColor: t.colors.border }}>
          <PlayerAvatar id={p.userId} name={name(p.userId)} size={30} bot={isBotPlayer(p)} />
          <View style={{ flex: 1 }}>
            <SeatName player={p} room={room} />
            <Txt size="xs" color={correct === true ? BRAND.green : correct === false ? BRAND.pink : t.colors.textMuted}>
              {correct === true ? g('rooms.correct') : correct === false ? g('rooms.wrong') : g('rooms.noAnswer')}{ms != null ? ` · ${Math.round(ms)} ms` : ''}
            </Txt>
          </View>
          <Txt size="lg" weight="800" color={points > 0 ? BRAND.violet : t.colors.textFaint}>+{points}</Txt>
        </Row>
      ))}
    </View>
  )
}
