import { useCallback, useEffect, useMemo, useState } from 'react'
import { recentHeadline, showRecentScore } from './recentModel'
import { Alert, Animated, Modal, Pressable, ScrollView, Switch, TextInput, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { Txt, Row } from '../../ui/components'
import { useTheme, BRAND } from '../../ui/theme'
import { PeerAvatar } from '../../ui/PhotoAvatar'
import { useAuthStore } from '../../core/auth/authStore'
import { useContacts } from '../../hooks/useMe'
import { realtime } from '../../core/realtime/ws'
import { useGames, ratingFor } from './store'
import { useRooms, subscribeRoomsRealtime, isPendingInviteFor } from './roomStore'
import { useGamesT, useGameTitle, LevelBadge, GradientButton } from './ui'
import { GameArt, GameTile } from './GameArt'
import { shareExiwaveInvite } from './invite'
import { ROOM_GAMES, ROOM_LIMITS, DIFFICULTIES, roomRoute, tierFor, isBotId, isBotPlayer, botName, summaryHasBots, summaryIsCasual, roomHasBots, type AnyGameType, type BotDifficulty, type RoomGameType, type RoomMode, type RoomPlayer, type RoomSummary, type RoomView, type Tier } from './roomTypes'
import type { ContactView } from '../../modules/types'
import type { GamesKey } from '../../core/i18n/extra/games'
import { SHEET_MODAL_PROPS } from './sheetInsets'
import { GameSheetFrame } from './GameSheetFrame'

// ---------------------------------------------------------------- metadata

export interface GameCardMeta { game: AnyGameType; players: string; minutes: string; tag: GamesKey }
/** The four playable games on the home catalog, in order: player range, typical duration, one-line tag. */
export const GAME_CARDS: GameCardMeta[] = [
  { game: 'LUDO', players: '2–4', minutes: '10–20', tag: 'rooms.ludoTag' },
  { game: 'CHESS', players: '2', minutes: '10–25', tag: 'bg.chessTag' },
  { game: 'SUDOKU', players: '1–4', minutes: '5–15', tag: 'bg.sudokuTag' },
  { game: 'TICTACTOE', players: '2', minutes: '2', tag: 'bg.tttTag' }
]

export const TIER_COLORS: Record<Tier, string> = {
  Bronze: '#B45309', Silver: '#94A3B8', Gold: '#F59E0B', Platinum: '#22D3EE', Diamond: '#60A5FA', Master: '#A855F7'
}
const TIER_KEYS: Record<Tier, GamesKey> = {
  Bronze: 'rooms.tierBronze', Silver: 'rooms.tierSilver', Gold: 'rooms.tierGold', Platinum: 'rooms.tierPlatinum', Diamond: 'rooms.tierDiamond', Master: 'rooms.tierMaster'
}
function normTier(t: string | undefined | null, rating?: number): Tier {
  const s = (t ?? '').toLowerCase()
  const found = (Object.keys(TIER_COLORS) as Tier[]).find((k) => k.toLowerCase() === s)
  return found ?? tierFor(rating ?? 1000)
}

export function TierBadge({ tier, rating, size = 'sm' }: { tier?: string | null; rating?: number; size?: 'sm' | 'md' }) {
  const g = useGamesT()
  const tr = normTier(tier, rating)
  const c = TIER_COLORS[tr]
  const h = size === 'md' ? 26 : 20
  return (
    <Row gap={4} style={{ height: h, paddingHorizontal: 8, borderRadius: h / 2, backgroundColor: `${c}22`, borderWidth: 1, borderColor: `${c}66`, alignItems: 'center' }}>
      <Ionicons name={tr === 'Master' ? 'diamond' : tr === 'Diamond' ? 'diamond-outline' : 'shield-checkmark'} size={size === 'md' ? 14 : 11} color={c} />
      <Txt size="xs" weight="800" color={c}>{g(TIER_KEYS[tr])}</Txt>
    </Row>
  )
}

export { GameTile }

export function usePlayerName(): (id: string | null | undefined) => string {
  const myId = useAuthStore((s) => s.userId)
  const { nameOf } = useContacts()
  const g = useGamesT()
  // Bots are not contacts and have no profile (contract: /profile/{botId} → 404); their names are fixed.
  return useCallback((id) => (id && id === myId ? g('games.you') : isBotId(id) ? botName(id!) : nameOf(id)), [myId, nameOf, g])
}

// ---------------------------------------------------------------- computer players (bots)

export const BOT_GRADIENT: readonly [string, string] = ['#0EA5E9', '#7C3AED']
export const DIFFICULTY_META: Record<BotDifficulty, { label: GamesKey; hint: GamesKey; color: string; icon: keyof typeof Ionicons.glyphMap }> = {
  EASY: { label: 'rooms.diffEasy', hint: 'rooms.diffEasyHint', color: '#22C55E', icon: 'leaf' },
  NORMAL: { label: 'rooms.diffNormal', hint: 'rooms.diffNormalHint', color: '#F59E0B', icon: 'speedometer' },
  HARD: { label: 'rooms.diffHard', hint: 'rooms.diffHardHint', color: '#EF4444', icon: 'flame' }
}
export function normDifficulty(d: string | null | undefined): BotDifficulty | null {
  const u = (d ?? '').toUpperCase()
  return (DIFFICULTIES as string[]).includes(u) ? (u as BotDifficulty) : null
}

/**
 * Avatar for a computer-controlled seat: a friendly character (emoji face on its own colour tile) so the
 * table feels like playing a person, not a debug harness. Colour/face are fixed per seat id.
 */
const BOT_LOOK: { faces: string; g: readonly [string, string] }[] = [
  { faces: '🦊', g: ['#F97316', '#EF4444'] }, { faces: '🐼', g: ['#0EA5E9', '#6366F1'] }, { faces: '🦁', g: ['#F59E0B', '#EA580C'] },
  { faces: '🐙', g: ['#A855F7', '#EC4899'] }, { faces: '🐯', g: ['#22C55E', '#0D9488'] }, { faces: '🦄', g: ['#E879F9', BRAND.violet] }
]
export function botLook(id?: string | null) {
  let h = 0
  for (let i = 0; i < (id ?? '').length; i++) h = (h * 31 + (id as string).charCodeAt(i)) >>> 0
  return BOT_LOOK[h % BOT_LOOK.length]
}
export function BotAvatar({ size = 40, id }: { size?: number; id?: string | null }) {
  const look = botLook(id)
  return (
    <LinearGradient colors={look.g} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', borderWidth: size > 24 ? 1.5 : 0, borderColor: 'rgba(255,255,255,0.35)' }}>
      <Txt style={{ fontSize: size * 0.52, lineHeight: size * 0.66 }}>{look.faces}</Txt>
    </LinearGradient>
  )
}

/** Avatar for any seat: robot tile for bots (by `bot` flag or fixed id), the contact photo otherwise. */
export function PlayerAvatar({ id, name, size = 40, bot }: { id: string; name: string; size?: number; bot?: boolean }) {
  if (bot || isBotId(id)) return <BotAvatar size={size} id={id} />
  return <PeerAvatar id={id} name={name} size={size} />
}

/** Kept for call sites; computer seats are no longer tagged with a "Computer" pill (they read as players). */
export function BotBadge(_props: { compact?: boolean }) { return null }

/** Easy / Normal / Hard chip (bot strength of a room). */
export function DifficultyChip({ difficulty, size = 'sm' }: { difficulty: BotDifficulty | string | null | undefined; size?: 'sm' | 'md' }) {
  const g = useGamesT()
  const d = normDifficulty(difficulty)
  if (!d) return null
  const m = DIFFICULTY_META[d]
  const h = size === 'md' ? 24 : 18
  return (
    <Row gap={3} style={{ height: h, paddingHorizontal: 6, borderRadius: h / 2, backgroundColor: `${m.color}22`, borderWidth: 1, borderColor: `${m.color}55`, alignItems: 'center' }}>
      <Ionicons name={m.icon} size={size === 'md' ? 12 : 10} color={m.color} />
      <Txt size="xs" weight="800" color={m.color} style={size === 'sm' ? { fontSize: 10, lineHeight: 12 } : undefined}>{g(m.label)}</Txt>
    </Row>
  )
}

/** Name + (Computer · difficulty) for a seat row; humans get just the name. */
export function SeatName({ player, room, size = 'md' }: { player: RoomPlayer; room: RoomView; size?: 'sm' | 'md' }) {
  const name = usePlayerName()
  const bot = isBotPlayer(player)
  return (
    <Row gap={6} style={{ flexWrap: size === 'sm' ? 'nowrap' : 'wrap', alignItems: 'center' }}>
      <Txt size={size === 'sm' ? 'sm' : undefined} weight="700" numberOfLines={1} style={{ flexShrink: 1 }}>{bot ? botName(player.userId, player.displayName) : name(player.userId)}</Txt>
      {/* Compact rows (seat cards) show only the chip icon — the difficulty is already in the screen header. */}
      {bot && <BotBadge compact={size === 'sm'} />}
    </Row>
  )
}

/** Team label (A / B) with its accent colour: teammates share one accent across lobby, board and result. */
export const TEAM_ACCENT: readonly [string, string] = ['#7C3AED', '#F97316']
export function teamLabel(team: number, g: (k: GamesKey) => string): string { return team === 0 ? g('rooms.teamA') : g('rooms.teamB') }
export function TeamTag({ team, mine }: { team: number; mine?: boolean }) {
  const g = useGamesT()
  const c = TEAM_ACCENT[team % 2]
  return (
    <Row gap={3} style={{ height: 18, paddingHorizontal: 6, borderRadius: 9, backgroundColor: `${c}22`, borderWidth: 1, borderColor: `${c}66`, alignItems: 'center' }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c }} />
      <Txt size="xs" weight="800" color={c} style={{ fontSize: 10, lineHeight: 12 }}>{teamLabel(team, g)}{mine ? ` · ${g('rooms.yourTeam')}` : ''}</Txt>
    </Row>
  )
}

