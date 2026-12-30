import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Animated, Easing, Pressable, ScrollView, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { Screen, Header, Loader, Txt, Row } from '../../../ui/components'
import { useTheme, BRAND } from '../../../ui/theme'
import { PeerAvatar } from '../../../ui/PhotoAvatar'
import { useAuthStore } from '../../../core/auth/authStore'
import { useGames, ratingFor } from '../../../features/games/store'
import { useRooms, isPendingInviteFor } from '../../../features/games/roomStore'
import { useGamesT, useGameTitle, MatchGate, GradientButton } from '../../../features/games/ui'
import { useRoom, usePlayerName, CreateRoomSheet, TierBadge, GameTile, placeLabel, PlayerAvatar, SeatName, TeamTag, TEAM_ACCENT, PracticeNote, DifficultyChip, teamLabel } from '../../../features/games/roomUi'
import { LudoBoard } from '../../../features/games/ludo/LudoBoard'
import { ChessBoard, MoveList } from '../../../features/games/chess/ChessBoard'
import { SudokuBoard, Confetti, fmtElapsed } from '../../../features/games/sudoku/SudokuBoard'
import { SEAT_COLORS } from '../../../features/games/ludo/geometry'
import { roomRoute, isBotPlayer, isCasualRoom, roomHasBots, teamOf, type ChessView, type LudoView, type RoomPlayer, type RoomView, type SudokuView } from '../../../features/games/roomTypes'
import type { GamesKey } from '../../../core/i18n/extra/games'
import { roomsApi } from '../../../modules/rooms'
import { ContactMultiPicker } from '../../../features/games/ContactMultiPicker'
import { useRMiscT } from '../../../core/i18n/extra/r1116Misc'
import { useR1123GamesT, type R1123GamesKey } from '../../../core/i18n/extra/r1123Games'
import { LudoColorPicker } from '../../../features/games/ludo/ColorPicker'
import { useLudoSound } from '../../../features/games/ludo/sounds'
import { LUDO_COLOR_KEYS, LUDO_PICK_ORDER, rankingMarks } from '../../../features/games/ludo/r1123Ludo'

/**
 * /game/room/:id — one screen for the whole life of a room: Lobby (LOBBY), the game board (PLAYING,
 * routed by `view.game`) and the Result (FINISHED). State comes from the room store (realtime frames,
 * polling fallback while offline); nothing is declared won until the server's `result` arrives.
 */
export default function RoomScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const t = useTheme()
  const g = useGamesT()
  const title = useGameTitle()
  const { room, error, notFound, offline, reload } = useRoom(id)
  const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/games' as never))
  const leaveGame = useLeaveGame(room)
  const ludoPlaying = room?.game === 'LUDO' && room.state === 'PLAYING'

  return (
    // Bottom edge too: with Android edge-to-edge the last controls sat under the navigation bar.
    <Screen glow edges={['top', 'bottom']}>
      <Header title={room ? title(room.game) : g('rooms.lobby')} subtitle={room ? modeLabel(room, g) : undefined} onBack={back}
        right={offline || ludoPlaying ? (
          <Row gap={8} style={{ alignItems: 'center' }}>
            {offline && <Ionicons name="cloud-offline-outline" size={20} color={BRAND.pink} />}
            {ludoPlaying && <LudoSoundToggle />}
            {ludoPlaying && leaveGame && <LeaveChip onPress={leaveGame} />}
          </Row>
        ) : undefined} />
      {offline && (
        <View style={{ marginHorizontal: t.spacing.lg, marginBottom: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: 'rgba(236,72,153,0.12)' }}>
          <Txt size="xs" weight="700" color={BRAND.pink}>{g('rooms.offline')}</Txt>
        </View>
      )}
      {notFound ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: t.spacing.xl, gap: 12 }}>
          <Ionicons name="help-buoy-outline" size={40} color={t.colors.textFaint} />
          <Txt weight="700" style={{ textAlign: 'center' }}>{g('rooms.roomNotFound')}</Txt>
          <Pressable onPress={back} style={{ paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10, backgroundColor: t.colors.surfaceAlt }}><Txt weight="700">{g('games.backToGames')}</Txt></Pressable>
        </View>
      ) : (
        <MatchGate error={room ? null : error} onRetry={reload}>
          {!room ? <Loader /> : room.state === 'LOBBY' ? <Lobby room={room} /> : room.state === 'PLAYING' ? <Playing room={room} /> : room.state === 'FINISHED' ? <Result room={room} /> : <Abandoned onBack={back} />}
        </MatchGate>
      )}
    </Screen>
  )
}

/**
 * "Leave Game?" confirmation (16 Nov wording, row 116): Cancel / Leave Game. After leaving, the match is gone from my
 * lists (store + server), the others play on. Null when I'm not (or no longer) seated in a running match.
 */
