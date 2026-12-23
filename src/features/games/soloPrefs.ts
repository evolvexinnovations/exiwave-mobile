import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { AnyGameType, BotDifficulty, RoomMode } from './roomTypes'

/**
 * On-device memory of the last solo (vs computer) setup, so the Games home "Play solo now" button can
 * start the same game again with one tap. Nothing here is a game state — just the chooser's defaults.
 */
interface SoloPrefsState {
  lastGame: AnyGameType | null
  difficulty: BotDifficulty
  /** Computer players per room game (Ludo 1–3, Chess 1, Sudoku 0–3). */
  bots: Record<string, number>
  ludoMode: Exclude<RoomMode, 'TEAM'>
  remember: (p: { game: AnyGameType; difficulty?: BotDifficulty; bots?: number; ludoMode?: Exclude<RoomMode, 'TEAM'> }) => void
}

export const useSoloPrefs = create<SoloPrefsState>()(
  persist(
    (set) => ({
      lastGame: null,
      difficulty: 'NORMAL',
      bots: { LUDO: 3, CHESS: 1, SUDOKU: 0 },
      ludoMode: 'CLASSIC',
      remember: ({ game, difficulty, bots, ludoMode }) => set((s) => ({
        lastGame: game,
        difficulty: difficulty ?? s.difficulty,
        bots: bots != null ? { ...s.bots, [game]: bots } : s.bots,
        ludoMode: ludoMode ?? s.ludoMode
      }))
    }),
    { name: 'exiwave.games.solo', storage: createJSONStorage(() => AsyncStorage), version: 2 }
  )
)
