import { useState } from 'react'
import { Alert, Pressable, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../../ui/components'
import { useTheme } from '../../../ui/theme'
import { useAuthStore } from '../../../core/auth/authStore'
import { useRooms } from '../roomStore'
import { usePlayerName, PlayerAvatar } from '../roomUi'
import { isBotId, type RoomView } from '../roomTypes'
import { SEAT_COLORS } from './geometry'
import { colorChoices } from './r1123Ludo'
import { useR1123GamesT, type R1123GamesKey } from '../../../core/i18n/extra/r1123Games'
import { Token3D } from './Token3D'

/**
 * Tester row 112: Ludo lobby colour pick — Red, Green, Blue, Yellow. Each colour is one seat (= its corner of the
 * board); a colour someone else holds shows their photo and can't be picked (the server enforces it too: 409).
 */
export function LudoColorPicker({ room }: { room: RoomView }) {
  const t = useTheme()
  const rg = useR1123GamesT()
  const name = usePlayerName()
  const myId = useAuthStore((s) => s.userId)
  const setColor = useRooms((s) => s.setColor)
  const loadRoom = useRooms((s) => s.loadRoom)
  const [busy, setBusy] = useState<number | null>(null)
  const me = room.players.find((p) => p.userId === myId && !p.left)
  if (!me || room.state !== 'LOBBY' || room.game !== 'LUDO') return null
  // TEAM: partners sit opposite each other, so a colour change is also a team change — allowed, same rule.
  const choices = colorChoices(room.players, myId)
  const pick = async (seat: number) => {
    setBusy(seat)
    try { await setColor(room.id, seat) }
    catch (e: unknown) {
      const status = (e as { response?: { status?: number } })?.response?.status
      if (status === 409 || status === 400) { Alert.alert(rg('rg.lobby.taken')); void loadRoom(room.id).catch(() => undefined) }
      else Alert.alert(rg('rg.lobby.taken'), e instanceof Error ? e.message : undefined)
    } finally { setBusy(null) }
  }
  return (
    <View style={{ borderRadius: 18, backgroundColor: t.colors.card, borderWidth: 0.5, borderColor: t.colors.border, padding: 12, gap: 10 }}>
      <View>
        <Txt weight="800">{rg('rg.lobby.pickColor')}</Txt>
        <Txt size="xs" muted>{rg('rg.lobby.pickColorHint')}</Txt>
      </View>
      <Row gap={8} style={{ alignItems: 'stretch' }}>
        {choices.map((c) => {
          const color = SEAT_COLORS[c.seat]
          const other = !c.free && !c.mine
          const label = rg(`rg.color.${c.key}` as R1123GamesKey)
          const sub = c.mine ? rg('rg.lobby.yourColor') : other ? rg('rg.lobby.takenBy').replace('{name}', name(c.takenBy)) : rg('rg.lobby.free')
          return (
            <Pressable key={c.seat} disabled={other || c.mine || busy != null} onPress={() => void pick(c.seat)}
              accessibilityRole="radio" accessibilityState={{ selected: c.mine, disabled: other }} accessibilityLabel={`${label}, ${sub}`}
              style={({ pressed }) => [{ flex: 1, minHeight: 92, borderRadius: 14, paddingVertical: 8, paddingHorizontal: 4, alignItems: 'center', gap: 4,
                backgroundColor: c.mine ? `${color}22` : t.colors.surface, borderWidth: c.mine ? 2 : 1, borderColor: c.mine ? color : t.colors.border, opacity: other ? 0.55 : 1 }, pressed && { opacity: 0.7 }]}>
              <View style={{ width: 40, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                {other && c.takenBy ? (
                  <View style={{ borderRadius: 20, borderWidth: 2.5, borderColor: color }}>
                    <PlayerAvatar id={c.takenBy} name={name(c.takenBy)} size={34} bot={isBotId(c.takenBy)} />
                  </View>
                ) : <Token3D size={34} color={color} glow={c.mine} />}
                {c.mine && <View style={{ position: 'absolute', right: -4, top: -2, width: 18, height: 18, borderRadius: 9, backgroundColor: color, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: t.colors.card }}><Ionicons name="checkmark" size={11} color="#fff" /></View>}
                {other && <View style={{ position: 'absolute', right: -4, top: -2, width: 18, height: 18, borderRadius: 9, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="lock-closed" size={10} color={t.colors.textMuted} /></View>}
              </View>
              <Txt size="sm" weight="800" color={c.mine ? color : undefined} numberOfLines={1}>{label}</Txt>
              <Txt size="xs" muted numberOfLines={2} style={{ textAlign: 'center', fontSize: 10.5, lineHeight: 13 }}>{busy === c.seat ? '…' : sub}</Txt>
            </Pressable>
          )
        })}
      </Row>
    </View>
  )
}
