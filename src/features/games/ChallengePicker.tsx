import { useState } from 'react'
import { View, ScrollView, Pressable, Modal, Alert } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../ui/components'
import { useTheme, BRAND } from '../../ui/theme'
import { useRouter } from 'expo-router'
import { useGames } from './store'
import { useRooms } from './roomStore'
import { useGamesT, GradientButton } from './ui'
import { FriendPicker, GamePick, Label } from './roomUi'
import type { BestOf, ChallengeView } from './types'
import { ALL_GAMES, isRoomGame, roomRoute, type AnyGameType, type RoomMode, type RoomView } from './roomTypes'
import { SHEET_MODAL_PROPS } from './sheetInsets'
import { GameSheetFrame } from './GameSheetFrame'

const LUDO_MODES: RoomMode[] = ['CLASSIC', 'QUICK']

/**
 * "Play with a friend" sheet (one opponent): ExiWave contact → game → options → send. Pass `presetOpponent`
 * to skip the contact step (chat menu → Challenge). Tic-tac-toe / RPS send a 1v1 challenge; Ludo, Chess and
 * Sudoku create a private ROOM with that contact invited (POST /rooms); `onRoom` receives it (default: open it).
 */
export function ChallengePicker({ visible, onClose, onSent, onRoom, presetOpponent, presetGame }:
  { visible: boolean; onClose: () => void; onSent: (c: ChallengeView) => void; onRoom?: (room: RoomView) => void; presetOpponent?: string; presetGame?: AnyGameType }) {
  const t = useTheme()
  const g = useGamesT()
  const router = useRouter()
  const create = useGames((s) => s.create)
  const createRoom = useRooms((s) => s.createRoom)
  const [opponent, setOpponent] = useState<string | null>(presetOpponent ?? null)
  const [game, setGame] = useState<AnyGameType>(presetGame ?? 'TICTACTOE')
  const [bestOf, setBestOf] = useState<BestOf>(3)
  const [mode, setMode] = useState<RoomMode>('CLASSIC')
  const [busy, setBusy] = useState(false)
  // Opening the picker (or new presets while open) resets the choices — adjusted while rendering.
  const resetKey = `${visible}|${presetOpponent ?? ''}|${presetGame ?? ''}`
  const [seenKey, setSeenKey] = useState<string | null>(null)
  if (seenKey !== resetKey) {
    setSeenKey(resetKey)
    if (visible) { setOpponent(presetOpponent ?? null); if (presetGame) setGame(presetGame) }
  }

  const send = async () => {
    if (!opponent) return
    setBusy(true)
    try {
      if (isRoomGame(game)) {
        const room = await createRoom({ game, mode: game === 'LUDO' ? mode : undefined, maxPlayers: 2, invitees: [opponent], ...(game === 'SUDOKU' ? { difficulty: 'NORMAL' as const } : {}) })
        if (onRoom) onRoom(room)
        else { onClose(); router.push(roomRoute(room.id) as never) }
      } else {
        onSent(await create(opponent, game, bestOf))
      }
    }
    catch (e: unknown) { Alert.alert(g('games.error'), e instanceof Error ? e.message : undefined) }
    finally { setBusy(false) }
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} {...SHEET_MODAL_PROPS}>
      <GameSheetFrame>
        <Row style={{ padding: t.spacing.lg, paddingBottom: 8 }}>
          <View style={{ flex: 1 }}>
            <Txt size="xl" weight="800">{g('games.playWithFriend')}</Txt>
            <Txt size="sm" muted>{g('bg.friendsOnly')}</Txt>
          </View>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={g('rooms.cancel')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="close" size={26} color={t.colors.text} /></Pressable>
        </Row>
        <ScrollView contentContainerStyle={{ padding: t.spacing.lg, paddingTop: 0, gap: 16 }} keyboardShouldPersistTaps="handled">
          {!presetOpponent && (
            <>
              <Label text={g('games.pickFriend')} />
              <FriendPicker picked={opponent ? [opponent] : []} onToggle={(id) => setOpponent((o) => (o === id ? null : id))} max={1} single />
            </>
          )}

          {!presetGame && (
            <>
              <Label text={g('games.pickGame')} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {ALL_GAMES.map((gm) => (
                  <View key={gm} style={{ width: '30%', flexGrow: 1 }}>
                    <GamePick game={gm} selected={game === gm} onPress={() => setGame(gm)} compact />
                  </View>
                ))}
              </View>
            </>
          )}

          {game === 'LUDO' && (
            <>
              <Label text={g('rooms.mode')} />
              <Row gap={10}>
                {LUDO_MODES.map((m) => (
                  <Pressable key={m} onPress={() => setMode(m)} accessibilityRole="radio" accessibilityState={{ selected: mode === m }} style={{ flex: 1, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: mode === m ? BRAND.violet : t.colors.surface, borderWidth: 0.5, borderColor: t.colors.border }}>
                    <Txt weight="800" color={mode === m ? '#fff' : t.colors.text}>{m === 'CLASSIC' ? g('rooms.modeClassic') : g('rooms.modeQuick')}</Txt>
                  </Pressable>
                ))}
              </Row>
            </>
          )}
          {game === 'CHESS' && <Txt size="sm" muted>{g('bg.chessTag')} · {g('bg.youPlayWhite')}</Txt>}
          {game === 'SUDOKU' && <Txt size="sm" muted>{g('bg.sudokuTag')}</Txt>}

          {!isRoomGame(game) && (
            <>
              <Label text={g('games.bestOf')} />
              <Row gap={10}>
                {([1, 3, 5] as BestOf[]).map((n) => (
                  <Pressable key={n} onPress={() => setBestOf(n)} accessibilityRole="radio" accessibilityState={{ selected: bestOf === n }} style={{ flex: 1, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: bestOf === n ? BRAND.violet : t.colors.surface, borderWidth: 0.5, borderColor: t.colors.border }}>
                    <Txt weight="800" color={bestOf === n ? '#fff' : t.colors.text}>{n}</Txt>
                  </Pressable>
                ))}
              </Row>
            </>
          )}

          <View style={{ height: 8 }} />
          <GradientButton title={busy ? g('games.sending') : isRoomGame(game) ? g('rooms.create') : g('games.sendChallenge')} disabled={!opponent || busy} onPress={send} />
        </ScrollView>
      </GameSheetFrame>
    </Modal>
  )
}
