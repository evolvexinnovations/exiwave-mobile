import { useState } from 'react'
import { Alert, Modal, Pressable, ScrollView, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { Txt, Row } from '../../ui/components'
import { useTheme, BRAND } from '../../ui/theme'
import { useRooms } from './roomStore'
import { useSoloPrefs } from './soloPrefs'
import { useGamesT, useGameTitle, GradientButton } from './ui'
import { GameArt } from './GameArt'
import { BotAvatar, DifficultyPicker, TeamTag, BOT_GRADIENT } from './roomUi'
import { ALL_GAMES, ROOM_LIMITS, SOLO_BOT_LIMITS, isRoomGame, roomRoute, type AnyGameType, type BotDifficulty, type RoomGameType, type RoomMode } from './roomTypes'
import { GAME_ROUTES, type GameType } from './types'
import type { GamesKey } from '../../core/i18n/extra/games'
import { useQMiscT } from '../../core/i18n/extra/qa1109Misc'
import { SHEET_MODAL_PROPS } from './sheetInsets'
import { GameSheetFrame } from './GameSheetFrame'

/** Local (on-device) practice screens for the 1v1 games: playable alone against Exi. */
export const LOCAL_SOLO_ROUTES: Record<GameType, string> = { TICTACTOE: GAME_ROUTES.TICTACTOE, RPS: GAME_ROUTES.RPS }

export type PlayWay = 'solo' | 'friends' | 'team'

/**
 * "How do you want to play?" — one sheet per game with the ways in: Play solo (vs computer), Play with friends,
 * and Team battle (Ludo). Solo expands into the computer-player setup and starts right away via POST /rooms/solo
 * (room games) or the local practice screen (Tic-tac-toe / RPS). Friends / team hand over to the caller's sheets.
 * There is no matchmaking with strangers anywhere in the app.
 */
export function PlayModeSheet({ visible, game, onClose, onFriends, onTeam, initialWay, onChangeGame }:
  { visible: boolean; game: AnyGameType | null; onClose: () => void; onFriends: (game: AnyGameType) => void; onTeam: (game: RoomGameType) => void; initialWay?: PlayWay; onChangeGame?: (game: AnyGameType) => void }) {
  const t = useTheme()
  const g = useGamesT()
  const title = useGameTitle()
  const router = useRouter()
  const [way, setWay] = useState<PlayWay | null>(initialWay ?? null)
  // Reset the expanded option each time the sheet opens for a (game, way) pair — state adjusted during render, no effect.
  const openKey = visible && game ? `${game}:${initialWay ?? ''}` : null
  const [seenKey, setSeenKey] = useState<string | null>(openKey)
  if (openKey !== seenKey) { setSeenKey(openKey); setWay(initialWay ?? null) }
  if (!game) return null
  const room = isRoomGame(game)
  const soloHint: GamesKey = game === 'CHESS' ? 'bg.soloChessHint' : game === 'SUDOKU' ? 'bg.soloSudokuHint' : room ? 'rooms.playSoloHint' : 'rooms.localSoloHint'
  const options: { key: PlayWay; label: GamesKey; hint: GamesKey; icon: keyof typeof Ionicons.glyphMap; color: string; show: boolean }[] = [
    { key: 'solo', label: 'rooms.playSolo', hint: soloHint, icon: 'hardware-chip', color: '#0EA5E9', show: true },
    { key: 'friends', label: 'rooms.playFriends', hint: room ? 'rooms.playFriendsHint' : 'games.playWithFriendHint', icon: 'people', color: BRAND.violet, show: true },
    { key: 'team', label: 'rooms.teamBattle', hint: 'rooms.teamBattleHint', icon: 'people-circle', color: '#F97316', show: game === 'LUDO' }
  ]
  const pick = (k: PlayWay) => {
    if (k === 'solo') {
      if (!room) { onClose(); router.push(LOCAL_SOLO_ROUTES[game as GameType] as never); return }
      setWay(way === 'solo' ? null : 'solo'); return
    }
    if (k === 'team') { setWay(way === 'team' ? null : 'team'); return }
    if (k === 'friends') { onClose(); onFriends(game) }
  }
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} {...SHEET_MODAL_PROPS}>
      <GameSheetFrame>
        <Row style={{ padding: t.spacing.lg, paddingBottom: 8 }}>
          <GameArt game={game} size={44} />
          <View style={{ flex: 1 }}>
            <Txt size="xl" weight="800">{title(game)}</Txt>
            <Txt size="sm" muted>{g('rooms.howToPlay')}</Txt>
          </View>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={g('rooms.cancel')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="close" size={26} color={t.colors.text} /></Pressable>
        </Row>
        <ScrollView contentContainerStyle={{ padding: t.spacing.lg, paddingTop: 4, gap: 10, paddingBottom: 40 }}>
          {onChangeGame && <GameSwitch game={game} onChange={onChangeGame} />}
          {options.filter((o) => o.show).map((o) => {
            const open = way === o.key
            const expandable = (o.key === 'solo' && room) || o.key === 'team'
            return (
              <View key={o.key} style={{ borderRadius: 16, backgroundColor: open ? `${o.color}10` : t.colors.surface, borderWidth: 1, borderColor: open ? o.color : t.colors.border, overflow: 'hidden' }}>
                <Pressable onPress={() => pick(o.key)} accessibilityRole="button" accessibilityState={{ expanded: expandable ? open : undefined }} style={({ pressed }) => [{ padding: 12, minHeight: 64 }, pressed && { opacity: 0.8 }]}>
                  <Row>
                    <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: `${o.color}22`, alignItems: 'center', justifyContent: 'center' }}>
                      <Ionicons name={o.icon} size={22} color={o.color} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Txt weight="800">{g(o.label)}{o.key === 'solo' ? <Txt weight="600" muted> · {g('rooms.playSoloSub')}</Txt> : null}</Txt>
                      <Txt size="xs" muted>{g(o.hint)}</Txt>
                    </View>
                    <Ionicons name={expandable ? (open ? 'chevron-up' : 'chevron-down') : 'chevron-forward'} size={18} color={t.colors.textFaint} />
                  </Row>
                </Pressable>
                {open && o.key === 'solo' && room && <SoloSetup key={game} game={game} onStarted={onClose} />}
                {open && o.key === 'team' && game === 'LUDO' && (
                  <View style={{ padding: 12, paddingTop: 0, gap: 10 }}>
                    <Pressable onPress={() => { onClose(); onTeam('LUDO') }} accessibilityRole="button" style={({ pressed }) => [{ borderRadius: 12, padding: 10, minHeight: 44, justifyContent: 'center', backgroundColor: t.colors.surface, borderWidth: 0.5, borderColor: t.colors.border }, pressed && { opacity: 0.8 }]}>
                      <Row>
                        <Ionicons name="people" size={18} color={BRAND.violet} />
                        <Txt weight="700" style={{ flex: 1 }}>{g('rooms.playFriends')}</Txt>
                        <Ionicons name="chevron-forward" size={16} color={t.colors.textFaint} />
                      </Row>
                    </Pressable>
                    <View style={{ borderRadius: 12, padding: 10, backgroundColor: t.colors.surface, borderWidth: 0.5, borderColor: t.colors.border, gap: 8 }}>
                      <Row><BotAvatar size={22} /><Txt weight="700" style={{ flex: 1 }}>{g('rooms.playSolo')} · {g('rooms.playSoloSub')}</Txt></Row>
                      <SoloSetup game="LUDO" team onStarted={onClose} />
                    </View>
                  </View>
                )}
              </View>
            )
          })}
          <Row gap={8} style={{ paddingHorizontal: 4, paddingTop: 6, alignItems: 'flex-start' }}>
            <Ionicons name="lock-closed-outline" size={14} color={t.colors.textFaint} style={{ marginTop: 2 }} />
            <Txt size="xs" faint style={{ flex: 1 }}>{g('bg.friendsOnlyHint')}</Txt>
          </Row>
        </ScrollView>
      </GameSheetFrame>
    </Modal>
  )
}

