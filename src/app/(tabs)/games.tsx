import { useEffect, useMemo, useState } from 'react'
import { View, ScrollView, Pressable, RefreshControl, Alert, useWindowDimensions } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { Screen, Txt, Row, Chip } from '../../ui/components'
import { PeerAvatar } from '../../ui/PhotoAvatar'
import { useTheme, BRAND } from '../../ui/theme'
import { useT } from '../../core/i18n'
import { useAuthStore } from '../../core/auth/authStore'
import { useGames, subscribeGamesRealtime, outcomeFor, otherOf, myScore, theirScore, myDelta } from '../../features/games/store'
import { useRooms, subscribeRoomsRealtime } from '../../features/games/roomStore'
import { stillMine } from '../../features/games/ludo/r1123Ludo'
import { useGamesT, useGameTitle, RatingCard, LevelBadge, StreakFlame } from '../../features/games/ui'
import { ChallengePicker } from '../../features/games/ChallengePicker'
import { CreateRoomSheet, ActiveRoomRow, InviteRow, RecentRoomRow, TierBadge, GameTile, GAME_CARDS, usePendingInvites, usePlayerName } from '../../features/games/roomUi'
import { GameArt, GAME_PALETTE } from '../../features/games/GameArt'
import { useUiT } from '../../core/i18n/extra/ui'
import { useHomeTab } from '../../features/home/homeTab'
import { PlayModeSheet, PlaySoloNowButton, type PlayWay } from '../../features/games/soloUi'
import { roomsApi } from '../../modules/rooms'
import { GAME_ROUTES, type ChallengeView } from '../../features/games/types'
import { ALL_GAMES, isRoomGame, isBotId, roomRoute, outcomeOf, type AnyGameType, type HistoryGameType, type RoomGameType, type RoomMode, type RoomView } from '../../features/games/roomTypes'

/**
 * Games home: two ways in (Play solo now / Play with friends), Continue playing, Invitations, the catalog
 * (Ludo, Chess, Sudoku, Tic-tac-toe), Recent matches, Rivalries,
 * My level & rating, Leaderboards. Friends only: there is no matchmaking with strangers.
 */
