import { useCallback, useEffect, useState } from 'react'
import { AccessibilityInfo, Animated, Easing, Pressable, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { Txt, Row } from '../../ui/components'
import { useTheme, BRAND } from '../../ui/theme'
import { PeerAvatar } from '../../ui/PhotoAvatar'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { useAuthStore } from '../../core/auth/authStore'
import { useContacts } from '../../hooks/useMe'
import { gamesStrings, type GamesKey } from '../../core/i18n/extra/games'
import { useGames, subscribeGamesRealtime, outcomeFor, myDelta, myScore, theirScore, otherOf, levelProgress } from './store'
import type { StringKey } from '../../core/i18n'
import type { ChallengeView, GameType, RatingView } from './types'
import { isRetiredGame, type AnyGameType, type HistoryGameType } from './roomTypes'
import { GAME_PALETTE, GameTile } from './GameArt'
import { useT } from '../../core/i18n'

// ---------------------------------------------------------------- i18n

/** `g(key)` bound to the chosen language, falling back to English (games strings live outside strings.ts). */
export function useGamesT(): (k: GamesKey) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: GamesKey) => gamesStrings[lang]?.[k] ?? gamesStrings.en[k], [lang])
}

// ---------------------------------------------------------------- game metadata

/** 1v1 titles live in strings.ts. */
export const GAME_TITLE: Record<GameType, StringKey> = { TICTACTOE: 'games.ttt', RPS: 'games.rps' }

/** Per-game accent pair (matches the vector tile in GameArt) and a fallback icon for tiny contexts. */
export const GAME_META: Record<AnyGameType, { icon: keyof typeof Ionicons.glyphMap; colors: readonly [string, string]; name: string }> = {
  LUDO: { icon: 'dice', colors: [GAME_PALETTE.LUDO.from, GAME_PALETTE.LUDO.to], name: 'Exi Ludo' },
  CHESS: { icon: 'shield', colors: [GAME_PALETTE.CHESS.from, GAME_PALETTE.CHESS.to], name: 'Chess' },
  SUDOKU: { icon: 'grid', colors: [GAME_PALETTE.SUDOKU.from, GAME_PALETTE.SUDOKU.to], name: 'Sudoku' },
  TICTACTOE: { icon: 'close', colors: [GAME_PALETTE.TICTACTOE.from, GAME_PALETTE.TICTACTOE.to], name: 'Tic-Tac-Toe' },
  RPS: { icon: 'hand-left', colors: [GAME_PALETTE.RPS.from, GAME_PALETTE.RPS.to], name: 'Rock Paper Scissors' }
}
const RETIRED_META = { icon: 'archive-outline' as const, colors: ['#64748B', '#334155'] as const, name: 'Retired game' }
export function metaFor(game: HistoryGameType) { return isRetiredGame(game) ? RETIRED_META : GAME_META[game] }

/** Localised title for any game, including retired ones that still appear in history. */
export function useGameTitle(): (game: HistoryGameType) => string {
  const tr = useT()
  const g = useGamesT()
  return useCallback((game: HistoryGameType) => {
    switch (game) {
      case 'LUDO': return g('rooms.ludo')
      case 'CHESS': return g('bg.chess')
      case 'SUDOKU': return g('bg.sudoku')
      case 'TICTACTOE': case 'RPS': return tr(GAME_TITLE[game])
      default: return g('bg.retiredGame')
    }
  }, [tr, g])
}

// ---------------------------------------------------------------- data hooks

/**
 * Loads a challenge into the store (if needed), keeps the realtime subscription alive for the screen
 * and marks it seen. Returns the live view from the store.
 */
export function useChallenge(id: string | undefined) {
  const challenge = useGames((s) => (id ? s.challenges[id] : undefined))
  const loadChallenge = useGames((s) => s.loadChallenge)
  const markSeen = useGames((s) => s.markSeen)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const reload = useCallback(() => {
    if (!id) return
    setLoading(true)
    setError(null)
    loadChallenge(id).catch((e: unknown) => setError(e instanceof Error ? e.message : 'error')).finally(() => setLoading(false))
  }, [id, loadChallenge])
  useEffect(() => subscribeGamesRealtime(), [])
  useEffect(() => {
    if (!id || challenge) return
    let alive = true
    // Started from a microtask so the loading flag isn't set synchronously inside the effect.
    void Promise.resolve().then(() => { if (alive) reload() })
    return () => { alive = false }
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (id) markSeen(id) }, [id, challenge?.state, challenge?.scoreChallenger, challenge?.scoreOpponent, markSeen])
  return { challenge, error, loading, reload }
}