/**
 * Solo setup → POST /rooms/solo → the board (the room comes back PLAYING).
 * Ludo: 1–3 computer players, strength, mode (`team` = 2v2 vs computer: you + bot vs bot + bot).
 * Chess: strength only (you play white vs one computer player).
 * Sudoku: 0 racers = just the puzzle, 1–3 = race computer players; `difficulty` is the puzzle.
 */
export function SoloSetup({ game, team, onStarted }: { game: RoomGameType; team?: boolean; onStarted?: () => void }) {
  const t = useTheme()
  const g = useGamesT()
  const router = useRouter()
  const prefs = useSoloPrefs()
  const createSolo = useRooms((s) => s.createSolo)
  const limits = SOLO_BOT_LIMITS[game]
  const maxBots = Math.min(limits.max, ROOM_LIMITS[game].max - 1)
  const [bots, setBots] = useState(Math.max(limits.min, Math.min(maxBots, prefs.bots[game] ?? (game === 'SUDOKU' ? 0 : maxBots))))
  const [difficulty, setDifficulty] = useState<BotDifficulty>(prefs.difficulty)
  const [mode, setMode] = useState<Exclude<RoomMode, 'TEAM'>>(prefs.ludoMode)
  const [busy, setBusy] = useState(false)
  const effectiveBots = team ? 3 : game === 'CHESS' ? 1 : bots
  const start = async () => {
    setBusy(true)
    try {
      const room = await createSolo({ game, mode: game === 'LUDO' ? (team ? 'TEAM' : mode) : undefined, bots: effectiveBots, difficulty })
      prefs.remember({ game, difficulty, bots: effectiveBots, ludoMode: game === 'LUDO' && !team ? mode : undefined })
      onStarted?.()
      router.push(roomRoute(room.id) as never)
    } catch (e: unknown) { Alert.alert(g('games.error'), e instanceof Error ? e.message : undefined) }
    finally { setBusy(false) }
  }
  const counts = Array.from({ length: maxBots - limits.min + 1 }, (_, i) => limits.min + i)
  return (
    <View style={{ padding: 12, paddingTop: 0, gap: 12 }}>
      {team ? (
        <View style={{ gap: 6 }}>
          <Row gap={8}><TeamTag team={0} mine /><Txt size="xs" muted>{g('games.you')} + 1 {g('rooms.computer')}</Txt></Row>
          <Row gap={8}><TeamTag team={1} /><Txt size="xs" muted>2 × {g('rooms.computer')}</Txt></Row>
        </View>
      ) : game === 'CHESS' ? (
        <Row gap={8} style={{ alignItems: 'center' }}>
          <Ionicons name="ellipse" size={14} color="#F5EBD7" style={{ textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 2 }} />
          <Txt size="sm" muted>{g('bg.youPlayWhite')}</Txt>
        </Row>
      ) : (
        <>
          <Txt weight="700" size="sm" muted>{game === 'SUDOKU' ? g('bg.racers') : g('rooms.computerPlayers')}</Txt>
          <Row gap={8}>
            {counts.map((n) => {
              const sel = bots === n
              return (
                <Pressable key={n} onPress={() => setBots(n)} accessibilityRole="radio" accessibilityState={{ selected: sel }} style={{ flex: 1, minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 4, paddingHorizontal: 4, backgroundColor: sel ? '#0EA5E9' : t.colors.surface, borderWidth: 0.5, borderColor: t.colors.border }}>
                  {n === 0 ? <Txt size="xs" weight="800" numberOfLines={2} style={{ textAlign: 'center' }} color={sel ? '#fff' : t.colors.text}>{g('bg.justThePuzzle')}</Txt> : (
                    <>
                      <Ionicons name="hardware-chip" size={14} color={sel ? '#fff' : t.colors.textMuted} />
                      <Txt weight="800" color={sel ? '#fff' : t.colors.text}>{n}</Txt>
                    </>
                  )}
                </Pressable>
              )
            })}
          </Row>
        </>
      )}
      <Txt weight="700" size="sm" muted>{game === 'SUDOKU' ? g('bg.puzzleDifficulty') : g('bg.computerStrength')}</Txt>
      <DifficultyPicker value={difficulty} onChange={setDifficulty} sudoku={game === 'SUDOKU'} compact={game === 'SUDOKU'} />
      {game === 'LUDO' && !team && (
        <>
          <Txt weight="700" size="sm" muted>{g('rooms.mode')}</Txt>
          <Row gap={8}>
            {(['CLASSIC', 'QUICK'] as const).map((m) => {
              const sel = mode === m
              return (
                <Pressable key={m} onPress={() => setMode(m)} accessibilityRole="radio" accessibilityState={{ selected: sel }} style={{ flex: 1, borderRadius: 12, padding: 10, minHeight: 44, backgroundColor: sel ? 'rgba(124,58,237,0.10)' : t.colors.surface, borderWidth: 1, borderColor: sel ? BRAND.violet : t.colors.border }}>
                  <Txt weight="800" color={sel ? BRAND.violet : undefined}>{m === 'CLASSIC' ? g('rooms.modeClassic') : g('rooms.modeQuick')}</Txt>
                  <Txt size="xs" muted numberOfLines={2}>{m === 'CLASSIC' ? g('rooms.modeClassicHint') : g('rooms.modeQuickHint')}</Txt>
                </Pressable>
              )
            })}
          </Row>
        </>
      )}
      <Row gap={6} style={{ alignItems: 'center' }}>
        <Ionicons name="school-outline" size={13} color={t.colors.textFaint} />
        <Txt size="xs" faint style={{ flex: 1 }}>{g('rooms.practiceNote')}</Txt>
      </Row>
      <GradientButton title={busy ? g('rooms.starting') : g('rooms.startGame')} disabled={busy} onPress={start} colors={BOT_GRADIENT} />
    </View>
  )
}

