import { apiGet, apiPost } from '../core/http/client'
import type { BotDifficulty, PlayerProfile, Rivalry, RoomGameType, RoomMode, RoomSummary, RoomView, RoomVisibility } from '../features/games/roomTypes'

export interface CreateRoomRequest {
  game: RoomGameType
  mode?: RoomMode
  /** Accepted but ignored by the server: every room is PRIVATE (friends only). */
  visibility?: RoomVisibility
  maxPlayers?: number
  invitees?: string[]
  /** Bots contract: seat this many computer players right away (0–3). */
  bots?: number
  /** Bots contract: strength of the computer players (required when bots > 0 or fillWithBots). SUDOKU: the puzzle difficulty, even with no bots. */
  difficulty?: BotDifficulty
  /** Bots contract: when the host starts, empty seats (and declined invites) are filled with computer players. */
  fillWithBots?: boolean
}

/**
 * POST /games/rooms/solo — a private, casual room with me (seat 0) + computer players; returned already PLAYING.
 * `bots` 1–3 (TEAM forces 3: me + bot vs bot + bot). Chess: exactly 1. Sudoku: 0 (pure solo) or racing bots.
 */
export interface SoloRoomRequest {
  game: RoomGameType
  mode?: RoomMode
  bots: number
  difficulty: BotDifficulty
}

let nonceCounter = 0
function nonce(): string {
  nonceCounter = (nonceCounter + 1) % 1_000_000
  return `${Date.now().toString(36)}-${nonceCounter.toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** /api/v1/games/rooms*, /rivalry, /profile — see games-platform-contract.md (+ bots / chess-sudoku deltas). */
export const roomsApi = {
  create: (req: CreateRoomRequest) => apiPost<RoomView>('/games/rooms', req),
  /** Bots contract: solo / vs-computer room, PLAYING on return (no lobby). */
  solo: (req: SoloRoomRequest) => apiPost<RoomView>('/games/rooms/solo', req),
  /** `state` 'active' = my lobby+playing rooms; 'finished' = history, newest first, 20 per page. */
  list: (state: 'active' | 'finished', page = 0) => apiGet<RoomSummary[]>('/games/rooms', { params: { state, page } }),
  get: (id: string) => apiGet<RoomView>(`/games/rooms/${id}`),
  join: (id: string) => apiPost<RoomView>(`/games/rooms/${id}/join`),
  decline: (id: string) => apiPost<RoomView>(`/games/rooms/${id}/decline`),
  leave: (id: string) => apiPost<RoomView>(`/games/rooms/${id}/leave`),
  ready: (id: string, ready: boolean) => apiPost<RoomView>(`/games/rooms/${id}/ready`, { ready }),
  start: (id: string) => apiPost<RoomView>(`/games/rooms/${id}/start`),
  /**
   * Engine action for my seat; the payload object is sent as a JSON string and carries a client
   * nonce so a retried request is idempotent (same nonce → server returns the current view).
   */
  action: (id: string, payload: Record<string, unknown>) =>
    apiPost<RoomView>(`/games/rooms/${id}/action`, { payload: JSON.stringify({ nonce: nonce(), ...payload }) }),
  /** Lobby "Invite more" (host): backend RoomController POST /rooms/{id}/invite {userIds}. */
  inviteMore: (id: string, userIds: string[]) => apiPost<RoomView>(`/games/rooms/${id}/invite`, { userIds }),
  rematch: (id: string) => apiPost<RoomView>(`/games/rooms/${id}/rematch`),
  rivalry: (userId: string) => apiGet<Rivalry>(`/games/rivalry/${userId}`),
  profile: (userId: string) => apiGet<PlayerProfile>(`/games/profile/${userId}`)
}
