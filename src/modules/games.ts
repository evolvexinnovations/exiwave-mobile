import { apiGet, apiPost } from '../core/http/client'
import type { BestOf, ChallengeView, GameType, Leaderboard, RatingView } from '../features/games/types'
import type { AnyGameType } from '../features/games/roomTypes'

/** /api/v1/games — see backend com.exiwave.games.GameController. */
export const gamesApi = {
  createChallenge: (opponentId: string, game: GameType, bestOf: BestOf) => apiPost<ChallengeView>('/games/challenges', { opponentId, game, bestOf }),
  myChallenges: () => apiGet<ChallengeView[]>('/games/challenges'),
  getChallenge: (id: string) => apiGet<ChallengeView>(`/games/challenges/${id}`),
  accept: (id: string) => apiPost<ChallengeView>(`/games/challenges/${id}/accept`),
  decline: (id: string) => apiPost<ChallengeView>(`/games/challenges/${id}/decline`),
  /** `payload` is the engine move object; it is sent as a JSON string. */
  move: (id: string, payload: Record<string, unknown>) => apiPost<ChallengeView>(`/games/challenges/${id}/move`, { payload: JSON.stringify(payload) }),
  myRatings: () => apiGet<RatingView[]>('/games/ratings/me'),
  ratingsOf: (userId: string) => apiGet<RatingView[]>(`/games/ratings/${userId}`),
  leaderboard: (game: AnyGameType) => apiGet<Leaderboard>('/games/leaderboard', { params: { game } })
}