/** "Practice · no rating change" note for casual (bot) rooms. */
export function PracticeNote({ center }: { center?: boolean }) {
  const g = useGamesT()
  return (
    <Row gap={6} style={{ alignSelf: center ? 'center' : 'flex-start', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10, backgroundColor: 'rgba(148,163,184,0.14)', alignItems: 'center' }}>
      <Ionicons name="leaf-outline" size={13} color="#94A3B8" />
      <Txt size="xs" weight="600" color="#94A3B8">{g('rooms.practiceNote')}</Txt>
    </Row>
  )
}

// ---------------------------------------------------------------- data hooks

/**
 * Loads a room (if not cached), keeps the realtime subscription alive, marks it as the open room (so
 * reconnects refetch it) and polls every 5s while the socket is down. Returns the live view.
 */
export function useRoom(id: string | undefined) {
  const room = useRooms((s) => (id ? s.rooms[id] : undefined))
  const loadRoom = useRooms((s) => s.loadRoom)
  const setOpenRoom = useRooms((s) => s.setOpenRoom)
  const [error, setError] = useState<string | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [loading, setLoading] = useState(false)
  const [offline, setOffline] = useState(!realtime.connected)
  const reload = useCallback(() => {
    if (!id) return
    setLoading(true)
    setError(null)
    loadRoom(id)
      .catch((e: unknown) => {
        const status = (e as { response?: { status?: number } })?.response?.status
        if (status === 404 || status === 403) setNotFound(true)
        else setError(e instanceof Error ? e.message : 'error')
      })
      .finally(() => setLoading(false))
  }, [id, loadRoom])
  useEffect(() => subscribeRoomsRealtime(), [])
  useEffect(() => { if (id) { setOpenRoom(id); return () => setOpenRoom(null) } }, [id, setOpenRoom])
  useEffect(() => {
    if (!id) return
    let alive = true
    // Started from a microtask so the loading flag isn't set synchronously inside the effect.
    void Promise.resolve().then(() => { if (alive) reload() })
    return () => { alive = false }
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  // Polling fallback: only while this screen is open AND the socket is down.
  const roomState = room?.state ?? null
  useEffect(() => {
    if (!id) return
    const tick = () => {
      const down = !realtime.connected
      setOffline(down)
      if (down && (roomState === 'LOBBY' || roomState === 'PLAYING' || roomState === null)) void loadRoom(id).catch(() => undefined)
    }
    const timer = setInterval(tick, 5000)
    return () => clearInterval(timer)
  }, [id, loadRoom, roomState])
  return { room, error, notFound, loading, offline, reload }
}

/** Ticks every `ms` while `active`; returns the current time (for timers derived from server timestamps). */
export function useNow(active: boolean, ms = 250): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const t0 = setTimeout(() => setNow(Date.now()), 0) // catch up at once when it (re)starts
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => { clearTimeout(t0); clearInterval(t) }
  }, [active, ms])
  return now
}