export default function GamesScreen() {
  const t = useTheme()
  const tr = useT()
  const g = useGamesT()
  const u = useUiT()
  const [zoneAll, setZoneAll] = useState(false)
  const title = useGameTitle()
  const router = useRouter()
  const myId = useAuthStore((s) => s.userId)
  const name = usePlayerName()
  // 1v1 challenges
  const challenges = useGames((s) => s.challenges)
  const ratings = useGames((s) => s.ratings)
  const leaderboards = useGames((s) => s.leaderboards)
  const unseen = useGames((s) => s.unseen)
  const loadingChallenges = useGames((s) => s.loading)
  const load = useGames((s) => s.load)
  const loadRatings = useGames((s) => s.loadRatings)
  const loadLeaderboard = useGames((s) => s.loadLeaderboard)
  // rooms
  const rooms = useRooms((s) => s.rooms)
  const active = useRooms((s) => s.active)
  const finishedRooms = useRooms((s) => s.finished)
  const unseenInvites = useRooms((s) => s.unseenInvites)
  const loadingRooms = useRooms((s) => s.loading)
  const loadActive = useRooms((s) => s.loadActive)
  const loadFinished = useRooms((s) => s.loadFinished)
  const pendingInvites = usePendingInvites()

  const [picker, setPicker] = useState<{ game?: AnyGameType } | null>(null)
  const [createRoom, setCreateRoom] = useState<{ game?: RoomGameType; mode?: RoomMode } | null>(null)
  /** "How do you want to play?" chooser for one game (solo / friends / team). */
  const [ways, setWays] = useState<{ game: AnyGameType; way?: PlayWay; pickGame?: boolean } | null>(null)
  const [lbGame, setLbGame] = useState<AnyGameType>('LUDO')
  const { width } = useWindowDimensions()
  const columns = width >= 900 ? 4 : width >= 640 ? 3 : 2

  useEffect(() => subscribeGamesRealtime(), [])
  useEffect(() => subscribeRoomsRealtime(), [])
  const refresh = () => {
    void load().catch(() => undefined); void loadRatings().catch(() => undefined)
    void loadActive().catch(() => undefined); void loadFinished().catch(() => undefined)
    void loadLeaderboard(lbGame).catch(() => undefined)
  }
  useEffect(() => { refresh() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const list = useMemo(() => Object.values(challenges).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [challenges])
  const finishedCount = list.filter((c) => c.state === 'FINISHED').length + finishedRooms.length
  useEffect(() => { void loadLeaderboard(lbGame).catch(() => undefined) }, [lbGame, loadLeaderboard, finishedCount])

  const incoming = list.filter((c) => c.state === 'PENDING' && c.opponentId === myId)
  const outgoing = list.filter((c) => c.state === 'PENDING' && c.challengerId === myId)
  const liveChallenges = list.filter((c) => c.state === 'ACCEPTED')
  const openChallenge = (c: ChallengeView) => router.push(`${GAME_ROUTES[c.game]}?challenge=${c.id}` as never)
  const seatedRooms = useMemo(() => active.map((id) => rooms[id]).filter((r): r is RoomView => !!r && stillMine(r, myId)), [active, rooms, myId])  // a match I left is gone (row 116)
  const continueItems = useMemo(() => {
    const items: { key: string; turn: boolean; at: string; el: React.ReactNode }[] = []
    for (const r of seatedRooms) items.push({ key: r.id, turn: r.state === 'PLAYING' && r.myTurn, at: r.startedAt ?? r.createdAt, el: <ActiveRoomRow room={r} onOpen={() => router.push(roomRoute(r.id) as never)} /> })
    for (const c of liveChallenges) items.push({ key: c.id, turn: c.myTurn, at: c.createdAt, el: <LiveRow c={c} name={name(otherOf(c, myId))} myId={myId} unseen={unseen.includes(c.id)} onOpen={() => openChallenge(c)} /> })
    for (const c of outgoing) items.push({ key: c.id, turn: false, at: c.createdAt, el: <OutgoingRow c={c} name={name(c.opponentId)} /> })
    return items.sort((a, b) => Number(b.turn) - Number(a.turn) || b.at.localeCompare(a.at))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seatedRooms, liveChallenges, outgoing, unseen, myId])

  // Recent matches: finished rooms + finished challenges, newest first.
  const recent = useMemo(() => {
    const items: { key: string; at: string; opponents: string[]; game: HistoryGameType; el: React.ReactNode }[] = []
    for (const r of finishedRooms) items.push({ key: r.id, at: r.finishedAt ?? r.createdAt, game: r.game, opponents: r.players.filter((id) => id !== myId), el: <RecentRoomRow room={r} onOpen={() => router.push(roomRoute(r.id) as never)} /> })
    for (const c of list.filter((x) => x.state === 'FINISHED')) items.push({ key: c.id, at: c.finishedAt ?? c.createdAt, game: c.game, opponents: [otherOf(c, myId)], el: <RecentRow c={c} name={name(otherOf(c, myId))} myId={myId} onOpen={() => openChallenge(c)} /> })
    return items.sort((a, b) => b.at.localeCompare(a.at))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finishedRooms, list, myId])
  // Rivalries are people: computer players (fixed bot ids, bots contract) never count as rivals.
  const rivals = useMemo(() => {
    const seen: string[] = []
    for (const r of recent) for (const o of r.opponents) if (o && o !== myId && !isBotId(o) && !seen.includes(o)) seen.push(o)
    return seen.slice(0, 3)
  }, [recent, myId])

  const onCard = (game: AnyGameType, way?: PlayWay) => setWays({ game, way })
  // Hand-offs from the chooser sheet: let its page-sheet dismiss before presenting the next modal (iOS refuses two at once).
  const after = (fn: () => void) => setTimeout(fn, 350)
  const openFriends = (game: AnyGameType) => after(() => (isRoomGame(game) ? setCreateRoom({ game }) : setPicker({ game })))

  const lb = leaderboards[lbGame]
  const sortedRatings = useMemo(() => [...ratings].sort((a, b) => (b.wins + b.losses + b.draws) - (a.wins + a.losses + a.draws)), [ratings])
  const invitesBadge = pendingInvites.length + incoming.length
  const totals = useMemo(() => ({
    rating: ratings.length ? Math.max(...ratings.map((r) => r.rating)) : 0,
    wins: ratings.reduce((a, r) => a + r.wins, 0),
    losses: ratings.reduce((a, r) => a + r.losses, 0),
    streak: ratings.length ? Math.max(...ratings.map((r) => r.streak)) : 0,
    level: ratings.length ? Math.max(...ratings.map((r) => r.level)) : 1
  }), [ratings])

  return (
    <Screen glow edges={['top', 'bottom']}>
      <Row gap={10} style={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.sm, paddingBottom: t.spacing.md, alignItems: 'center' }}>
        {/* 15 Dec: full screen (no bottom bar) — back to Home. */}
        <Pressable onPress={() => { useHomeTab.getState().setTab('home'); router.navigate('/' as never) }} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr('common.back')}
          style={({ pressed }) => [{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center', marginLeft: -6 }, pressed && { opacity: 0.6 }]}>
          <Ionicons name="arrow-back" size={22} color={t.colors.text} />
        </Pressable>
        <LinearGradient colors={BRAND.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="game-controller" size={22} color="#fff" /></LinearGradient>
        <View style={{ flex: 1 }}>
          <Txt size="xxl" weight="800" style={{ letterSpacing: -0.5 }}>{tr('games.title')}</Txt>
          <Txt size="xs" muted numberOfLines={2}>{u('ui.gamesSub')}</Txt>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, height: 36, borderRadius: 18, backgroundColor: t.colors.accentSoft, borderWidth: 1, borderColor: `rgba(${BRAND.accentRgb},0.4)` }}>
          <Ionicons name="trophy" size={15} color="#F59E0B" />
          <View><Txt size="xs" weight="800" style={{ fontSize: 11, lineHeight: 13 }}>Lv {totals.level}</Txt><Txt size="xs" muted style={{ fontSize: 10, lineHeight: 12 }}>{u('ui.gamer')}</Txt></View>
        </View>
      </Row>

      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, paddingTop: 4, gap: t.spacing.lg }} refreshControl={<RefreshControl refreshing={loadingChallenges || loadingRooms} onRefresh={refresh} />}>
        {/* Two ways in: solo (fast path to the last setup) and friends. Nothing here pairs you with strangers. */}
        <Row gap={10} style={{ alignItems: 'stretch' }}>
          <PlaySoloNowButton onNeedSetup={(gm) => setWays({ game: gm, way: 'solo', pickGame: true })} />
          <Pressable onPress={() => setCreateRoom({})} accessibilityRole="button" style={({ pressed }) => [{ flex: 1, borderRadius: 16, overflow: 'hidden' }, pressed && { opacity: 0.85 }]}>
            <LinearGradient colors={BRAND.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ padding: 12, minHeight: 92, gap: 8, justifyContent: 'space-between' }}>
              <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="people" size={17} color="#fff" /></View>
              <View>
                <Txt weight="800" color="#fff" numberOfLines={2}>{g('rooms.playFriends')}</Txt>
                <Txt size="xs" color="rgba(255,255,255,0.85)" numberOfLines={1}>{g('bg.friendsOnly')}</Txt>
              </View>
            </LinearGradient>
          </Pressable>
        </Row>

        {/* Continue playing */}
        {continueItems.length > 0 && (
          <Section title={g('rooms.continuePlaying')} badge={continueItems.filter((i) => i.turn).length}>
            <View style={{ gap: 10 }}>{continueItems.map((i) => <View key={i.key}>{i.el}</View>)}</View>
          </Section>
        )}

        {/* Invitations */}
        {invitesBadge > 0 && (
          <Section title={g('rooms.invitations')} badge={unseenInvites.length + unseen.filter((id) => incoming.some((c) => c.id === id)).length || invitesBadge}>
            <View style={{ gap: 10 }}>
              {pendingInvites.map((r) => <InviteRow key={r.id} room={r} onOpen={() => router.push(roomRoute(r.id) as never)} />)}
              {incoming.map((c) => <IncomingRow key={c.id} c={c} name={name(c.challengerId)} onOpen={() => openChallenge(c)} />)}
            </View>
          </Section>
        )}

        {continueItems.length === 0 && invitesBadge === 0 && (
          <View style={{ alignItems: 'center', padding: 12, gap: 4 }}>
            <Ionicons name="flag-outline" size={28} color={t.colors.textFaint} />
            <Txt weight="700">{g('rooms.noActive')}</Txt>
            <Txt size="sm" muted style={{ textAlign: 'center' }}>{g('rooms.noActiveHint')}</Txt>
          </View>
        )}

        {/* Game Zone: a compact row; "View all" opens the full cards */}
        <View style={{ gap: 10 }}>
          <Row>
            <Txt size="lg" weight="800" style={{ flex: 1 }}>{u('ui.gameZone')}</Txt>
            <Pressable onPress={() => setZoneAll((v) => !v)} hitSlop={8}><Txt size="sm" weight="700" color={t.colors.primary}>{zoneAll ? u('ui.showLess') : u('ui.viewAll')} ›</Txt></Pressable>
          </Row>
          {!zoneAll ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
              {GAME_CARDS.map((card) => <ZoneTile key={card.game} game={card.game} title={title(card.game)} onPress={() => onCard(card.game)} />)}
              {/* 18 Dec (owner): Carrom ("coming soon") removed from the Game Zone. */}
            </ScrollView>
          ) : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.md }}>
              {GAME_CARDS.map((card) => (
                <GameCard key={card.game} game={card.game} title={title(card.game)} tag={g(card.tag)} players={card.players} minutes={card.minutes} columns={columns} onPress={() => onCard(card.game)} />
              ))}
            </View>
          )}
        </View>

        {/* Your progress */}
        <LinearGradient colors={[`rgba(${BRAND.accentRgb},0.5)`, `rgba(${BRAND.blueRgb},0.2)`]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 20, padding: 1 }}>
          <View style={{ borderRadius: 19, backgroundColor: t.colors.surface, padding: 14, gap: 12 }}>
            <Txt weight="800" size="lg">{u('ui.yourProgress')}</Txt>
            <Row style={{ alignItems: 'center' }}>
              <View style={{ flex: 1.1, alignItems: 'center', gap: 2 }}>
                <Ionicons name="trophy" size={30} color="#F59E0B" />
                <Txt size="xl" weight="800">{totals.rating || '—'}</Txt>
                <Txt size="xs" muted>{u('ui.rating')}</Txt>
              </View>
              <View style={{ width: 1, height: 52, backgroundColor: t.colors.border }} />
              <View style={{ flex: 1, alignItems: 'center' }}><Txt size="xl" weight="800" color={BRAND.green}>{totals.wins}</Txt><Txt size="xs" muted>{g('games.wins')}</Txt></View>
              <View style={{ width: 1, height: 52, backgroundColor: t.colors.border }} />
              <View style={{ flex: 1, alignItems: 'center' }}><Txt size="xl" weight="800" color={BRAND.pink}>{totals.losses}</Txt><Txt size="xs" muted>{g('games.losses')}</Txt></View>
              <View style={{ width: 1, height: 52, backgroundColor: t.colors.border }} />
              <View style={{ flex: 1, alignItems: 'center' }}><Txt size="xl" weight="800" color="#F59E0B">{totals.streak}</Txt><Txt size="xs" muted>{u('ui.streak')}</Txt></View>
            </Row>
          </View>
        </LinearGradient>

        {/* Recent matches */}
        <Section title={g('rooms.recentMatches')}>
          {recent.length === 0 ? <Txt size="sm" muted style={{ textAlign: 'center', padding: 8 }}>{g('rooms.noRecent')}</Txt> : (
            <View style={{ gap: 10 }}>{recent.slice(0, 6).map((r) => <View key={r.key}>{r.el}</View>)}</View>
          )}
        </Section>

        {/* Rivalries */}
        <Section title={g('rooms.rivalries')}>
          {rivals.length === 0 ? <Txt size="sm" muted style={{ textAlign: 'center', padding: 8 }}>{g('rooms.noRivalries')}</Txt> : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
              {rivals.map((id) => <RivalryCard key={id} userId={id} onChallenge={() => setPicker({})} />)}
            </ScrollView>
          )}
        </Section>

        {/* My level & rating */}
        {sortedRatings.length > 0 && (
          <Section title={g('games.myLevel')}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
              {sortedRatings.map((r) => <View key={r.game} style={{ width: 300 }}><RatingCard rating={r} title={title(r.game)} /></View>)}
            </ScrollView>
          </Section>
        )}

        {/* Leaderboards */}
        <Section title={g('rooms.leaderboards')} subtitle={g('games.leaderboardHint')}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, marginBottom: 10 }}>
            {ALL_GAMES.map((gm) => <Chip key={gm} label={title(gm)} active={lbGame === gm} onPress={() => setLbGame(gm)} />)}
          </ScrollView>
          {!lb || lb.entries.length === 0 ? (
            <Txt size="sm" muted style={{ textAlign: 'center', padding: 12 }}>{g('games.noLeaderboard')}</Txt>
          ) : (
            <View style={{ gap: 2 }}>
              {lb.entries.filter((e) => !isBotId(e.userId)).map((e) => (
                <Row key={e.userId} style={{ paddingVertical: 8, borderRadius: 12, paddingHorizontal: 8, backgroundColor: e.me ? `rgba(${BRAND.accentRgb},0.10)` : 'transparent' }}>
                  <Txt weight="800" color={e.rank === 1 ? '#F59E0B' : e.rank === 2 ? '#94A3B8' : e.rank === 3 ? '#B45309' : t.colors.textMuted} style={{ width: 26, textAlign: 'center' }}>{e.rank}</Txt>
                  <PeerAvatar id={e.userId} name={e.me ? g('games.you') : name(e.userId) !== 'Unknown' ? name(e.userId) : e.displayName} size={36} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Txt weight="700" numberOfLines={1}>{e.me ? g('games.you') : (name(e.userId) !== 'Unknown' ? name(e.userId) : e.displayName)}</Txt>
                    <Row gap={6}>
                      <Txt size="xs" muted>{e.wins}W · {e.losses}L</Txt>
                      <TierBadge tier={e.tier} rating={e.rating} />
                    </Row>
                  </View>
                  <StreakFlame streak={e.streak} showCount={false} />
                  <LevelBadge level={e.level} size="sm" />
                  <Txt weight="800" color={BRAND.violet} style={{ width: 46, textAlign: 'right' }}>{e.rating}</Txt>
                </Row>
              ))}
            </View>
          )}
        </Section>

      </ScrollView>

      <ChallengePicker visible={!!picker} presetGame={picker?.game} onClose={() => setPicker(null)} onSent={(c) => { setPicker(null); openChallenge(c) }}
        onRoom={(r) => { setPicker(null); router.push(roomRoute(r.id) as never) }} />
      <CreateRoomSheet visible={!!createRoom} presetGame={createRoom?.game} presetMode={createRoom?.mode} onClose={() => setCreateRoom(null)} onCreated={(r) => { setCreateRoom(null); router.push(roomRoute(r.id) as never) }} />
      <PlayModeSheet visible={!!ways} game={ways?.game ?? null} initialWay={ways?.way} onClose={() => setWays(null)}
        onChangeGame={ways?.pickGame ? (gm) => setWays({ game: gm, way: 'solo', pickGame: true }) : undefined}
        onFriends={openFriends} onTeam={(gm) => after(() => setCreateRoom({ game: gm, mode: 'TEAM' }))} />
    </Screen>
  )
}

