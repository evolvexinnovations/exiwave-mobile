import { useEffect, useRef, useState } from 'react'
import { View, Pressable, Animated, Alert } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { Screen, Txt, Row, Header, Loader } from '../../ui/components'
import { useTheme, BRAND } from '../../ui/theme'
import { useT } from '../../core/i18n'
import { useGames } from '../../features/games/store'
import { useChallenge, useMatchContext, useGamesT, MatchHeader, ResultCard, MatchGate, GradientButton, LevelBadge } from '../../features/games/ui'
import { ChallengePicker } from '../../features/games/ChallengePicker'
import { GAME_ROUTES, type QuizState } from '../../features/games/types'

type Q = { q: string; options: string[]; answer: number }
const QUESTIONS: Q[] = [
  { q: 'Which planet is known as the Red Planet?', options: ['Venus', 'Mars', 'Jupiter', 'Saturn'], answer: 1 },
  { q: 'How many continents are there on Earth?', options: ['5', '6', '7', '8'], answer: 2 },
  { q: 'What is the largest ocean?', options: ['Atlantic', 'Indian', 'Arctic', 'Pacific'], answer: 3 },
  { q: 'Who painted the Mona Lisa?', options: ['Van Gogh', 'Picasso', 'Da Vinci', 'Monet'], answer: 2 },
  { q: 'What is the chemical symbol for gold?', options: ['Go', 'Gd', 'Au', 'Ag'], answer: 2 },
  { q: 'Which language has the most native speakers?', options: ['English', 'Hindi', 'Spanish', 'Mandarin'], answer: 3 }
]

export default function Quiz() {
  const { challenge } = useLocalSearchParams<{ challenge?: string }>()
  return challenge ? <OnlineQuiz id={challenge} /> : <LocalQuiz />
}

// ---------------------------------------------------------------- shared pieces

function Options({ options, answer, picked, onPick }: { options: string[]; answer: number | undefined; picked: number | null; onPick: (i: number) => void }) {
  const t = useTheme()
  const show = picked !== null && answer !== undefined
  return (
    <View style={{ gap: t.spacing.sm }}>
      {options.map((opt, idx) => {
        const isAnswer = show && idx === answer
        const isPicked = picked === idx
        const bg = isAnswer ? 'rgba(34,197,94,0.15)' : show && isPicked ? 'rgba(239,68,68,0.15)' : isPicked ? 'rgba(124,58,237,0.1)' : t.colors.surface
        const border = isAnswer ? BRAND.green : show && isPicked ? t.colors.danger : isPicked ? BRAND.violet : t.colors.border
        return (
          <Pressable key={idx} onPress={() => onPick(idx)} disabled={picked !== null}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: bg, borderWidth: 1, borderColor: border, borderRadius: 14, padding: 16 }}>
            <Txt weight="600" style={{ flex: 1 }}>{opt}</Txt>
            {isAnswer && <Txt color={BRAND.green} weight="700">✓</Txt>}
            {show && isPicked && !isAnswer && <Txt color={t.colors.danger} weight="700">✗</Txt>}
          </Pressable>
        )
      })}
    </View>
  )
}

function Progress({ value, color }: { value: number; color?: string }) {
  const t = useTheme()
  return (
    <View style={{ height: 6, borderRadius: 3, backgroundColor: t.colors.surfaceAlt, overflow: 'hidden' }}>
      <View style={{ width: `${Math.max(0, Math.min(100, value * 100))}%`, height: '100%', backgroundColor: color ?? BRAND.violet }} />
    </View>
  )
}

// ---------------------------------------------------------------- local