// ---------------------------------------------------------------- friends picker (contacts only + "Invite to ExiWave")

/** Contacts that can be invited: not blocked, matching the search. */
export function useInvitableContacts(q: string, exclude?: Set<string>): ContactView[] {
  const { contacts } = useContacts()
  return useMemo(() => contacts.filter((c) => !c.blocked && !exclude?.has(c.userId) && (c.alias || c.displayName || '').toLowerCase().includes(q.trim().toLowerCase())).slice(0, 100), [contacts, exclude, q])
}

/**
 * Horizontal avatar strip of ExiWave contacts with search, multi (or single) select, and a pinned
 * "Invite to ExiWave" action for friends who are not on the app yet (opens the share sheet with the invite link).
 */
export function FriendPicker({ picked, onToggle, max, exclude, single }: { picked: string[]; onToggle: (id: string) => void; max: number; exclude?: Set<string>; single?: boolean }) {
  const t = useTheme()
  const g = useGamesT()
  const { contacts } = useContacts()
  const [q, setQ] = useState('')
  const list = useInvitableContacts(q, exclude)
  const none = contacts.filter((c) => !c.blocked).length === 0
  return (
    <View style={{ gap: 10 }}>
      {!none && (
        <Row style={{ backgroundColor: t.colors.surface, borderRadius: 12, paddingHorizontal: 12, borderWidth: 0.5, borderColor: t.colors.border }}>
          <Ionicons name="search" size={18} color={t.colors.textFaint} />
          <TextInput value={q} onChangeText={setQ} placeholder={g('games.searchContacts')} placeholderTextColor={t.colors.textFaint} style={{ flex: 1, height: 44, color: t.colors.text, fontSize: 15 }} accessibilityLabel={g('games.searchContacts')} />
        </Row>
      )}
      {none ? (
        <View style={{ alignItems: 'center', gap: 4, paddingVertical: 10 }}>
          <Ionicons name="people-outline" size={28} color={t.colors.textFaint} />
          <Txt weight="700">{g('bg.noContactsYet')}</Txt>
          <Txt size="sm" muted style={{ textAlign: 'center' }}>{g('bg.noContactsHint')}</Txt>
        </View>
      ) : list.length === 0 ? (
        <Txt size="sm" muted style={{ paddingVertical: 6 }}>{g('bg.noMatch')}</Txt>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingVertical: 4 }} keyboardShouldPersistTaps="handled">
          {list.map((c) => {
            const name = c.alias || c.displayName || '?'
            const sel = picked.includes(c.userId)
            const full = !sel && !single && picked.length >= max
            return (
              <Pressable key={c.userId} onPress={() => onToggle(c.userId)} accessibilityRole="button" accessibilityState={{ selected: sel, disabled: full }} style={{ alignItems: 'center', width: 72, gap: 6, opacity: full ? 0.45 : 1 }}>
                <View style={{ padding: 3, borderRadius: 34, borderWidth: 2, borderColor: sel ? BRAND.violet : 'transparent' }}>
                  <PeerAvatar id={c.userId} name={name} size={56} />
                  {sel && <View style={{ position: 'absolute', right: 0, bottom: 0, width: 20, height: 20, borderRadius: 10, backgroundColor: BRAND.violet, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: t.colors.bg }}><Ionicons name="checkmark" size={12} color="#fff" /></View>}
                </View>
                <Txt size="xs" weight={sel ? '800' : '500'} numberOfLines={1} color={sel ? BRAND.violet : undefined}>{name}</Txt>
              </Pressable>
            )
          })}
        </ScrollView>
      )}
      <InviteToExiwaveRow />
    </View>
  )
}

/** "Invite to ExiWave" — for friends who are not on the app: opens the share sheet with the invite link. */
export function InviteToExiwaveRow({ compact }: { compact?: boolean }) {
  const t = useTheme()
  const g = useGamesT()
  return (
    <Pressable onPress={() => void shareExiwaveInvite(g('bg.inviteMessage'))} accessibilityRole="button" style={({ pressed }) => [{ borderRadius: 14, padding: compact ? 8 : 10, backgroundColor: t.colors.surface, borderWidth: 1, borderStyle: 'dashed', borderColor: t.colors.border }, pressed && { opacity: 0.75 }]}>
      <Row>
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(79,107,255,0.12)', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="person-add" size={18} color={BRAND.blue} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt weight="700">{g('bg.inviteToExiwave')}</Txt>
          {!compact && <Txt size="xs" muted>{g('bg.inviteToExiwaveHint')}</Txt>}
        </View>
        <Ionicons name="share-outline" size={20} color={t.colors.textMuted} />
      </Row>
    </Pressable>
  )
}