/** Identity helpers for a challenge from the signed-in user's point of view. */
export function useMatchContext(c: ChallengeView | undefined) {
  const myId = useAuthStore((s) => s.userId)
  const { nameOf } = useContacts()
  const otherId = c ? otherOf(c, myId) : null
  return {
    myId,
    otherId,
    otherName: nameOf(otherId),
    iAmChallenger: !!c && c.challengerId === myId,
    mySide: (c && c.challengerId === myId ? 'challenger' : 'opponent') as 'challenger' | 'opponent',
    theirSide: (c && c.challengerId === myId ? 'opponent' : 'challenger') as 'challenger' | 'opponent'
  }
}

// ---------------------------------------------------------------- small widgets

export function LevelBadge({ level, size = 'md' }: { level: number; size?: 'sm' | 'md' | 'lg' }) {
  const g = useGamesT()
  const h = size === 'lg' ? 34 : size === 'sm' ? 20 : 26
  const fs = size === 'lg' ? 15 : size === 'sm' ? 10 : 12
  return (
    <LinearGradient colors={BRAND.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
      style={{ height: h, paddingHorizontal: h * 0.4, borderRadius: h / 2, alignItems: 'center', justifyContent: 'center' }}>
      <Txt weight="800" color="#fff" style={{ fontSize: fs, lineHeight: fs + 4 }}>{g('games.lv')} {level}</Txt>
    </LinearGradient>
  )
}

/** How many times the streak flame pulses when it appears (it used to pulse forever). */
export const STREAK_PULSES = 3

/** Streak flames: 0 = grey ember, 1-2 = one flame, 3-4 = two, 5+ = three with the count. */
export function StreakFlame({ streak, showCount = true }: { streak: number; showCount?: boolean }) {
  const t = useTheme()
  const flames = streak >= 5 ? 3 : streak >= 3 ? 2 : streak >= 1 ? 1 : 0
  const [pulse] = useState(() => new Animated.Value(1))
  useEffect(() => {
    if (flames === 0) return
    // 3 Dec (phone test): this pulsed forever, so the Games tab redrew ~60 times a second while untouched (battery,
    // and screen readers never saw the screen settle). Now a short greeting — STREAK_PULSES pulses — then still;
    // none at all when the phone asks for less motion.
    let loop: Animated.CompositeAnimation | null = null
    let live = true
    void AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then((reduce) => {
      if (!live || reduce) return
      loop = Animated.loop(Animated.sequence([
        Animated.timing(pulse, { toValue: 1.15, duration: 600, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 600, easing: Easing.inOut(Easing.quad), useNativeDriver: true })
      ]), { iterations: STREAK_PULSES })
      loop.start()
    })
    return () => { live = false; loop?.stop() }
  }, [flames, pulse])
  return (
    <Row gap={2} style={{ alignItems: 'center' }}>
      {flames === 0 ? <Ionicons name="flame-outline" size={16} color={t.colors.textFaint} /> : (
        <Animated.View style={{ flexDirection: 'row', transform: [{ scale: pulse }] }}>
          {Array.from({ length: flames }).map((_, i) => <Ionicons key={i} name="flame" size={16} color={i === 0 ? BRAND.orange : i === 1 ? '#F59E0B' : BRAND.pink} style={{ marginLeft: i ? -6 : 0 }} />)}
        </Animated.View>
      )}
      {showCount && <Txt size="sm" weight="700" color={flames ? BRAND.orange : t.colors.textFaint}>{streak}</Txt>}
    </Row>
  )
}

export function Stat({ label, value, color }: { label: string; value: string | number; color?: string }) {
  return (
    <View style={{ alignItems: 'center', gap: 2, minWidth: 56 }}>
      <Txt size="xl" weight="800" color={color}>{value}</Txt>
      <Txt size="xs" muted>{label}</Txt>
    </View>
  )
}

/** Level progress bar (5 wins per level). */
export function LevelProgress({ wins }: { wins: number }) {
  const t = useTheme()
  const g = useGamesT()
  const p = levelProgress(wins)
  const left = 5 - (wins % 5)
  return (
    <View style={{ gap: 6 }}>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: t.colors.surfaceAlt, overflow: 'hidden' }}>
        <LinearGradient colors={BRAND.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ width: `${Math.max(4, p * 100)}%`, height: '100%' }} />
      </View>
      <Txt size="xs" muted>{left} {g('games.winsToNext')}</Txt>
    </View>
  )
}