function useLeaveGame(room: RoomView | undefined): (() => void) | null {
  const rm = useRMiscT()
  const g = useGamesT()
  const router = useRouter()
  const leave = useRooms((s) => s.leave)
  const myId = useAuthStore((s) => s.userId)
  if (!room || room.state !== 'PLAYING') return null
  const me = room.players.find((p) => p.userId === myId)
  if (!me || me.left) return null
  return () => Alert.alert(rm('rmisc.game.leaveTitle'), rm('rmisc.game.leaveBody'), [
    { text: rm('rmisc.game.cancel'), style: 'cancel' },
    { text: rm('rmisc.game.leaveBtn'), style: 'destructive', onPress: () => { void leave(room.id).then(() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/games' as never))).catch(() => Alert.alert(g('games.error'))) } }
  ])
}

function LeaveChip({ onPress }: { onPress: () => void }) {
  const t = useTheme()
  const rm = useRMiscT()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={rm('rmisc.game.leaveBtn')} hitSlop={8} style={{ maxWidth: 150, flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 34, paddingHorizontal: 10, borderRadius: 17, backgroundColor: t.colors.surfaceAlt }}>
      <Ionicons name="exit-outline" size={16} color={t.colors.danger} />
      <Txt size="sm" weight="700" color={t.colors.danger} numberOfLines={1} style={{ flexShrink: 1 }}>{rm('rmisc.game.leaveBtn')}</Txt>
    </Pressable>
  )
}

function LudoSoundToggle() {
  const t = useTheme()
  const rg = useR1123GamesT()
  const on = useLudoSound((s) => s.on)
  const toggle = useLudoSound((s) => s.toggle)
  return (
    <Pressable onPress={toggle} accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel={on ? rg('rg.play.soundOn') : rg('rg.play.soundOff')} hitSlop={8} style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.surfaceAlt }}>
      <Ionicons name={on ? 'volume-high' : 'volume-mute'} size={18} color={t.colors.text} />
    </Pressable>
  )
}

function modeLabel(room: RoomView, g: ReturnType<typeof useGamesT>): string {
  const mode = room.mode === 'TEAM' ? g('rooms.modeTeam') : room.mode === 'QUICK' ? g('rooms.modeQuick') : g('rooms.modeClassic')
  // Bots contract: a room with computer players (or a one-seat Sudoku) is casual — no rating change.
  const kind = isCasualRoom(room) ? (roomHasBots(room) ? `${g('rooms.vsComputer')} · ${g('rooms.casual')}` : g('rooms.casual')) : g('rooms.ranked')
  const solo = room.game === 'SUDOKU' && room.maxPlayers === 1
  const who = solo ? g('bg.solo') : `${room.players.length}/${room.maxPlayers} ${g('rooms.players')}`
  return `${room.game === 'LUDO' ? `${mode} · ` : ''}${who} · ${kind}`
}

/** Chess end reason as a sentence piece: "by checkmate", "Stalemate"… (contract §4 reasons). */
function chessReasonLabel(reason: string | undefined, winner: boolean, g: (k: GamesKey) => string): string | null {
  if (!reason) return null
  const map: Record<string, GamesKey> = winner
    ? { checkmate: 'bg.byCheckmate', resignation: 'bg.byResignation', timeout: 'bg.byTimeout', abandoned: 'bg.byAbandoned' }
    : { stalemate: 'bg.drawStalemate', agreement: 'bg.drawAgreement', fifty_moves: 'bg.drawFifty', threefold: 'bg.drawThreefold', insufficient_material: 'bg.drawInsufficient', timeout: 'bg.drawTimeout' }
  const k = map[reason]
  return k ? g(k) : null
}

// ---------------------------------------------------------------- lobby