export function GamePick({ game, selected, onPress, compact }: { game: AnyGameType; selected: boolean; onPress: () => void; compact?: boolean }) {
  const t = useTheme()
  const title = useGameTitle()
  const ratings = useGames((s) => s.ratings)
  const r = ratingFor(ratings, game)
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }} style={{ flex: 1 }}>
      <View style={{ borderRadius: 16, overflow: 'hidden', borderWidth: 2, borderColor: selected ? BRAND.violet : 'transparent', backgroundColor: t.colors.surface }}>
        <View style={{ height: compact ? 56 : 72, alignItems: 'center', justifyContent: 'center' }}>
          <GameArt game={game} size={compact ? 40 : 52} />
        </View>
        <View style={{ padding: 8, gap: 4, alignItems: 'center' }}>
          <Txt size="xs" weight="700" numberOfLines={1}>{title(game)}</Txt>
          {r && !compact && <LevelBadge level={r.level} size="sm" />}
        </View>
      </View>
    </Pressable>
  )
}

// ---------------------------------------------------------------- create room sheet (play with friends)

/** Section label inside the sheets (sentence case, optional right-hand counter). */
export function Label({ text, right }: { text: string; right?: React.ReactNode }) {
  return <Row style={{ marginBottom: -6 }}><Txt weight="700" style={{ flex: 1 }}>{text}</Txt>{right}</Row>
}

const MODES: { key: RoomMode; label: GamesKey; hint: GamesKey }[] = [
  { key: 'CLASSIC', label: 'rooms.modeClassic', hint: 'rooms.modeClassicHint' },
  { key: 'QUICK', label: 'rooms.modeQuick', hint: 'rooms.modeQuickHint' },
  { key: 'TEAM', label: 'rooms.modeTeam', hint: 'rooms.modeTeamHint' }
]

/**
 * Play with friends: ExiWave contacts → game → per-game setup → POST /rooms with invitees (always PRIVATE).
 * Ludo: mode, seats, optional computer players for empty seats. Chess: exactly one friend, 10+5 clock.
 * Sudoku: 2–4 racers on the same puzzle, puzzle difficulty, optional computer racers.
 * `presetInvitees` pre-selects contacts (chat menu, "invite more"); `presetGame` locks the game; `presetMode`
 * preselects the Ludo mode (Team battle entry point); `onCreated` gets the room.
 */