function LocalQuiz() {
  const t = useTheme()
  const tr = useT()
  const g = useGamesT()
  const router = useRouter()
  const [i, setI] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const [score, setScore] = useState(0)
  const [picker, setPicker] = useState(false)
  const done = i >= QUESTIONS.length
  const cur = QUESTIONS[i]

  function pick(idx: number) {
    if (picked !== null) return
    setPicked(idx)
    if (idx === cur.answer) setScore((s) => s + 1)
  }
  function next() { setPicked(null); setI((n) => n + 1) }
  function restart() { setI(0); setPicked(null); setScore(0) }

  const online = <Pressable onPress={() => setPicker(true)} hitSlop={8}><Row gap={4}><Ionicons name="people" size={18} color={BRAND.violet} /><Txt size="sm" weight="700" color={BRAND.violet}>{g('games.online')}</Txt></Row></Pressable>
  const pickerEl = <ChallengePicker visible={picker} onClose={() => setPicker(false)} onSent={(c) => { setPicker(false); router.replace(`${GAME_ROUTES.QUIZ}?challenge=${c.id}` as never) }} />

  if (done) {
    const pct = Math.round((score / QUESTIONS.length) * 100)
    const msg = pct >= 80 ? tr('game.brilliant') : pct >= 50 ? tr('game.nice') : tr('game.keepPracticing')
    return (
      <Screen>
        <Header title={tr('games.quiz')} subtitle={g('games.practice')} onBack={() => router.back()} right={online} />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: t.spacing.lg, gap: t.spacing.md }}>
          <LinearGradient colors={BRAND.orb} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 150, height: 150, borderRadius: 75, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 128, height: 128, borderRadius: 64, backgroundColor: t.colors.bg, alignItems: 'center', justifyContent: 'center' }}>
              <Txt size="display" weight="800" style={{ fontSize: 40 }}>{score}/{QUESTIONS.length}</Txt>
            </View>
          </LinearGradient>
          <Txt size="xxl" weight="800">{msg}</Txt>
          <Txt muted>{tr('game.scored')} {pct}%</Txt>
          <View style={{ width: '100%', marginTop: t.spacing.lg }}><GradientButton title={tr('common.retry')} onPress={restart} /></View>
        </View>
        {pickerEl}
      </Screen>
    )
  }

  return (
    <Screen>
      <Header title={tr('games.quiz')} subtitle={g('games.practice')} onBack={() => router.back()} right={online} />
      <View style={{ flex: 1, padding: t.spacing.lg, gap: t.spacing.lg }}>
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Txt size="sm" weight="700" color={BRAND.violet}>{tr('game.question')} {i + 1} {tr('game.of')} {QUESTIONS.length}</Txt>
            <Txt size="sm" muted>{tr('game.score')} {score}</Txt>
          </View>
          <Progress value={i / QUESTIONS.length} />
        </View>
        <Txt size="xl" weight="800" style={{ marginTop: 8 }}>{cur.q}</Txt>
        <Options options={cur.options} answer={cur.answer} picked={picked} onPick={pick} />
        {picked !== null && (
          <View style={{ marginTop: 'auto' }}>
            <GradientButton title={i + 1 === QUESTIONS.length ? tr('game.seeResults') : tr('game.next')} onPress={next} />
          </View>
        )}
      </View>
      {pickerEl}
    </Screen>
  )
}

// ---------------------------------------------------------------- online