/**
 * Games home "Play solo now": always opens the solo SETUP (pick the game, computer players, strength, mode) so you
 * configure a new game — it never re-opens or auto-starts the previous one (tester bug 48, 9 Nov). The last game you
 * played is only pre-selected as a convenience. Unfinished games stay under "Continue playing".
 */
export function PlaySoloNowButton({ onNeedSetup }: { onNeedSetup: (game: AnyGameType) => void }) {
  const g = useGamesT()
  const qm = useQMiscT()
  const last = useSoloPrefs((s) => s.lastGame)
  const open = () => onNeedSetup(last ?? 'LUDO')
  return (
    <Pressable onPress={open} accessibilityRole="button" accessibilityHint={qm('qmisc.games.soloSetupHint')} style={({ pressed }) => [{ borderRadius: 16, overflow: 'hidden', flex: 1 }, pressed && { opacity: 0.85 }]}>
      <LinearGradient colors={BOT_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ padding: 12, minHeight: 92, gap: 8, justifyContent: 'space-between' }}>
        <Row gap={8}>
          <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="hardware-chip" size={17} color="#fff" /></View>
        </Row>
        <View>
          <Txt weight="800" color="#fff" numberOfLines={2}>{g('rooms.playSoloNow')}</Txt>
          <Txt size="xs" color="rgba(255,255,255,0.85)" numberOfLines={2}>{qm('qmisc.games.soloSetupSub')}</Txt>
        </View>
      </LinearGradient>
    </Pressable>
  )
}

/** Game chips at the top of the solo sheet opened from "Play solo now": switch the game you're setting up. */
function GameSwitch({ game, onChange }: { game: AnyGameType; onChange: (game: AnyGameType) => void }) {
  const t = useTheme()
  const title = useGameTitle()
  const qm = useQMiscT()
  return (
    <View style={{ gap: 8 }}>
      <Txt size="sm" weight="700" muted>{qm('qmisc.games.chooseGame')}</Txt>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {ALL_GAMES.map((gm) => {
          const sel = gm === game
          return (
            <Pressable key={gm} onPress={() => onChange(gm)} accessibilityRole="radio" accessibilityState={{ selected: sel }}
              style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 12, minHeight: 44, borderRadius: 14, borderWidth: 1, borderColor: sel ? BRAND.violet : t.colors.border, backgroundColor: sel ? 'rgba(124,58,237,0.10)' : t.colors.surface }, pressed && { opacity: 0.8 }]}>
              <GameArt game={gm} size={26} />
              <Txt weight="700" color={sel ? BRAND.violet : undefined}>{title(gm)}</Txt>
            </Pressable>
          )
        })}
      </ScrollView>
    </View>
  )
}