function Lobby({ room }: { room: RoomView }) {
  const t = useTheme()
  const g = useGamesT()
  const title = useGameTitle()
  const router = useRouter()
  const name = usePlayerName()
  const myId = useAuthStore((s) => s.userId)
  const setReady = useRooms((s) => s.setReady)
  const start = useRooms((s) => s.start)
  const leave = useRooms((s) => s.leave)
  const join = useRooms((s) => s.join)
  const decline = useRooms((s) => s.decline)
  const loadRoom = useRooms((s) => s.loadRoom)
  const [busy, setBusy] = useState(false)
  const [invite, setInvite] = useState(false)
  const me = room.players.find((p) => p.userId === myId)
  const host = room.hostId === myId
  const invitee = isPendingInviteFor(room, myId)
  const pendingInvites = room.invites.filter((i) => i.state === 'PENDING' && !room.players.some((p) => p.userId === i.userId))
  const declined = room.invites.filter((i) => i.state === 'DECLINED')
  const freeSeats = Math.max(0, room.maxPlayers - room.players.length - pendingInvites.length)
  const readyCount = room.players.filter((p) => p.ready).length

  const run = async (fn: () => Promise<unknown>, onDone?: () => void) => {
    setBusy(true)
    try { await fn(); onDone?.() } catch (e: unknown) { Alert.alert(g('games.error'), e instanceof Error ? e.message : undefined) } finally { setBusy(false) }
  }
  const onLeave = () => Alert.alert(g('rooms.leaveConfirm'), undefined, [
    { text: g('rooms.cancel'), style: 'cancel' },
    { text: g('rooms.leaveRoom'), style: 'destructive', onPress: () => run(() => leave(room.id), () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/games' as never))) }
  ])
  const inviteMore = async (ids: string[]) => {
    // Not in the base contract: best-effort POST /rooms/{id}/invite; falls back to an error alert.
    await roomsApi.inviteMore(room.id, ids)
    await loadRoom(room.id)
  }

  const rg = useR1123GamesT()
  // Ludo: a colour is a seat (any of the four), so list the taken colours plus enough free ones for the open places.
  const slotSeats: number[] = room.game === 'LUDO' && room.mode !== 'TEAM'
    ? (() => {
      const taken = room.players.map((p) => p.seat)
      const free = LUDO_PICK_ORDER.filter((x) => !taken.includes(x)).slice(0, Math.max(0, room.maxPlayers - taken.length))
      return [...taken, ...free].sort((a, b) => a - b)
    })()
    : Array.from({ length: room.maxPlayers }, (_, s) => s)
  const seats = slotSeats.map((s) => room.players.find((p) => p.seat === s) ?? null)
  const team = room.mode === 'TEAM'
  const myTeam = me ? teamOf(me) : null
  const invitesForSeats: (typeof pendingInvites[number] | null)[] = []
  seats.forEach((p, i) => { invitesForSeats[slotSeats[i]] = p ? null : pendingInvites[invitesForSeats.filter(Boolean).length] ?? null })
  const seatRow = (p: RoomPlayer | null, s: number) => {
    const color = room.game === 'LUDO' ? SEAT_COLORS[s] : room.game === 'CHESS' ? (s === 0 ? '#F7F1E3' : '#2A2A2E') : BRAND.violet
    const seatText = room.game === 'CHESS' ? (s === 0 ? g('bg.white') : g('bg.black')) : room.game === 'LUDO' ? rg(`rg.color.${LUDO_COLOR_KEYS[s]}` as R1123GamesKey) : `${g('rooms.seat')} ${s + 1}`
    if (p) {
      const bot = isBotPlayer(p)
      return (
        <Row key={s} style={{ paddingVertical: 6 }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color, borderWidth: room.game === 'CHESS' ? 1 : 0, borderColor: t.colors.border }} />
          <PlayerAvatar id={p.userId} name={name(p.userId)} size={40} bot={bot} />
          <View style={{ flex: 1 }}>
            <Row gap={6}>
              <SeatName player={p} room={room} />
              {p.userId === room.hostId && <Ionicons name="ribbon" size={14} color="#F59E0B" />}
            </Row>
            <Txt size="xs" muted>{seatText}{team ? ` · ${teamLabel(teamOf(p), g)}` : ''}{p.userId === room.hostId ? ` · ${g('rooms.host')}` : ''}</Txt>
          </View>
          <Row gap={4} style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: p.ready ? 'rgba(34,197,94,0.15)' : t.colors.surfaceAlt }}>
            <Ionicons name={p.ready ? 'checkmark-circle' : 'ellipse-outline'} size={14} color={p.ready ? BRAND.green : t.colors.textFaint} />
            <Txt size="xs" weight="700" color={p.ready ? BRAND.green : t.colors.textMuted}>{p.ready ? g('rooms.ready') : g('rooms.notReady')}</Txt>
          </Row>
        </Row>
      )
    }
    const inv = invitesForSeats[s]
    if (inv) {
      return (
        <Row key={s} style={{ paddingVertical: 6, opacity: 0.7 }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color, opacity: 0.4 }} />
          <PeerAvatar id={inv.userId} name={name(inv.userId)} size={40} />
          <View style={{ flex: 1 }}>
            <Txt weight="700" numberOfLines={1}>{name(inv.userId)}</Txt>
            <Txt size="xs" muted>{g('rooms.invited')} · {g('rooms.waiting')}…</Txt>
          </View>
          <Ionicons name="hourglass-outline" size={18} color={t.colors.textFaint} />
        </Row>
      )
    }
    return (
      <Row key={s} style={{ paddingVertical: 6, opacity: 0.6 }}>
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: t.colors.border }} />
        <View style={{ width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderStyle: 'dashed', borderColor: t.colors.textFaint, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="person-add-outline" size={16} color={t.colors.textFaint} /></View>
        <View style={{ flex: 1 }}>
          <Txt muted>{g('rooms.emptySeat')}</Txt>
          {team && <Txt size="xs" faint>{g('rooms.seat')} {s + 1} · {teamLabel(s % 2, g)}</Txt>}
        </View>
      </Row>
    )
  }
  // TEAM (contract: seats 1+3 vs 2+4): group the seat rows under Team A / Team B so partners are obvious.
  const teamGroup = (tm: number) => (
    <View key={tm} style={{ borderRadius: 12, borderWidth: 1, borderColor: `${TEAM_ACCENT[tm]}55`, backgroundColor: `${TEAM_ACCENT[tm]}0D`, padding: 8, gap: 2 }}>
      <TeamTag team={tm} mine={myTeam === tm} />
      {seats.map((p, i) => ((p ? teamOf(p) : slotSeats[i] % 2) === tm ? seatRow(p, slotSeats[i]) : null))}
    </View>
  )
  return (
    <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: 14 }}>
      {invitee && (
        <LinearGradient colors={BRAND.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 16, padding: 14, gap: 10 }}>
          <Txt weight="800" color="#fff">{g('rooms.youAreInvited')}</Txt>
          <Txt size="sm" color="rgba(255,255,255,0.9)">{name(room.hostId)} {g('rooms.invitedYou')} {title(room.game)}</Txt>
          <Row>
            <Pressable disabled={busy} onPress={() => run(() => decline(room.id), () => router.back())} style={{ flex: 1, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.25)' }}><Txt weight="700" color="#fff">{g('games.decline')}</Txt></Pressable>
            <Pressable disabled={busy} onPress={() => run(() => join(room.id))} style={{ flex: 1, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' }}><Txt weight="800" color={BRAND.violet}>{g('rooms.join')}</Txt></Pressable>
          </Row>
        </LinearGradient>
      )}

      <View style={{ borderRadius: 18, backgroundColor: t.colors.card, borderWidth: 0.5, borderColor: t.colors.border, padding: 12, gap: 8 }}>
        <Row>
          <GameTile game={room.game} size={36} />
          <Txt weight="800" style={{ flex: 1 }}>{g('rooms.lobby')}</Txt>
          {(roomHasBots(room) || room.game === 'SUDOKU') && <DifficultyChip difficulty={room.difficulty} size="md" />}
          <Txt size="xs" weight="700" muted>{readyCount}/{room.players.length} {g('rooms.ready')}</Txt>
        </Row>
        {room.game === 'SUDOKU' && <Txt size="xs" muted>{g('bg.sudokuTag')}</Txt>}
        {room.game === 'CHESS' && <Txt size="xs" muted>{g('bg.chessTag')}</Txt>}
        {isCasualRoom(room) && <PracticeNote />}
        {team ? [0, 1].map(teamGroup) : seats.map((p, i) => seatRow(p, slotSeats[i]))}
        {declined.length > 0 && <Txt size="xs" muted>{g('rooms.declinedInvite')}: {declined.map((d) => name(d.userId)).join(', ')}</Txt>}
      </View>

      {/* Row 112: pick a unique colour (Red, Green, Blue, Yellow) */}
      {me && room.game === 'LUDO' && <LudoColorPicker room={room} />}

      {me && (
        <View style={{ gap: 10 }}>
          {room.game === 'LUDO' && <Txt size="xs" muted style={{ textAlign: 'center' }}>{rg('rg.lobby.autoStart')}</Txt>}
          <Pressable disabled={busy} onPress={() => run(() => setReady(room.id, !me.ready))} style={{ height: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, backgroundColor: me.ready ? 'rgba(34,197,94,0.15)' : t.colors.surface, borderWidth: 1.5, borderColor: me.ready ? BRAND.green : t.colors.border }}>
            <Ionicons name={me.ready ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={me.ready ? BRAND.green : t.colors.textMuted} />
            <Txt weight="800" color={me.ready ? BRAND.green : t.colors.text}>{me.ready ? g('rooms.ready') : g('rooms.imReady')}</Txt>
          </Pressable>
          {host && (
            <>
              <GradientButton title={g('rooms.startGame')} disabled={!room.canStart || busy} onPress={() => run(() => start(room.id))} />
              {!room.canStart && (
                <Txt size="xs" muted style={{ textAlign: 'center' }}>
                  {room.players.length < room.minPlayers ? `${g('rooms.needPlayers')} ${room.minPlayers} ${g('rooms.players')}` : g('rooms.waitingReady')}
                </Txt>
              )}
              {freeSeats > 0 && (
                <Pressable disabled={busy} onPress={() => setInvite(true)} style={{ height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, backgroundColor: t.colors.surfaceAlt }}>
                  <Ionicons name="person-add" size={16} color={t.colors.text} />
                  <Txt weight="700">{g('rooms.inviteMore')}</Txt>
                </Pressable>
              )}
            </>
          )}
          {!host && !me.ready && <Txt size="xs" muted style={{ textAlign: 'center' }}>{g('rooms.waitingForPlayers')}</Txt>}
          <Pressable disabled={busy} onPress={onLeave} style={{ height: 46, alignItems: 'center', justifyContent: 'center' }}>
            <Txt weight="700" color={t.colors.danger}>{g('rooms.leaveRoom')}</Txt>
          </Pressable>
        </View>
      )}

      <InviteMoreSheet visible={invite} onClose={() => setInvite(false)} room={room} max={freeSeats} onInvite={inviteMore} />
    </ScrollView>
  )
}

/** Thin wrapper over CreateRoomSheet's contact picker for adding invitees to an existing lobby. */
function InviteMoreSheet({ visible, onClose, room, max, onInvite }: { visible: boolean; onClose: () => void; room: RoomView; max: number; onInvite: (ids: string[]) => Promise<void> }) {
  const g = useGamesT()
  const exclude = new Set([...room.players.map((p) => p.userId), ...room.invites.map((i) => i.userId)])
  return (
    <ContactMultiPicker visible={visible} onClose={onClose} max={max} exclude={exclude} title={g('rooms.inviteMore')}
      onDone={async (ids) => { try { await onInvite(ids); onClose() } catch (e: unknown) { Alert.alert(g('games.error'), e instanceof Error ? e.message : undefined) } }} />
  )
}

// ---------------------------------------------------------------- playing

function Playing({ room }: { room: RoomView }) {
  const t = useTheme()
  const g = useGamesT()
  const rm = useRMiscT()
  const router = useRouter()
  const action = useRooms((s) => s.action)
  const leave = useRooms((s) => s.leave)
  const loadRoom = useRooms((s) => s.loadRoom)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const send = useCallback(async (payload: Record<string, unknown>) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    try { await action(room.id, payload) }
    catch (e: unknown) {
      // 409 = illegal / not your turn / stale view: the server is right, refresh our copy quietly.
      const status = (e as { response?: { status?: number } })?.response?.status
      if (status === 409 || status === 400) void loadRoom(room.id).catch(() => undefined)
      else Alert.alert(g('games.error'), e instanceof Error ? e.message : undefined)
    } finally { busyRef.current = false; setBusy(false) }
  }, [action, loadRoom, room.id, g])
  // Tester row 43: "Leave Game?" with the full consequence spelled out, Cancel / Leave Game.
  const onLeave = () => Alert.alert(rm('rmisc.game.leaveTitle'), rm('rmisc.game.leaveBody'), [
    { text: rm('rmisc.game.cancel'), style: 'cancel' },
    { text: rm('rmisc.game.leaveBtn'), style: 'destructive', onPress: () => { void leave(room.id).then(() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/games' as never))).catch(() => Alert.alert(g('games.error'))) } }
  ])
  const me = room.players.find((p) => p.seat === room.mySeat)
  const canLeave = !!me && !me.left
  const ludo = room.game === 'LUDO'
  // Rows 37 + 113: Ludo is laid out to the screen — no scroll view at all. Players sit around the board, the big
  // dice is at the bottom centre, "Leave Game" and the sound toggle live in the header. The board takes the height
  // that's left (LudoBoard / r1123Ludo.LUDO_LAYOUT), so a 360×640 dp phone shows everything at once.
  if (ludo) {
    return (
      <View style={{ flex: 1, paddingHorizontal: 10, paddingTop: 2, paddingBottom: 8 }}>
        {room.match ? (
          <LudoBoard room={room} view={room.match as LudoView} busy={busy} onRoll={() => send({ roll: true })} onMove={(token) => send({ token })} onBack={() => send({ back: true })} />
        ) : <Loader />}
      </View>
    )
  }
  return (
    <ScrollView contentContainerStyle={{ flexGrow: 1, padding: t.spacing.md, paddingTop: ludo ? 4 : t.spacing.md, gap: ludo ? 8 : 12, paddingBottom: ludo ? t.spacing.md : 30 }}>
      {(isCasualRoom(room) || (ludo && canLeave)) && (
        <Row gap={8} style={{ alignItems: 'center', flexWrap: 'wrap' }}>
          {isCasualRoom(room) && <PracticeNote />}
          {isCasualRoom(room) && roomHasBots(room) && <DifficultyChip difficulty={room.difficulty} />}
          {ludo && canLeave && (
            <Pressable onPress={onLeave} accessibilityRole="button" hitSlop={8} style={{ marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32, paddingHorizontal: 10, borderRadius: 16, backgroundColor: t.colors.surfaceAlt }}>
              <Ionicons name="exit-outline" size={16} color={t.colors.danger} />
              <Txt size="sm" weight="700" color={t.colors.danger}>{rm('rmisc.game.leaveBtn')}</Txt>
            </Pressable>
          )}
        </Row>
      )}
      {room.game === 'CHESS' && room.match && (
        <ChessBoard room={room} view={room.match as ChessView} busy={busy}
          onMove={(from, to, promotion) => send(promotion ? { from, to, promotion } : { from, to })}
          onResign={() => send({ resign: true })} onOfferDraw={() => send({ offerDraw: true })} onAcceptDraw={() => send({ acceptDraw: true })} onDeclineDraw={() => send({ declineDraw: true })} />
      )}
      {room.game === 'SUDOKU' && room.match && (
        <SudokuBoard room={room} view={room.match as SudokuView} busy={busy} onEnter={(r, c, v) => send({ r, c, v })} onHint={() => send({ hint: true })} />
      )}
      {!room.match && <Loader />}
      {canLeave && !ludo && (
        <Pressable onPress={onLeave} style={{ height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Txt size="sm" weight="700" color={t.colors.danger}>{rm('rmisc.game.leaveBtn')}</Txt>
        </Pressable>
      )}
    </ScrollView>
  )
}

// ---------------------------------------------------------------- result

function Result({ room }: { room: RoomView }) {
  const t = useTheme()
  const g = useGamesT()
  const rg = useR1123GamesT()
  const title = useGameTitle()
  const router = useRouter()
  const name = usePlayerName()
  const myId = useAuthStore((s) => s.userId)
  const ratings = useGames((s) => s.ratings)
  const loadRatings = useGames((s) => s.loadRatings)
  const rematch = useRooms((s) => s.rematch)
  const createSolo = useRooms((s) => s.createSolo)
  const loadFinished = useRooms((s) => s.loadFinished)
  const [busy, setBusy] = useState(false)
  const [picker, setPicker] = useState(false)
  const result = room.result
  useEffect(() => { void loadRatings().catch(() => undefined); void loadFinished().catch(() => undefined) }, [loadRatings, loadFinished])
  const [scale] = useState(() => new Animated.Value(0.6))
  const [fade] = useState(() => new Animated.Value(0))
  useEffect(() => {
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, friction: 5, tension: 80, useNativeDriver: true }),
      Animated.timing(fade, { toValue: 1, duration: 350, easing: Easing.out(Easing.quad), useNativeDriver: true })
    ]).start()
  }, [scale, fade])

  // The server's result is the only source of truth. Until it arrives, show a neutral "finishing" card.
  if (!result) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: t.spacing.xl }}>
        <Loader />
        <Txt muted>{g('games.waitingFinish')}</Txt>
      </View>
    )
  }
  const me = room.players.find((p) => p.userId === myId)
  const team = room.mode === 'TEAM'
  const myTeam = me ? teamOf(me) : null
  const winner = result.winnerId
  const winnerPlayer = room.players.find((p) => p.userId === winner)
  const winnerTeam = winnerPlayer ? teamOf(winnerPlayer) : null
  const won = !!myId && (winner === myId || (team && winnerTeam != null && winnerTeam === myTeam))
  const ranking = result.ranking.length ? result.ranking : [...room.players].sort((a, b) => (a.resultRank ?? 99) - (b.resultRank ?? 99)).map((p) => p.userId)
  const myRank = ranking.indexOf(myId ?? '') + 1
  // Casual (computer / solo) rooms: the contract sends 0 deltas and touches no rating — show the practice note instead.
  const casual = isCasualRoom(room)
  const myDelta = casual ? null : result.ratingDeltas?.[myId ?? ''] ?? me?.ratingDelta ?? null
  const rating = ratingFor(ratings, room.game)
  const chess = room.game === 'CHESS' ? (room.match as ChessView | null) : null
  const sudoku = room.game === 'SUDOKU' ? (room.match as SudokuView | null) : null
  const soloSudoku = room.game === 'SUDOKU' && room.maxPlayers === 1
  const solved = !!sudoku?.mine?.done
  const draw = !winner
  const colors: readonly [string, string] = won || (soloSudoku && solved) ? ['#22C55E', '#0EA5E9'] : draw ? ['#64748B', '#334155'] : ['#EC4899', '#7C3AED']
  let headline: string
  if (soloSudoku) headline = solved ? g('bg.solved') : g('bg.outOfRace')
  else if (won) headline = team ? g('rooms.yourTeamWon') : g('games.youWon')
  else if (draw) headline = chess ? g('bg.draw') : g('games.drawMatch')
  else headline = team ? g('rooms.yourTeamLost') : myRank > 0 ? `${placeLabel(myRank, g)} · ${g('games.youLost')}` : g('games.youLost')
  const reason = chess ? chessReasonLabel(chess.result?.reason, !draw, g) : null
  const winnerText = winner ? (team && winnerTeam != null ? `${teamLabel(winnerTeam, g)} · ${name(winner)}` : name(winner)) : ''
  const subline = chess
    ? (draw ? reason ?? '' : `${winnerText} ${g('bg.wins')}${reason ? ` ${reason}` : ''}`)
    : soloSudoku && sudoku?.mine ? `${g('bg.solvedIn')} ${fmtElapsed(sudoku.mine.elapsedMs ?? 0)} · ${sudoku.mine.mistakes} ${g('bg.mistakes').toLowerCase()}`
    : winner ? `${g('rooms.winner')}: ${winnerText}` : ''
  // TEAM standings: group by team (winning team first), each with its accent; otherwise the plain ranking.
  // Row 116: players knocked out after five robot turns are marked Eliminated in the final ranking.
  const marks = room.game === 'LUDO' ? rankingMarks(room.match as LudoView | null, room.players) : {}
  const standingGroups: { team: number | null; ids: string[] }[] = team
    ? [winnerTeam ?? 0, winnerTeam == null ? 1 : 1 - winnerTeam].map((tm) => ({ team: tm, ids: ranking.filter((uid) => { const p = room.players.find((x) => x.userId === uid); return p && teamOf(p) === tm }) }))
    : [{ team: null, ids: ranking }]

  const doRematch = async () => {
    setBusy(true)
    try {
      // A one-seat Sudoku has nobody to rematch: start a fresh solo puzzle at the same difficulty instead.
      const r = soloSudoku ? await createSolo({ game: 'SUDOKU', bots: 0, difficulty: (room.difficulty ?? 'NORMAL') }) : await rematch(room.id)
      router.replace(roomRoute(r.id) as never)
    }
    catch (e: unknown) { Alert.alert(g('games.error'), e instanceof Error ? e.message : undefined) }
    finally { setBusy(false) }
  }
  const others = room.players.filter((p) => p.userId !== myId).map((p) => p.userId)
  const celebrate = won || (soloSudoku && solved)

  return (
    <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: 14, paddingBottom: 30 }}>
      <Animated.View style={{ opacity: fade, transform: [{ scale }], borderRadius: 22, overflow: 'hidden', backgroundColor: t.colors.card, borderWidth: 0.5, borderColor: t.colors.border }}>
        <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ padding: 20, alignItems: 'center', gap: 8 }}>
          {celebrate && <Confetti count={24} />}
          {winnerPlayer && !soloSudoku ? (
            <View style={{ borderRadius: 40, borderWidth: 3, borderColor: 'rgba(255,255,255,0.9)', padding: 2 }}>
              <PlayerAvatar id={winnerPlayer.userId} name={name(winnerPlayer.userId)} size={64} bot={isBotPlayer(winnerPlayer)} />
            </View>
          ) : (
            <Ionicons name={celebrate ? 'trophy' : draw ? 'remove-circle-outline' : 'medal-outline'} size={44} color="#fff" />
          )}
          <Txt size="xxl" weight="800" color="#fff" style={{ textAlign: 'center' }}>{headline}</Txt>
          {!!subline && <Txt color="rgba(255,255,255,0.92)" weight="700" style={{ textAlign: 'center' }}>{subline}</Txt>}
          <Txt size="xs" color="rgba(255,255,255,0.8)">{title(room.game)}{room.game === 'LUDO' ? ` · ${modeLabel(room, g).split(' · ')[0]}` : ''}</Txt>
        </LinearGradient>
        <View style={{ padding: 16, gap: 14 }}>
          {casual && (
            <Row gap={8} style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
              <PracticeNote />
              {(roomHasBots(room) || room.game === 'SUDOKU') && <DifficultyChip difficulty={room.difficulty} size="md" />}
            </Row>
          )}
          <Row style={{ justifyContent: 'space-around' }}>
            {!casual && (
              <View style={{ alignItems: 'center', gap: 2 }}>
                <Txt size="xxl" weight="800" color={(myDelta ?? 0) > 0 ? BRAND.green : (myDelta ?? 0) < 0 ? BRAND.pink : t.colors.textMuted}>{myDelta == null ? '–' : myDelta > 0 ? `+${myDelta}` : `${myDelta}`}</Txt>
                <Txt size="xs" muted>{g('games.ratingChange')}</Txt>
              </View>
            )}
            {rating && !casual && (
              <>
                <View style={{ alignItems: 'center', gap: 2 }}>
                  <Txt size="xxl" weight="800" color={BRAND.violet}>{rating.rating}</Txt>
                  <Txt size="xs" muted>{g('games.rating')}</Txt>
                </View>
                <View style={{ alignItems: 'center', gap: 4 }}>
                  <TierBadge tier={rating.tier} rating={rating.rating} size="md" />
                  <Txt size="xs" muted>{g('rooms.tier')}</Txt>
                </View>
              </>
            )}
            {myRank > 0 && !soloSudoku && (
              <View style={{ alignItems: 'center', gap: 2 }}>
                <Txt size="xxl" weight="800">{placeLabel(myRank, g)}</Txt>
                <Txt size="xs" muted>{g('rooms.result')}</Txt>
              </View>
            )}
            {sudoku?.mine && !soloSudoku && (
              <View style={{ alignItems: 'center', gap: 2 }}>
                <Txt size="xxl" weight="800" style={{ fontVariant: ['tabular-nums'] }}>{sudoku.mine.elapsedMs != null ? fmtElapsed(sudoku.mine.elapsedMs) : '–'}</Txt>
                <Txt size="xs" muted>{g('bg.time')}</Txt>
              </View>
            )}
          </Row>
        </View>
      </Animated.View>

      {chess && <MoveList moves={chess.moves} />}

      {/* standings */}
      {!soloSudoku && (
        <View style={{ borderRadius: 18, backgroundColor: t.colors.card, borderWidth: 0.5, borderColor: t.colors.border, padding: 12, gap: 4 }}>
          <Txt weight="800" style={{ marginBottom: 4 }}>{g('rooms.finalStandings')}</Txt>
          {standingGroups.map((grp) => (
            <View key={String(grp.team)} style={grp.team != null ? { borderRadius: 12, borderWidth: 1, borderColor: `${TEAM_ACCENT[grp.team]}55`, backgroundColor: `${TEAM_ACCENT[grp.team]}0D`, padding: 6, marginBottom: 6, gap: 2 } : undefined}>
              {grp.team != null && <Row gap={6} style={{ paddingHorizontal: 4, paddingBottom: 2 }}><TeamTag team={grp.team} mine={myTeam === grp.team} />{grp.team === winnerTeam && <Ionicons name="trophy" size={14} color="#F59E0B" />}</Row>}
              {grp.ids.map((uid) => {
                const i = ranking.indexOf(uid)
                const p = room.players.find((x) => x.userId === uid)
                const score = result.scores?.[uid] ?? p?.score ?? null
                const delta = casual ? null : result.ratingDeltas?.[uid] ?? p?.ratingDelta ?? null
                const r = ratingFor(ratings, room.game)
                const isMe = uid === myId
                const bot = isBotPlayer(p)
                const other = sudoku?.others.find((o) => o.seat === p?.seat)
                // Chess draw: both are 1st. Sudoku: show mistakes / done state per seat.
                const place = chess && draw ? g('bg.draw') : placeLabel(i + 1, g)
                const detail = sudoku
                  ? (isMe && sudoku.mine ? `${sudoku.mine.done ? g('bg.done') : sudoku.mine.eliminated ? g('bg.out') : ''} · ${sudoku.mine.mistakes} ✕` : other ? `${other.done ? g('bg.done') : other.eliminated ? g('bg.out') : `${other.filled} ${g('bg.filled')}`} · ${other.mistakes} ✕` : null)
                  : chess ? null : score != null ? `${g('rooms.score')} ${score}` : null
                return (
                  <Row key={uid} style={{ paddingVertical: 8, paddingHorizontal: 8, borderRadius: 12, backgroundColor: isMe ? 'rgba(124,58,237,0.08)' : 'transparent' }}>
                    <Txt weight="800" color={i === 0 ? '#F59E0B' : i === 1 ? '#94A3B8' : i === 2 ? '#B45309' : t.colors.textMuted} style={{ width: 40 }} numberOfLines={1}>{place}</Txt>
                    {room.game === 'LUDO' && p && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: SEAT_COLORS[p.seat] }} />}
                    {room.game === 'CHESS' && p && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: p.seat === 0 ? '#F7F1E3' : '#2A2A2E', borderWidth: 1, borderColor: t.colors.border }} />}
                    <PlayerAvatar id={uid} name={name(uid)} size={34} bot={bot} />
                    <View style={{ flex: 1 }}>
                      {p ? <SeatName player={p} room={room} /> : <Txt weight="700" numberOfLines={1}>{name(uid)}</Txt>}
                      <Row gap={6}>
                        {marks[uid] === 'eliminated' ? (
                          <View style={{ paddingHorizontal: 6, borderRadius: 6, backgroundColor: 'rgba(239,68,68,0.14)' }}><Txt size="xs" weight="800" color={t.colors.danger}>{rg('rg.result.eliminated')}</Txt></View>
                        ) : p?.left ? <Txt size="xs" muted>{g('rooms.left')}</Txt> : null}
                        {detail && <Txt size="xs" muted numberOfLines={1}>{detail}</Txt>}
                        {isMe && r && !casual && <TierBadge tier={r.tier} rating={r.rating} />}
                      </Row>
                    </View>
                    {delta != null && <Txt weight="800" color={delta > 0 ? BRAND.green : delta < 0 ? BRAND.pink : t.colors.textMuted}>{delta > 0 ? `+${delta}` : delta}</Txt>}
                  </Row>
                )
              })}
            </View>
          ))}
        </View>
      )}

      {/* Rematch of a bot room recreates the same bots + difficulty (contract); solo Sudoku starts a new puzzle. */}
      <GradientButton title={busy ? g('games.sending') : soloSudoku ? g('bg.newPuzzle') : casual ? g('rooms.playAgain') : g('games.rematch')} disabled={busy || (!soloSudoku && others.length === 0)} onPress={doRematch} />
      <Pressable onPress={() => setPicker(true)} accessibilityRole="button" style={{ height: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.surface, borderWidth: 0.5, borderColor: t.colors.border }}>
        <Txt weight="700">{g('rooms.challengeAnother')}</Txt>
      </Pressable>
      <Pressable onPress={() => router.replace('/(tabs)/games' as never)} accessibilityRole="button" style={{ height: 48, alignItems: 'center', justifyContent: 'center' }}>
        <Txt weight="700" muted>{g('games.backToGames')}</Txt>
      </Pressable>

      <CreateRoomSheet visible={picker} onClose={() => setPicker(false)} presetGame={room.game} onCreated={(r) => { setPicker(false); router.replace(roomRoute(r.id) as never) }} />
    </ScrollView>
  )
}

function Abandoned({ onBack }: { onBack: () => void }) {
  const t = useTheme()
  const g = useGamesT()
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: t.spacing.xl, gap: 12 }}>
      <Ionicons name="close-circle-outline" size={40} color={t.colors.textFaint} />
      <Txt weight="700">{g('rooms.roomAbandoned')}</Txt>
      <Pressable onPress={onBack} style={{ paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10, backgroundColor: t.colors.surfaceAlt }}><Txt weight="700">{g('games.backToGames')}</Txt></Pressable>
    </View>
  )
}