/** "My level & rating" card for one game. */
export function RatingCard({ rating, title }: { rating: RatingView; title?: string }) {
  const t = useTheme()
  const g = useGamesT()
  const meta = metaFor(rating.game)
  return (
    <View style={{ borderRadius: 18, backgroundColor: t.colors.card, borderWidth: 0.5, borderColor: t.colors.border, padding: 14, gap: 12 }}>
      <Row>
        <GameTile game={rating.game} size={40} />
        <View style={{ flex: 1 }}>
          <Txt weight="700">{title ?? meta.name}</Txt>
          <Txt size="xs" muted>{rating.wins + rating.losses + rating.draws} {g('games.played')}</Txt>
        </View>
        <LevelBadge level={rating.level} />
      </Row>
      <Row style={{ justifyContent: 'space-around' }}>
        <Stat label={g('games.rating')} value={rating.rating} color={BRAND.violet} />
        <Stat label={g('games.wins')} value={rating.wins} color={BRAND.green} />
        <Stat label={g('games.losses')} value={rating.losses} color={BRAND.pink} />
        <View style={{ alignItems: 'center', gap: 2, minWidth: 56 }}>
          <StreakFlame streak={rating.streak} />
          <Txt size="xs" muted>{g('games.streak')}</Txt>
        </View>
      </Row>
      <LevelProgress wins={rating.wins} />
    </View>
  )
}

/** Opponent-vs-you header used by all three online game screens. */
export function MatchHeader({ c, myId, otherName, myScoreOverride, theirScoreOverride, subtitle }:
  { c: ChallengeView; myId: string | null; otherName: string; myScoreOverride?: number; theirScoreOverride?: number; subtitle?: string }) {
  const t = useTheme()
  const g = useGamesT()
  const mine = myScoreOverride ?? myScore(c, myId)
  const theirs = theirScoreOverride ?? theirScore(c, myId)
  const otherId = otherOf(c, myId)
  const live = c.state === 'ACCEPTED'
  return (
    <View style={{ borderRadius: 18, backgroundColor: t.colors.card, borderWidth: 0.5, borderColor: t.colors.border, padding: 12, gap: 8 }}>
      <Row style={{ alignItems: 'center' }}>
        <View style={{ flex: 1, alignItems: 'center', gap: 4 }}>
          {myId && <PeerAvatar id={myId} name={g('games.you')} size={44} />}
          <Txt size="xs" weight="700" numberOfLines={1}>{g('games.you')}</Txt>
        </View>
        <View style={{ alignItems: 'center', gap: 2 }}>
          <Row gap={10} style={{ alignItems: 'center' }}>
            <Txt size="display" weight="800" color={BRAND.blue}>{mine}</Txt>
            <Txt size="lg" weight="800" muted>{g('games.vs')}</Txt>
            <Txt size="display" weight="800" color={BRAND.pink}>{theirs}</Txt>
          </Row>
          {live && c.myTurn && <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, backgroundColor: 'rgba(34,197,94,0.15)' }}><Txt size="xs" weight="700" color={BRAND.green}>{g('games.yourMove')}</Txt></View>}
          {live && !c.myTurn && <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, backgroundColor: t.colors.surfaceAlt }}><Txt size="xs" weight="700" muted>{g('games.theirMove')}</Txt></View>}
        </View>
        <View style={{ flex: 1, alignItems: 'center', gap: 4 }}>
          <PeerAvatar id={otherId} name={otherName} size={44} />
          <Txt size="xs" weight="700" numberOfLines={1}>{otherName}</Txt>
        </View>
      </Row>
      {subtitle && <Txt size="xs" muted style={{ textAlign: 'center' }}>{subtitle}</Txt>}
    </View>
  )
}