export function CreateRoomSheet({ visible, onClose, onCreated, presetInvitees, presetGame, presetMode, maxInvitees }:
  { visible: boolean; onClose: () => void; onCreated: (room: RoomView) => void; presetInvitees?: string[]; presetGame?: RoomGameType; presetMode?: RoomMode; maxInvitees?: number }) {
  const t = useTheme()
  const g = useGamesT()
  const title = useGameTitle()
  const { contacts } = useContacts()
  const createRoom = useRooms((s) => s.createRoom)
  const [picked, setPicked] = useState<string[]>(presetInvitees ?? [])
  const [partner, setPartner] = useState<string | null>(null)
  const [game, setGame] = useState<RoomGameType>(presetGame ?? 'LUDO')
  const [mode, setMode] = useState<RoomMode>(presetMode ?? 'CLASSIC')
  const [maxPlayers, setMaxPlayers] = useState<number>(4)
  const [fillBots, setFillBots] = useState(presetMode === 'TEAM')
  const [difficulty, setDifficulty] = useState<BotDifficulty>('NORMAL')
  const [busy, setBusy] = useState(false)
  // Opening the sheet (or new presets while open) resets the form — adjusted while rendering.
  const [seenOpen, setSeenOpen] = useState<{ visible: boolean; presetInvitees?: string[]; presetGame?: RoomGameType; presetMode?: RoomMode } | null>(null)
  if (!seenOpen || seenOpen.visible !== visible || seenOpen.presetInvitees !== presetInvitees || seenOpen.presetGame !== presetGame || seenOpen.presetMode !== presetMode) {
    setSeenOpen({ visible, presetInvitees, presetGame, presetMode })
    if (visible) {
      setPicked(presetInvitees ?? []); setPartner(null); setGame(presetGame ?? 'LUDO'); setMode(presetMode ?? 'CLASSIC')
      setMaxPlayers(4); setFillBots(presetMode === 'TEAM'); setDifficulty('NORMAL')
    }
  }
  const limits = ROOM_LIMITS[game]
  const chess = game === 'CHESS'
  const sudoku = game === 'SUDOKU'
  const team = game === 'LUDO' && mode === 'TEAM'
  const inviteCap = Math.min(maxInvitees ?? 6, limits.max - 1)
  // Follow-on rules, applied while rendering when their input changes (no effect round-trips):
  // the player count stays within the game's limits; team mode is 4 players with computer seats;
  // the partner must be one of the picks; chess is one friend and no computer seats.
  const [ruleFor, setRuleFor] = useState<{ game: RoomGameType; mode: RoomMode; chess: boolean } | null>(null)
  if (!ruleFor || ruleFor.game !== game || ruleFor.mode !== mode || ruleFor.chess !== chess) {
    setRuleFor({ game, mode, chess })
    if (!ruleFor || ruleFor.game !== game) setMaxPlayers((m) => Math.max(limits.min, Math.min(limits.max, m)))
    if ((!ruleFor || ruleFor.mode !== mode) && mode === 'TEAM') { setMaxPlayers(4); setFillBots(true) }
    if ((!ruleFor || ruleFor.chess !== chess) && chess) { setPicked((p) => p.slice(0, 1)); setFillBots(false) }
  }
  if (partner && !picked.includes(partner)) setPartner(null)
  const nameOfId = (id: string) => { const c = contacts.find((x) => x.userId === id); return c ? c.alias || c.displayName || '?' : '?' }
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : chess ? [id] : p.length >= inviteCap ? p : [...p, id]))
  const effectiveMax = chess ? 2 : Math.max(maxPlayers, picked.length + 1)
  const emptySeats = Math.max(0, Math.min(limits.max, effectiveMax) - picked.length - 1)
  // Friends only: someone to play with is required, unless computer players fill the empty seats.
  const canCreate = (picked.length > 0 || (fillBots && !chess)) && !busy
  const create = async () => {
    setBusy(true)
    try {
      // TEAM: the partner is listed last so, when friends join in invite order, the opposing seat (1) fills first.
      const invitees = team && partner ? [...picked.filter((x) => x !== partner), partner] : picked
      const room = await createRoom({
        game, mode: game === 'LUDO' ? mode : undefined, maxPlayers: Math.min(limits.max, effectiveMax), invitees,
        // Sudoku: `difficulty` is the puzzle (always sent); otherwise only with computer players.
        ...(fillBots && !chess ? { fillWithBots: true, difficulty } : sudoku ? { difficulty } : {})
      })
      onCreated(room)
    } catch (e: unknown) { Alert.alert(g('games.error'), e instanceof Error ? e.message : undefined) }
    finally { setBusy(false) }
  }
  const playerChoices = Array.from({ length: limits.max - limits.min + 1 }, (_, i) => limits.min + i)
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} {...SHEET_MODAL_PROPS}>
      <GameSheetFrame>
        <Row style={{ padding: t.spacing.lg, paddingBottom: 8 }}>
          {presetGame && <GameArt game={presetGame} size={40} />}
          <View style={{ flex: 1 }}>
            <Txt size="xl" weight="800">{team ? g('rooms.teamBattle') : g('rooms.playFriends')}</Txt>
            <Txt size="sm" muted numberOfLines={2}>{presetGame ? title(presetGame) : g('bg.friendsOnly')}</Txt>
          </View>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={g('rooms.cancel')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="close" size={26} color={t.colors.text} /></Pressable>
        </Row>
        <ScrollView contentContainerStyle={{ padding: t.spacing.lg, paddingTop: 0, gap: 16 }} keyboardShouldPersistTaps="handled">
          <Label text={g('rooms.pickFriends')} right={<Txt size="xs" weight="700" color={BRAND.violet}>{picked.length}/{chess ? 1 : inviteCap} {g('rooms.selected')}</Txt>} />
          <FriendPicker picked={picked} onToggle={toggle} max={chess ? 1 : inviteCap} single={chess} />

          {!presetGame && (
            <>
              <Label text={g('games.pickGame')} />
              <Row gap={10}>
                {ROOM_GAMES.map((gm) => <GamePick key={gm} game={gm} selected={game === gm} onPress={() => setGame(gm)} compact />)}
              </Row>
            </>
          )}

          {game === 'LUDO' && (
            <>
              <Label text={g('rooms.mode')} />
              <View style={{ gap: 8 }}>
                {MODES.map((m) => {
                  const sel = mode === m.key
                  return (
                    <Pressable key={m.key} onPress={() => setMode(m.key)} accessibilityRole="radio" accessibilityState={{ selected: sel }} style={{ borderRadius: 14, padding: 12, backgroundColor: sel ? 'rgba(124,58,237,0.10)' : t.colors.surface, borderWidth: 1, borderColor: sel ? BRAND.violet : t.colors.border }}>
                      <Row>
                        <View style={{ flex: 1 }}>
                          <Txt weight="800" color={sel ? BRAND.violet : undefined}>{g(m.label)}</Txt>
                          <Txt size="xs" muted>{g(m.hint)}</Txt>
                        </View>
                        <Ionicons name={sel ? 'radio-button-on' : 'radio-button-off'} size={20} color={sel ? BRAND.violet : t.colors.textFaint} />
                      </Row>
                    </Pressable>
                  )
                })}
              </View>
            </>
          )}

          {chess && (
            <Row gap={8} style={{ borderRadius: 14, padding: 12, backgroundColor: t.colors.surface, borderWidth: 0.5, borderColor: t.colors.border, alignItems: 'center' }}>
              <Ionicons name="time-outline" size={18} color={t.colors.textMuted} />
              <Txt size="sm" muted style={{ flex: 1 }}>{g('bg.chessTag')} · {g('bg.youPlayWhite')}</Txt>
            </Row>
          )}

          {sudoku && (
            <>
              <Label text={g('bg.puzzleDifficulty')} />
              <DifficultyPicker value={difficulty} onChange={setDifficulty} compact sudoku />
            </>
          )}

          {team ? (
            <>
              <Label text={g('rooms.pickPartner')} />
              <Txt size="xs" muted style={{ marginTop: -8 }}>{g('rooms.partnerHint')}</Txt>
              {picked.length > 0 && (
                <Row gap={8} style={{ flexWrap: 'wrap' }}>
                  {picked.map((id) => {
                    const sel = partner === id
                    return (
                      <Pressable key={id} onPress={() => setPartner(sel ? null : id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 10, minHeight: 40, borderRadius: 12, backgroundColor: sel ? `${TEAM_ACCENT[0]}22` : t.colors.surface, borderWidth: 1, borderColor: sel ? TEAM_ACCENT[0] : t.colors.border }}>
                        <PeerAvatar id={id} name={nameOfId(id)} size={22} />
                        <Txt size="sm" weight="700" color={sel ? TEAM_ACCENT[0] : undefined}>{nameOfId(id)}</Txt>
                      </Pressable>
                    )
                  })}
                </Row>
              )}
              <TeamLayoutPreview partner={partner} others={picked.filter((x) => x !== partner)} fillBots={fillBots} difficulty={difficulty} nameOf={nameOfId} />
            </>
          ) : !chess && (
            <>
              <Label text={sudoku ? g('bg.racers') : g('rooms.maxPlayers')} />
              <Row gap={8}>
                {playerChoices.map((n) => {
                  const sel = effectiveMax === n
                  return (
                    <Pressable key={n} onPress={() => setMaxPlayers(n)} accessibilityRole="radio" accessibilityState={{ selected: sel }} style={{ flex: 1, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: sel ? BRAND.violet : t.colors.surface, borderWidth: 0.5, borderColor: t.colors.border }}>
                      <Txt weight="800" color={sel ? '#fff' : t.colors.text}>{n}</Txt>
                    </Pressable>
                  )
                })}
              </Row>
            </>
          )}

          {/* computer players filling empty seats (bots contract: fillWithBots + difficulty) */}
          {!chess && (
            <>
              <Label text={g('rooms.computerPlayers')} />
              <Pressable onPress={() => setFillBots((v) => !v)} accessibilityRole="switch" accessibilityState={{ checked: fillBots }} style={{ borderRadius: 14, padding: 12, backgroundColor: fillBots ? 'rgba(14,165,233,0.10)' : t.colors.surface, borderWidth: 1, borderColor: fillBots ? '#0EA5E9' : t.colors.border }}>
                <Row>
                  <BotAvatar size={36} />
                  <View style={{ flex: 1 }}>
                    <Txt weight="800" color={fillBots ? '#0EA5E9' : undefined}>{g('rooms.fillWithBots')}</Txt>
                    <Txt size="xs" muted>{g('rooms.fillWithBotsHint')}{fillBots && emptySeats > 0 ? ` (${emptySeats})` : ''}</Txt>
                  </View>
                  <Switch accessibilityLabel={g('rooms.fillWithBots')} value={fillBots} onValueChange={setFillBots} trackColor={{ true: '#0EA5E9' }} />
                </Row>
              </Pressable>
              {fillBots && !sudoku && <DifficultyPicker value={difficulty} onChange={setDifficulty} compact />}
            </>
          )}

        </ScrollView>
        {/* Start stays in view above the navigation bar; the options above scroll only when they don't fit. */}
        <View style={{ paddingHorizontal: t.spacing.lg, paddingTop: 10, paddingBottom: 10, borderTopWidth: 0.5, borderTopColor: t.colors.border }}>
          <GradientButton title={busy ? g('rooms.creating') : g('rooms.create')} disabled={!canCreate} onPress={create} />
        </View>
      </GameSheetFrame>
    </Modal>
  )
}

