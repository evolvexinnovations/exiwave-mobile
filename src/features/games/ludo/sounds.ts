import { AppState } from 'react-native'
import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { createAudioPlayer, type AudioPlayer } from 'expo-audio'

/**
 * Exi Ludo sound effects (tester row 113: "a large interactive dice … with a rolling sound"). Two short original
 * WAVs synthesized by scripts in the 23 Nov round (assets/games): the dice tumbling and a little Home chime. Played
 * with expo-audio exactly like the chat tones (one preloaded player each, foreground only). A speaker toggle on the
 * game screen mutes them; the choice is remembered on this device.
 */
const FILES = {
  dice: require('../../../../assets/games/dice-roll.wav'),
  home: require('../../../../assets/games/home.wav')
}
const players: Partial<Record<keyof typeof FILES, AudioPlayer>> = {}

interface LudoSoundState { on: boolean; toggle: () => void }
export const useLudoSound = create<LudoSoundState>()(
  persist((set) => ({ on: true, toggle: () => set((s) => ({ on: !s.on })) }),
    { name: 'exiwave.games.ludo.sound', storage: createJSONStorage(() => AsyncStorage), version: 1 })
)

function play(kind: keyof typeof FILES, volume: number) {
  if (!useLudoSound.getState().on) return
  if (AppState.currentState !== 'active') return
  try {
    const p = players[kind] ?? (players[kind] = createAudioPlayer(FILES[kind]))
    p.volume = volume
    void p.seekTo(0)
    p.play()
  } catch { /* audio unavailable: stay silent */ }
}

/** My own roll is louder than other players' rolls. */
export function playDiceSound(mine: boolean) { play('dice', mine ? 0.9 : 0.45) }
export function playHomeSound() { play('home', 0.7) }