/** Animated end-of-match card: outcome, final score, rating delta, new level and streak. */
export function ResultCard({ c, myId, otherName, onBack, onRematch }:
  { c: ChallengeView; myId: string | null; otherName: string; onBack: () => void; onRematch?: () => void }) {
  const t = useTheme()
  const g = useGamesT()
  const outcome = outcomeFor(c, myId) ?? 'draw'
  const delta = myDelta(c, myId)
  const rating = c.myRating
  const [scale] = useState(() => new Animated.Value(0.6))
  const [fade] = useState(() => new Animated.Value(0))
  const [slide] = useState(() => new Animated.Value(24))
  useEffect(() => {
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, friction: 5, tension: 80, useNativeDriver: true }),
      Animated.timing(fade, { toValue: 1, duration: 350, useNativeDriver: true }),
      Animated.timing(slide, { toValue: 0, duration: 450, delay: 150, easing: Easing.out(Easing.cubic), useNativeDriver: true })
    ]).start()
  }, [scale, fade, slide])
  const colors: readonly [string, string] = outcome === 'won' ? ['#22C55E', '#0EA5E9'] : outcome === 'lost' ? ['#EC4899', '#7C3AED'] : ['#64748B', '#334155']
  const title = outcome === 'won' ? g('games.youWon') : outcome === 'lost' ? g('games.youLost') : g('games.drawMatch')
  const icon: keyof typeof Ionicons.glyphMap = outcome === 'won' ? 'trophy' : outcome === 'lost' ? 'sad-outline' : 'remove-circle-outline'
  const leveledUp = !!rating && outcome === 'won' && rating.wins % 5 === 0
  return (
    <Animated.View style={{ opacity: fade, transform: [{ scale }], borderRadius: 22, overflow: 'hidden', backgroundColor: t.colors.card, borderWidth: 0.5, borderColor: t.colors.border }}>
      <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ padding: 20, alignItems: 'center', gap: 6 }}>
        <Ionicons name={icon} size={44} color="#fff" />
        <Txt size="xxl" weight="800" color="#fff">{title}</Txt>
        <Txt color="rgba(255,255,255,0.9)" weight="700">{myScore(c, myId)} – {theirScore(c, myId)} · {g('games.vs')} {otherName}</Txt>
      </LinearGradient>
      <Animated.View style={{ padding: 16, gap: 14, transform: [{ translateY: slide }] }}>
        <Row style={{ justifyContent: 'space-around' }}>
          <View style={{ alignItems: 'center', gap: 2 }}>
            <Txt size="xxl" weight="800" color={(delta ?? 0) > 0 ? BRAND.green : (delta ?? 0) < 0 ? BRAND.pink : t.colors.textMuted}>{delta == null ? '–' : delta > 0 ? `+${delta}` : `${delta}`}</Txt>
            <Txt size="xs" muted>{g('games.ratingChange')}</Txt>
          </View>
          {rating && (
            <>
              <View style={{ alignItems: 'center', gap: 2 }}>
                <Txt size="xxl" weight="800" color={BRAND.violet}>{rating.rating}</Txt>
                <Txt size="xs" muted>{g('games.rating')}</Txt>
              </View>
              <View style={{ alignItems: 'center', gap: 4 }}>
                <LevelBadge level={rating.level} size="lg" />
                <Txt size="xs" muted>{leveledUp ? g('games.levelUp') : g('games.level')}</Txt>
              </View>
              <View style={{ alignItems: 'center', gap: 4 }}>
                <StreakFlame streak={rating.streak} />
                <Txt size="xs" muted>{g('games.streak')}</Txt>
              </View>
            </>
          )}
        </Row>
        {rating && <LevelProgress wins={rating.wins} />}
        <Row>
          <Pressable onPress={onBack} style={{ flex: 1, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.surfaceAlt }}>
            <Txt weight="700">{g('games.backToGames')}</Txt>
          </Pressable>
          {onRematch && (
            <Pressable onPress={onRematch} style={{ flex: 1 }}>
              <LinearGradient colors={BRAND.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }}>
                <Txt weight="700" color="#fff">{g('games.rematch')}</Txt>
              </LinearGradient>
            </Pressable>
          )}
        </Row>
      </Animated.View>
    </Animated.View>
  )
}

/** Gradient CTA used across the game screens. */
export function GradientButton({ title, onPress, disabled, colors }: { title: string; onPress?: () => void; disabled?: boolean; colors?: readonly [string, string] }) {
  return (
    <Pressable onPress={disabled ? undefined : onPress} style={{ width: '100%', opacity: disabled ? 0.5 : 1 }}>
      <LinearGradient colors={colors ?? BRAND.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }}>
        <Txt weight="700" color="#fff" size="lg">{title}</Txt>
      </LinearGradient>
    </Pressable>
  )
}

/** Small toggle: Practice (local) vs Online when the screen is opened without a challenge. */
export function ModePill({ options, value, onChange }: { options: { key: string; label: string }[]; value: string; onChange: (k: string) => void }) {
  const t = useTheme()
  return (
    <Row style={{ backgroundColor: t.colors.surface, borderRadius: 12, padding: 4, gap: 4, borderWidth: 0.5, borderColor: t.colors.border }}>
      {options.map((o) => (
        <Pressable key={o.key} onPress={() => onChange(o.key)}
          style={{ paddingHorizontal: 18, paddingVertical: 8, borderRadius: 9, backgroundColor: value === o.key ? BRAND.violet : 'transparent' }}>
          <Txt weight="700" size="sm" color={value === o.key ? '#fff' : t.colors.textMuted}>{o.label}</Txt>
        </Pressable>
      ))}
    </Row>
  )
}

/** Loading / error shell for online screens. */
export function MatchGate({ error, onRetry, children }: { error: string | null; onRetry: () => void; children: React.ReactNode }) {
  const t = useTheme()
  const g = useGamesT()
  if (error) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: t.spacing.xl, gap: 12 }}>
        <Ionicons name="cloud-offline-outline" size={40} color={t.colors.textFaint} />
        <Txt weight="700">{g('games.loadError')}</Txt>
        <Pressable onPress={onRetry} style={{ paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10, backgroundColor: t.colors.surfaceAlt }}><Txt weight="700">{g('games.retry')}</Txt></Pressable>
      </View>
    )
  }
  return <>{children}</>
}