/** 2v2 seat layout: Team A = you (seat 1) + partner (seat 3); Team B = seats 2 + 4. Unfilled seats: computer / empty. */
function TeamLayoutPreview({ partner, others, fillBots, difficulty, nameOf }: { partner: string | null; others: string[]; fillBots: boolean; difficulty: BotDifficulty; nameOf: (id: string) => string }) {
  const t = useTheme()
  const g = useGamesT()
  const myId = useAuthStore((s) => s.userId)
  const seat = (id: string | null | undefined, team: number, label: string) => {
    const c = TEAM_ACCENT[team]
    return (
      <Row key={label} gap={8} style={{ flex: 1, padding: 8, borderRadius: 12, backgroundColor: `${c}12`, borderWidth: 1, borderColor: `${c}55`, alignItems: 'center' }}>
        {id === myId && myId ? <PeerAvatar id={myId} name={g('games.you')} size={30} /> : id ? <PeerAvatar id={id} name={nameOf(id)} size={30} /> : fillBots ? <BotAvatar size={30} /> : <View style={{ width: 30, height: 30, borderRadius: 15, borderWidth: 1, borderStyle: 'dashed', borderColor: t.colors.textFaint }} />}
        <View style={{ flex: 1 }}>
          <Txt size="sm" weight="700" numberOfLines={1}>{id === myId ? g('games.you') : id ? nameOf(id) : fillBots ? g('rooms.computerSeat') : g('rooms.emptySeat')}</Txt>
          <Row gap={4}><Txt size="xs" muted>{label}</Txt>{!id && fillBots && <DifficultyChip difficulty={difficulty} />}</Row>
        </View>
      </Row>
    )
  }
  return (
    <View style={{ gap: 8 }}>
      <Row gap={6} style={{ alignItems: 'center' }}><TeamTag team={0} mine /></Row>
      <Row gap={8}>{seat(myId, 0, `${g('rooms.seat')} 1`)}{seat(partner, 0, `${g('rooms.seat')} 3`)}</Row>
      <Row gap={6} style={{ alignItems: 'center' }}><TeamTag team={1} /><Txt size="xs" muted>{g('rooms.opponents')}</Txt></Row>
      <Row gap={8}>{seat(others[0], 1, `${g('rooms.seat')} 2`)}{seat(others[1], 1, `${g('rooms.seat')} 4`)}</Row>
    </View>
  )
}

/** Sudoku puzzle sizes (contract §5): clues per difficulty. */
export const SUDOKU_CLUES: Record<BotDifficulty, number> = { EASY: 40, NORMAL: 32, HARD: 26 }