function OnlineQuiz({ id }: { id: string }) {
  const t = useTheme()
  const tr = useT()
  const g = useGamesT()
  const router = useRouter()
  const { challenge: c, error, reload } = useChallenge(id)
  const { myId, otherName, iAmChallenger, mySide, theirSide } = useMatchContext(c)
  const move = useGames((s) => s.move)
  const accept = useGames((s) => s.accept)
  const [busy, setBusy] = useState(false)
  const [picker, setPicker] = useState(false)
  const [started, setStarted] = useState(false)
  const [picked, setPicked] = useState<number | null>(null)
  /** Index of the question being reviewed after answering (the server state has already advanced). */
  const [review, setReview] = useState<number | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const startedAt = useRef<number>(0)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)
  const submittedFor = useRef<number>(-1)
  const bump = useRef(new Animated.Value(1)).current

  const state = c?.matchState as QuizState | null | undefined
  const myAnswers = state?.answers[mySide] ?? []
  const idx = myAnswers.length
  const total = state?.questions.length ?? 5
  const limit = state?.timeLimitMs ?? 15_000
  const myDone = !!state && idx >= total && review === null
  const showIdx = review ?? idx
  const cur = state && showIdx < total ? state.questions[showIdx] : null
  const reviewed = review === null ? undefined : myAnswers.find((a) => a.q === review)

  // Per-question countdown. Starts when the question is shown; auto-submits "no answer" at the limit.
  useEffect(() => {
    if (!started || !cur || review !== null || myDone) return
    startedAt.current = Date.now()
    setElapsed(0)
    timer.current = setInterval(() => setElapsed(Date.now() - startedAt.current), 100)
    return () => { if (timer.current) clearInterval(timer.current) }
  }, [started, cur?.id, review, myDone]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (started && cur && review === null && !myDone && elapsed >= limit) void submit(-1)
  }, [elapsed]) // eslint-disable-line react-hooks/exhaustive-deps
  // Continue mid-match without an intro if we already answered something.
  useEffect(() => { if (idx > 0 || myDone) setStarted(true) }, [idx, myDone])

  async function submit(pick: number) {
    if (!c || !cur || busy || review !== null || submittedFor.current === idx) return
    submittedFor.current = idx
    if (timer.current) clearInterval(timer.current)
    const ms = Math.min(limit, Date.now() - startedAt.current)
    setPicked(pick)
    setReview(idx)
    setBusy(true)
    try {
      await move(c.id, { question: idx, pick, ms })
      Animated.sequence([
        Animated.timing(bump, { toValue: 1.12, duration: 120, useNativeDriver: true }),
        Animated.spring(bump, { toValue: 1, friction: 4, useNativeDriver: true })
      ]).start()
    } catch (e: unknown) {
      submittedFor.current = -1
      setPicked(null)
      setReview(null)
      Alert.alert(g('games.error'), e instanceof Error ? e.message : undefined)
    } finally { setBusy(false) }
  }
  function next() { setPicked(null); setReview(null) }

  if (error) return <Screen><Header title={tr('games.quiz')} onBack={() => router.back()} /><MatchGate error={error} onRetry={reload}><View /></MatchGate></Screen>
  if (!c) return <Screen><Header title={tr('games.quiz')} onBack={() => router.back()} /><Loader /></Screen>

  const myScoreNow = state?.scores[mySide] ?? 0
  const theirScoreNow = state?.scores[theirSide] ?? 0
  const theirProgress = state?.progress[theirSide] ?? 0
  const subtitle = state ? `${g('games.difficulty')} ${state.difficulty}/5 · ${otherName}: ${theirProgress}/${total} ${g('games.answered')}` : undefined
  const pickerEl = <ChallengePicker visible={picker} onClose={() => setPicker(false)} presetOpponent={iAmChallenger ? c.opponentId : c.challengerId}
    onSent={(o) => { setPicker(false); router.replace(`${GAME_ROUTES.QUIZ}?challenge=${o.id}` as never) }} />

  // ---- pending / closed
  if (c.state !== 'ACCEPTED' && c.state !== 'FINISHED') {
    const msg = c.state === 'PENDING' ? (iAmChallenger ? g('games.waitingAccept') : `${otherName} ${g('games.challengedYou')}`) : c.state === 'DECLINED' ? g('games.declined') : g('games.expired')
    return (
      <Screen>
        <Header title={tr('games.quiz')} subtitle={g('games.online')} onBack={() => router.back()} />
        <View style={{ flex: 1, padding: t.spacing.lg, gap: t.spacing.lg }}>
          <MatchHeader c={c} myId={myId} otherName={otherName} />
          <View style={{ alignItems: 'center', gap: 10, marginTop: 20 }}>
            <LevelBadge level={c.level} size="lg" />
            <Txt size="lg" weight="700" style={{ textAlign: 'center' }}>{msg}</Txt>
            <Txt size="sm" muted style={{ textAlign: 'center' }}>{g('games.quizIntro')}</Txt>
          </View>
          <View style={{ marginTop: 'auto' }}>
            {c.state === 'PENDING' && !iAmChallenger && <GradientButton title={g('games.accept')} disabled={busy} onPress={async () => { setBusy(true); try { await accept(c.id) } catch { Alert.alert(g('games.error')) } finally { setBusy(false) } }} />}
            {(c.state === 'DECLINED' || c.state === 'EXPIRED') && <GradientButton title={g('games.challengeAgain')} onPress={() => setPicker(true)} />}
          </View>
        </View>
        {pickerEl}
      </Screen>
    )
  }

  // ---- finished
  if (c.state === 'FINISHED') {
    return (
      <Screen>
        <Header title={tr('games.quiz')} subtitle={g('games.online')} onBack={() => router.back()} />
        <View style={{ flex: 1, padding: t.spacing.lg, gap: t.spacing.md }}>
          <MatchHeader c={c} myId={myId} otherName={otherName} subtitle={`${g('games.points')} · ${g('games.difficulty')} ${state?.difficulty ?? c.level}/5`} />
          <ResultCard c={c} myId={myId} otherName={otherName} onBack={() => router.back()} onRematch={() => setPicker(true)} />
        </View>
        {pickerEl}
      </Screen>
    )
  }

  // ---- live: intro
  if (!started) {
    return (
      <Screen>
        <Header title={tr('games.quiz')} subtitle={g('games.online')} onBack={() => router.back()} />
        <View style={{ flex: 1, padding: t.spacing.lg, gap: t.spacing.lg }}>
          <MatchHeader c={c} myId={myId} otherName={otherName} myScoreOverride={myScoreNow} theirScoreOverride={theirScoreNow} subtitle={subtitle} />
          <View style={{ alignItems: 'center', gap: 12, marginTop: 24 }}>
            <LinearGradient colors={['#F97316', '#EC4899']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 96, height: 96, borderRadius: 48, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="help" size={54} color="#fff" />
            </LinearGradient>
            <Txt size="xl" weight="800">{total} × {g('games.question')}</Txt>
            <Txt muted style={{ textAlign: 'center' }}>{g('games.quizIntro')}</Txt>
            <Row gap={6}><Ionicons name="timer-outline" size={16} color={t.colors.textMuted} /><Txt size="sm" muted>{Math.round(limit / 1000)}s / {g('games.question').toLowerCase()}</Txt></Row>
          </View>
          <View style={{ marginTop: 'auto' }}><GradientButton title={g('games.start')} onPress={() => setStarted(true)} colors={['#F97316', '#EC4899']} /></View>
        </View>
      </Screen>
    )
  }

  // ---- live: all my answers in, waiting for them
  if (myDone) {
    return (
      <Screen>
        <Header title={tr('games.quiz')} subtitle={g('games.online')} onBack={() => router.back()} />
        <View style={{ flex: 1, padding: t.spacing.lg, gap: t.spacing.lg }}>
          <MatchHeader c={c} myId={myId} otherName={otherName} myScoreOverride={myScoreNow} theirScoreOverride={theirScoreNow} subtitle={subtitle} />
          <View style={{ alignItems: 'center', gap: 12, marginTop: 24 }}>
            <Ionicons name="hourglass-outline" size={48} color={BRAND.orange} />
            <Txt size="lg" weight="700" style={{ textAlign: 'center' }}>{g('games.waitingFinish')}</Txt>
            <Txt muted>{g('games.yourScore')}: {myScoreNow} {g('games.points')}</Txt>
          </View>
          <View style={{ gap: 8, marginTop: 12 }}>
            {myAnswers.map((a, i) => (
              <Row key={i} style={{ backgroundColor: t.colors.surface, borderRadius: 12, padding: 10, borderWidth: 0.5, borderColor: t.colors.border }}>
                <Ionicons name={a.correct ? 'checkmark-circle' : 'close-circle'} size={20} color={a.correct ? BRAND.green : t.colors.danger} />
                <Txt size="sm" style={{ flex: 1 }} numberOfLines={1}>{state?.questions[i]?.text}</Txt>
                <Txt size="sm" weight="700" color={a.correct ? BRAND.green : t.colors.textMuted}>+{a.points}</Txt>
              </Row>
            ))}
          </View>
        </View>
      </Screen>
    )
  }

  // ---- live: answering
  const timeLeft = review === null ? Math.max(0, limit - elapsed) : 0
  const answerIdx = review !== null ? state?.questions[review]?.answer : undefined
  const justScored = reviewed ?? null
  return (
    <Screen>
      <Header title={tr('games.quiz')} subtitle={g('games.online')} onBack={() => router.back()} />
      <View style={{ flex: 1, padding: t.spacing.lg, gap: t.spacing.lg }}>
        <MatchHeader c={c} myId={myId} otherName={otherName} myScoreOverride={myScoreNow} theirScoreOverride={theirScoreNow} subtitle={subtitle} />
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Txt size="sm" weight="700" color={BRAND.violet}>{g('games.question')} {showIdx + 1} {g('games.of')} {total}</Txt>
            <Row gap={4}><Ionicons name="timer-outline" size={14} color={timeLeft < 5000 ? t.colors.danger : t.colors.textMuted} /><Txt size="sm" weight="700" color={timeLeft < 5000 ? t.colors.danger : t.colors.textMuted}>{(timeLeft / 1000).toFixed(1)}s</Txt></Row>
          </View>
          <Progress value={picked === null ? timeLeft / limit : 1} color={timeLeft < 5000 && picked === null ? t.colors.danger : BRAND.orange} />
        </View>

        {cur && (
          <>
            <Txt size="xl" weight="800" style={{ marginTop: 4 }}>{cur.text}</Txt>
            <Options options={cur.options} answer={answerIdx} picked={picked} onPick={(i) => void submit(i)} />
          </>
        )}

        {picked !== null && (
          <View style={{ marginTop: 'auto', gap: 12 }}>
            {justScored && (
              <Animated.View style={{ transform: [{ scale: bump }], alignItems: 'center' }}>
                <Txt size="lg" weight="800" color={justScored.correct ? BRAND.green : t.colors.danger}>
                  {justScored.pick < 0 ? g('games.timeUp') : justScored.correct ? `+${justScored.points} ${g('games.points')}` : '+0'}
                </Txt>
              </Animated.View>
            )}
            {!busy && justScored && <GradientButton title={showIdx + 1 >= total ? g('games.finish') : g('games.next')} onPress={next} colors={['#F97316', '#EC4899']} />}
          </View>
        )}
      </View>
    </Screen>
  )
}