// ---------------------------------------------------------------- building blocks

function Section({ title, subtitle, badge, children }: { title: string; subtitle?: string; badge?: number; children: React.ReactNode }) {
  const t = useTheme()
  return (
    <View style={{ gap: 10 }}>
      <Row>
        <Txt size="lg" weight="800" style={{ flex: 1 }}>{title}</Txt>
        {!!badge && <View style={{ minWidth: 22, height: 22, borderRadius: 11, backgroundColor: BRAND.pink, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}><Txt size="xs" weight="800" color="#fff">{badge}</Txt></View>}
      </Row>
      {subtitle && <Txt size="xs" muted style={{ marginTop: -6 }}>{subtitle}</Txt>}
      <View style={{ borderRadius: 18, backgroundColor: t.colors.glassCard, borderWidth: 1, borderColor: t.colors.glassBorder, padding: 12 }}>{children}</View>
    </View>
  )
}

/**
 * One catalog card: the game's vector tile on a tinted ground, title, one-line tag, players and minutes.
 * `locked` renders the "coming soon" state (Carrom): dimmed, lock badge, not tappable.
 */
function GameCard({ game, title, tag, players, minutes, columns, onPress, locked }:
  { game: AnyGameType | 'CARROM'; title: string; tag: string; players: string; minutes: string; columns: number; onPress?: () => void; locked?: boolean }) {
  const t = useTheme()
  const g = useGamesT()
  const p = GAME_PALETTE[game]
  const widthPct = `${Math.floor(100 / columns) - 2}%` as `${number}%`
  return (
    <Pressable onPress={locked ? undefined : onPress} disabled={locked} accessibilityRole="button" accessibilityLabel={locked ? `${title} · ${g('bg.comingSoon')}` : title} accessibilityState={{ disabled: !!locked }}
      style={({ pressed }) => [{ width: widthPct, flexGrow: 1, maxWidth: columns === 2 ? '48.5%' : undefined }, pressed && !locked && { transform: [{ scale: 0.97 }] }]}>
      <View style={{ borderRadius: 20, backgroundColor: t.colors.glassCard, borderWidth: 1, borderColor: t.colors.glassBorder, overflow: 'hidden', minHeight: 196 }}>
        <View style={{ height: 96, alignItems: 'center', justifyContent: 'center', backgroundColor: t.dark ? `${p.from}26` : `${p.from}1F` }}>
          <GameArt game={game} size={64} locked={locked} />
          {locked && (
            <View style={{ position: 'absolute', top: 8, right: 8, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: 'rgba(15,23,42,0.72)', flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Ionicons name="lock-closed" size={10} color="#fff" />
              <Txt size="xs" weight="800" color="#fff" style={{ fontSize: 10, lineHeight: 13 }}>{g('bg.comingSoon')}</Txt>
            </View>
          )}
        </View>
        <View collapsable={false} style={{ padding: 10, gap: 4, flex: 1, opacity: locked ? 0.6 : 1 }}>
          <Txt weight="800" numberOfLines={1}>{title}</Txt>
          <Txt size="xs" muted numberOfLines={3} style={{ minHeight: 34 }}>{tag}</Txt>
          <Row gap={10} style={{ marginTop: 'auto', flexWrap: 'wrap' }}>
            <Meta icon="people-outline" text={players} />
            <Meta icon="time-outline" text={`${minutes} ${g('rooms.min')}`} />
          </Row>
        </View>
      </View>
    </Pressable>
  )
}

/** Compact Game Zone tile: the game's art on its tinted ground with the name underneath. */
function ZoneTile({ game, title, onPress, locked }: { game: AnyGameType | 'CARROM'; title: string; onPress?: () => void; locked?: boolean }) {
  const t = useTheme()
  const p = GAME_PALETTE[game]
  return (
    <Pressable onPress={locked ? undefined : onPress} disabled={locked} accessibilityRole="button" accessibilityLabel={title} style={({ pressed }) => [{ width: 86 }, pressed && !locked && { transform: [{ scale: 0.96 }] }]}>
      <LinearGradient colors={[`${p.from}55`, `${p.from}14`]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ height: 92, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: `${p.from}66` }}>
        <GameArt game={game} size={50} locked={locked} />
        {locked && <View style={{ position: 'absolute', top: 6, right: 6 }}><Ionicons name="lock-closed" size={12} color="#fff" /></View>}
      </LinearGradient>
      <Txt size="xs" weight="700" numberOfLines={1} style={{ textAlign: 'center', marginTop: 6, opacity: locked ? 0.6 : 1 }}>{title}</Txt>
    </Pressable>
  )
}

function Meta({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  const t = useTheme()
  return (
    <Row gap={3} style={{ alignItems: 'center' }}>
      <Ionicons name={icon} size={11} color={t.colors.textFaint} />
      <Txt size="xs" faint>{text}</Txt>
    </Row>
  )
}

/** One of "Your rivalries": head-to-head record from GET /rivalry/{userId}. */
function RivalryCard({ userId, onChallenge }: { userId: string; onChallenge: () => void }) {
  const t = useTheme()
  const g = useGamesT()
  const title = useGameTitle()
  const name = usePlayerName()
  const q = useQuery({ queryKey: ['rivalry', userId], queryFn: () => roomsApi.rivalry(userId), staleTime: 60_000, retry: 1 })
  const r = q.data
  // Contract: `vsComputer` results carry no rating weight — keep the head-to-head strip to human matches.
  const last = r?.recent?.filter((m) => !m.vsComputer).slice(0, 5) ?? []
  return (
    <View style={{ width: 220, borderRadius: 16, backgroundColor: t.colors.glassCard, borderWidth: 1, borderColor: t.colors.glassBorder, padding: 12, gap: 10 }}>
      <Row>
        <PeerAvatar id={userId} name={name(userId)} size={40} />
        <View style={{ flex: 1 }}>
          <Txt weight="700" numberOfLines={1}>{name(userId)}</Txt>
          <Txt size="xs" muted numberOfLines={1}>{r?.mostPlayedGame ? `${g('rooms.mostPlayed')}: ${title(r.mostPlayedGame)}` : g('rooms.record')}</Txt>
        </View>
      </Row>
      <Row style={{ justifyContent: 'space-around' }}>
        <View style={{ alignItems: 'center' }}><Txt size="lg" weight="800" color={BRAND.green}>{r?.wins ?? '–'}</Txt><Txt size="xs" muted>{g('games.wins')}</Txt></View>
        <View style={{ alignItems: 'center' }}><Txt size="lg" weight="800" color={BRAND.pink}>{r?.losses ?? '–'}</Txt><Txt size="xs" muted>{g('games.losses')}</Txt></View>
        <View style={{ alignItems: 'center' }}><Txt size="lg" weight="800" muted>{r?.draws ?? '–'}</Txt><Txt size="xs" muted>{g('games.draws')}</Txt></View>
      </Row>
      {last.length > 0 && (
        <Row gap={4}>
          {last.map((m, i) => {
            const o = outcomeOf(m)
            return <View key={i} style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: o === 'won' ? BRAND.green : o === 'lost' ? BRAND.pink : t.colors.textFaint, alignItems: 'center', justifyContent: 'center' }}><Txt size="xs" weight="800" color="#fff" style={{ fontSize: 9, lineHeight: 11 }}>{o === 'won' ? 'W' : o === 'lost' ? 'L' : 'D'}</Txt></View>
          })}
        </Row>
      )}
      <Pressable onPress={onChallenge} style={{ height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: `rgba(${BRAND.accentRgb},0.14)` }}>
        <Txt size="sm" weight="700" color={BRAND.violet}>{g('games.challengeAgain')}</Txt>
      </Pressable>
    </View>
  )
}

// ---------------------------------------------------------------- 1v1 challenge rows (unchanged behaviour)

function IncomingRow({ c, name, onOpen }: { c: ChallengeView; name: string; onOpen: () => void }) {
  const t = useTheme()
  const g = useGamesT()
  const title = useGameTitle()
  const accept = useGames((s) => s.accept)
  const decline = useGames((s) => s.decline)
  const [busy, setBusy] = useState(false)
  const act = async (fn: (id: string) => Promise<ChallengeView>, thenOpen: boolean) => {
    setBusy(true)
    try { await fn(c.id); if (thenOpen) onOpen() } catch { Alert.alert(g('games.error')) } finally { setBusy(false) }
  }
  return (
    <View style={{ borderRadius: 14, borderWidth: 1, borderColor: BRAND.violet, padding: 10, gap: 10, backgroundColor: `rgba(${BRAND.accentRgb},0.08)` }}>
      <Row>
        <PeerAvatar id={c.challengerId} name={name} size={40} />
        <View style={{ flex: 1 }}>
          <Txt weight="700" numberOfLines={1}>{name} {g('games.challengedYou')}</Txt>
          <Txt size="xs" muted>{title(c.game)} · {g('games.bestOf')} {c.bestOf} · {g('games.expiresIn')} {timeLeft(c.expiresAt, g('games.hours'), g('games.minutes'))}</Txt>
        </View>
        <GameTile game={c.game} size={34} />
      </Row>
      <Row>
        <Pressable disabled={busy} onPress={() => act(decline, false)} style={{ flex: 1, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.surfaceAlt }}>
          <Txt weight="700">{g('games.decline')}</Txt>
        </Pressable>
        <Pressable disabled={busy} onPress={() => act(accept, true)} style={{ flex: 1 }}>
          <LinearGradient colors={BRAND.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }}>
            <Txt weight="700" color="#fff">{g('games.accept')}</Txt>
          </LinearGradient>
        </Pressable>
      </Row>
    </View>
  )
}