/** Easy / Normal / Hard cards with one-line descriptions (`sudoku`: puzzle difficulty, shows the clue count instead). */
export function DifficultyPicker({ value, onChange, compact, sudoku }: { value: BotDifficulty; onChange: (d: BotDifficulty) => void; compact?: boolean; sudoku?: boolean }) {
  const t = useTheme()
  const g = useGamesT()
  return (
    <View style={{ gap: 8, flexDirection: compact ? 'row' : 'column' }}>
      {DIFFICULTIES.map((d) => {
        const m = DIFFICULTY_META[d]
        const sel = value === d
        const hint = sudoku ? `${SUDOKU_CLUES[d]} ${g('bg.clues')}` : g(m.hint)
        return (
          <Pressable key={d} onPress={() => onChange(d)} accessibilityRole="radio" accessibilityState={{ selected: sel }} style={{ flex: compact ? 1 : undefined, minHeight: 44, borderRadius: 14, padding: compact ? 10 : 12, backgroundColor: sel ? `${m.color}18` : t.colors.surface, borderWidth: 1, borderColor: sel ? m.color : t.colors.border, alignItems: compact ? 'center' : undefined, gap: 4 }}>
            <Row gap={6} style={{ alignItems: 'center' }}>
              <Ionicons name={m.icon} size={16} color={sel ? m.color : t.colors.textMuted} />
              <Txt weight="800" color={sel ? m.color : undefined}>{g(m.label)}</Txt>
              {!compact && <View style={{ flex: 1 }} />}
              {!compact && <Ionicons name={sel ? 'radio-button-on' : 'radio-button-off'} size={20} color={sel ? m.color : t.colors.textFaint} />}
            </Row>
            <Txt size="xs" muted numberOfLines={compact ? 2 : undefined} style={compact ? { textAlign: 'center' } : undefined}>{hint}</Txt>
          </Pressable>
        )
      })}
    </View>
  )
}

// ---------------------------------------------------------------- rows for the games home

function stateLabel(r: RoomView, g: (k: GamesKey) => string): { text: string; color: string | null } {
  if (r.state === 'LOBBY') return { text: g('rooms.inLobby'), color: null }
  if (r.state === 'PLAYING') return r.myTurn ? { text: g('rooms.yourTurn'), color: BRAND.green } : { text: g('rooms.playing'), color: null }
  return { text: g('rooms.finishedOrder'), color: null }
}

export function ActiveRoomRow({ room, onOpen }: { room: RoomView; onOpen: () => void }) {
  const t = useTheme()
  const g = useGamesT()
  const title = useGameTitle()
  const name = usePlayerName()
  const myId = useAuthStore((s) => s.userId)
  const others = room.players.filter((p) => p.userId !== myId)
  const st = stateLabel(room, g)
  const yourTurn = room.state === 'PLAYING' && room.myTurn
  return (
    <Pressable onPress={onOpen} style={({ pressed }) => [{ borderRadius: 14, padding: 10, backgroundColor: t.colors.surface, borderWidth: 0.5, borderColor: yourTurn ? BRAND.green : t.colors.border }, pressed && { opacity: 0.8 }]}>
      <Row>
        <GameTile game={room.game} />
        <View style={{ flex: 1, gap: 2 }}>
          <Txt weight="700" numberOfLines={1}>{title(room.game)} · {others.length ? others.map((p) => name(p.userId)).join(', ') : room.maxPlayers === 1 ? g('bg.solo') : g('rooms.waitingForPlayers')}</Txt>
          <Row gap={6} style={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <AvatarStack ids={room.players.map((p) => p.userId)} />
            <Txt size="xs" muted>{room.players.length}/{room.maxPlayers} · </Txt>
            <Txt size="xs" weight="700" color={st.color ?? t.colors.textMuted}>{st.text}</Txt>
            {roomHasBots(room) && <BotBadge />}
          </Row>
        </View>
        <View style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, backgroundColor: yourTurn ? BRAND.green : t.colors.surfaceAlt }}>
          <Txt size="sm" weight="700" color={yourTurn ? '#fff' : t.colors.text}>{yourTurn ? g('games.play') : g('games.continue')}</Txt>
        </View>
      </Row>
    </Pressable>
  )
}

export function AvatarStack({ ids, size = 22 }: { ids: string[]; size?: number }) {
  const name = usePlayerName()
  return (
    <Row gap={0}>
      {ids.slice(0, 4).map((id, i) => (
        <View key={id} style={{ marginLeft: i ? -size * 0.35 : 0, borderRadius: size / 2 + 1, borderWidth: 1.5, borderColor: 'transparent' }}>
          <PlayerAvatar id={id} name={name(id)} size={size} />
        </View>
      ))}
    </Row>
  )
}

export function InviteRow({ room, onOpen }: { room: RoomView; onOpen: () => void }) {
  const t = useTheme()
  const g = useGamesT()
  const title = useGameTitle()
  const name = usePlayerName()
  const join = useRooms((s) => s.join)
  const decline = useRooms((s) => s.decline)
  const [busy, setBusy] = useState(false)
  const act = async (fn: (id: string) => Promise<RoomView>, thenOpen: boolean) => {
    setBusy(true)
    try { await fn(room.id); if (thenOpen) onOpen() } catch { Alert.alert(g('games.error')) } finally { setBusy(false) }
  }
  return (
    <View style={{ borderRadius: 14, borderWidth: 1, borderColor: BRAND.violet, padding: 10, gap: 10, backgroundColor: 'rgba(124,58,237,0.06)' }}>
      <Row>
        <PeerAvatar id={room.hostId} name={name(room.hostId)} size={40} />
        <View style={{ flex: 1 }}>
          <Txt weight="700" numberOfLines={1}>{name(room.hostId)} {g('rooms.invitedYou')} {title(room.game)}</Txt>
          <Txt size="xs" muted>{room.players.length}/{room.maxPlayers} {g('rooms.players')}{room.game === 'LUDO' ? ` · ${room.mode === 'TEAM' ? g('rooms.modeTeam') : room.mode === 'QUICK' ? g('rooms.modeQuick') : g('rooms.modeClassic')}` : ''}</Txt>
        </View>
        <GameTile game={room.game} size={34} />
      </Row>
      <Row>
        <Pressable disabled={busy} onPress={() => act(decline, false)} style={{ flex: 1, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.surfaceAlt }}>
          <Txt weight="700">{g('games.decline')}</Txt>
        </Pressable>
        <Pressable disabled={busy} onPress={() => act(join, true)} style={{ flex: 1 }}>
          <LinearGradient colors={BRAND.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }}>
            <Txt weight="700" color="#fff">{g('games.accept')}</Txt>
          </LinearGradient>
        </Pressable>
      </Row>
    </View>
  )
}

export function RecentRoomRow({ room, onOpen }: { room: RoomSummary; onOpen: () => void }) {
  const t = useTheme()
  const g = useGamesT()
  const title = useGameTitle()
  const name = usePlayerName()
  const myId = useAuthStore((s) => s.userId)
  const rank = room.myRank ?? 0
  const casual = summaryIsCasual(room)
  const bots = summaryHasBots(room)
  // Casual (computer) rooms never move the rating: the contract sends 0 deltas, and we show none.
  const delta = casual ? null : room.myRatingDelta
  const others = room.players.filter((id) => id !== myId).map((id) => name(id))
  const solo = others.length === 0
  const head = recentHeadline({ game: room.game, rank, myScore: room.myScore, solo })
  const drawn = head === 'draw'
  const won = head === 'won'
  const color = won ? BRAND.green : head === 'place' ? BRAND.pink : t.colors.textMuted
  return (
    <Pressable onPress={onOpen} style={({ pressed }) => [{ borderRadius: 14, padding: 10, backgroundColor: t.colors.surface, borderWidth: 0.5, borderColor: t.colors.border }, pressed && { opacity: 0.8 }]}>
      <Row>
        <View collapsable={false}>
          <GameTile game={room.game} size={34} />
          {bots && <View style={{ position: 'absolute', right: -4, bottom: -4, borderRadius: 8, borderWidth: 1.5, borderColor: t.colors.surface }}><BotAvatar size={16} /></View>}
        </View>
        <View style={{ flex: 1 }}>
          <Txt weight="700" numberOfLines={1} color={drawn ? t.colors.textMuted : color}>{won ? g('games.youWon') : drawn ? g('bg.draw') : head === 'place' ? placeLabel(rank, g) : g('rooms.finishedOrder')} · {title(room.game)}</Txt>
          <Txt size="xs" muted numberOfLines={1}>{solo ? g('bg.solo') : `${bots ? g('rooms.vsComputer') : g('games.vs')} ${others.join(', ')}`}{showRecentScore({ game: room.game, myScore: room.myScore, solo }) ? ` · ${g('rooms.score')} ${room.myScore}` : ''}</Txt>
        </View>
        {delta != null && <Txt weight="800" color={delta > 0 ? BRAND.green : delta < 0 ? BRAND.pink : t.colors.textMuted}>{delta > 0 ? `+${delta}` : delta}</Txt>}
        {casual && <View style={{ alignItems: 'flex-end', gap: 2 }}><Txt size="xs" faint>{g('rooms.casual')}</Txt></View>}
      </Row>
    </Pressable>
  )
}

export function placeLabel(rank: number, g: (k: GamesKey) => string): string {
  const keys: GamesKey[] = ['rooms.place1', 'rooms.place2', 'rooms.place3', 'rooms.place4', 'rooms.place5', 'rooms.place6']
  return rank >= 1 && rank <= 6 ? g(keys[rank - 1]) : `#${rank}`
}

/** Transient "New invitation" banner, driven by roomStore.toast. */
export function InviteToast() {
  const g = useGamesT()
  const router = useRouter()
  const title = useGameTitle()
  const name = usePlayerName()
  const toast = useRooms((s) => s.toast)
  const clearToast = useRooms((s) => s.clearToast)
  const insets = useSafeAreaInsets()
  const [slide] = useState(() => new Animated.Value(-120))
  useEffect(() => {
    if (!toast) return
    Animated.spring(slide, { toValue: 0, friction: 7, useNativeDriver: true }).start()
    const timer = setTimeout(() => Animated.timing(slide, { toValue: -120, duration: 250, useNativeDriver: true }).start(() => clearToast()), 6000)
    return () => clearTimeout(timer)
  }, [toast, slide, clearToast])
  if (!toast) return null
  return (
    <Animated.View style={{ position: 'absolute', left: 12, right: 12, top: insets.top + 8, transform: [{ translateY: slide }], zIndex: 50 }}>
      <Pressable onPress={() => { clearToast(); router.push(roomRoute(toast.roomId) as never) }}>
        <LinearGradient colors={BRAND.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ borderRadius: 16, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="mail-unread" size={18} color="#fff" /></View>
          <View style={{ flex: 1 }}>
            <Txt size="xs" weight="700" color="rgba(255,255,255,0.85)">{g('rooms.newInvite')}</Txt>
            <Txt weight="800" color="#fff" numberOfLines={1}>{name(toast.hostId)} {g('rooms.invitedYou')} {title(toast.game)}</Txt>
          </View>
          <Txt weight="800" color="#fff">{g('rooms.open')}</Txt>
        </LinearGradient>
      </Pressable>
    </Animated.View>
  )
}

/** Pending invites for me, derived from the active rooms list. */
export function usePendingInvites(): RoomView[] {
  const myId = useAuthStore((s) => s.userId)
  const active = useRooms((s) => s.active)
  const rooms = useRooms((s) => s.rooms)
  return useMemo(() => active.map((id) => rooms[id]).filter((r): r is RoomView => !!r && isPendingInviteFor(r, myId)), [active, rooms, myId])
}