function LiveRow({ c, name, myId, unseen, onOpen }: { c: ChallengeView; name: string; myId: string | null; unseen: boolean; onOpen: () => void }) {
  const t = useTheme()
  const g = useGamesT()
  const title = useGameTitle()
  return (
    <Pressable onPress={onOpen} style={({ pressed }) => [{ borderRadius: 14, padding: 10, backgroundColor: t.colors.glassCard, borderWidth: 1, borderColor: c.myTurn ? BRAND.green : t.colors.glassBorder }, pressed && { opacity: 0.8 }]}>
      <Row>
        <GameTile game={c.game} />
        <View style={{ flex: 1 }}>
          <Row gap={6}><Txt weight="700" numberOfLines={1}>{g('games.vs')} {name}</Txt>{unseen && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: BRAND.pink }} />}</Row>
          <Txt size="xs" muted>{title(c.game)} · {myScore(c, myId)}–{theirScore(c, myId)} · <Txt size="xs" weight="700" color={c.myTurn ? BRAND.green : t.colors.textMuted}>{c.myTurn ? g('rooms.yourTurn') : g('games.theirMove')}</Txt></Txt>
        </View>
        <View style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, backgroundColor: c.myTurn ? BRAND.green : t.colors.surfaceAlt }}>
          <Txt size="sm" weight="700" color={c.myTurn ? '#fff' : t.colors.text}>{c.myTurn ? g('games.play') : g('games.view')}</Txt>
        </View>
      </Row>
    </Pressable>
  )
}

function OutgoingRow({ c, name }: { c: ChallengeView; name: string }) {
  const t = useTheme()
  const g = useGamesT()
  const title = useGameTitle()
  return (
    <Row style={{ borderRadius: 14, padding: 10, backgroundColor: t.colors.glassCard, borderWidth: 1, borderColor: t.colors.glassBorder, opacity: 0.85 }}>
      <GameTile game={c.game} />
      <View style={{ flex: 1 }}>
        <Txt weight="700" numberOfLines={1}>{g('games.youChallenged')} {name}</Txt>
        <Txt size="xs" muted>{title(c.game)} · {g('games.waitingAccept')}</Txt>
      </View>
      <Ionicons name="hourglass-outline" size={20} color={t.colors.textFaint} />
    </Row>
  )
}

function RecentRow({ c, name, myId, onOpen }: { c: ChallengeView; name: string; myId: string | null; onOpen: () => void }) {
  const t = useTheme()
  const g = useGamesT()
  const o = outcomeFor(c, myId)
  const d = myDelta(c, myId)
  const color = o === 'won' ? BRAND.green : o === 'lost' ? BRAND.pink : t.colors.textMuted
  return (
    <Pressable onPress={onOpen} style={({ pressed }) => [{ borderRadius: 14, padding: 10, backgroundColor: t.colors.glassCard, borderWidth: 1, borderColor: t.colors.glassBorder }, pressed && { opacity: 0.8 }]}>
      <Row>
        <GameTile game={c.game} size={34} />
        <View style={{ flex: 1 }}>
          <Txt weight="700" numberOfLines={1} color={color}>{o === 'won' ? g('games.youWon') : o === 'lost' ? g('games.youLost') : g('games.drawMatch')}</Txt>
          <Txt size="xs" muted>{g('games.vs')} {name} · {myScore(c, myId)}–{theirScore(c, myId)}</Txt>
        </View>
        {d != null && <Txt weight="800" color={color}>{d > 0 ? `+${d}` : d}</Txt>}
      </Row>
    </Pressable>
  )
}

function timeLeft(iso: string, h: string, m: string): string {
  const ms = Math.max(0, new Date(iso).getTime() - Date.now())
  const hours = Math.floor(ms / 3_600_000)
  const mins = Math.floor((ms % 3_600_000) / 60_000)
  return hours > 0 ? `${hours}${h}` : `${mins}${m}`
}
