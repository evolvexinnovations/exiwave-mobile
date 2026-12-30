import { create } from 'zustand'
import { roomsApi, type CreateRoomRequest, type SoloRoomRequest } from '../../modules/rooms'
import { realtime, type RealtimeFrame } from '../../core/realtime/ws'
import { useGames } from './store'
import { useAuthStore } from '../../core/auth/authStore'
import { summaryOf, type RoomGameType, type RoomSummary, type RoomView } from './roomTypes'
import { apiPost } from '../../core/http/client'
import { stillMine } from './ludo/r1123Ludo'

/**
 * Multiplayer rooms (Ludo / Chess / Sudoku). Rooms are keyed by id; `active` lists my LOBBY+PLAYING rooms,
 * `finished` the recent history. Kept live by `game.room` frames (subscribeRoomsRealtime) and every
 * mutation applies the server's returned view right away. While a room screen is open and the socket
 * is down, the screen polls GET /rooms/{id} every 5s (see useRoomPolling).
 */
export type RoomEvent = 'invited' | 'joined' | 'left' | 'ready' | 'started' | 'state' | 'finished' | 'rematch' | 'abandoned'

export interface RoomToast { roomId: string; game: RoomGameType; hostId: string; at: number }

interface RoomsState {
  rooms: Record<string, RoomView>
  /** Ids of my active rooms (lobby + playing), newest first. */
  active: string[]
  /** Finished room summaries, newest first. */
  finished: RoomSummary[]
  loaded: boolean
  loading: boolean
  /** Invite room ids the user hasn't looked at yet (badge). */
  unseenInvites: string[]
  /** Most recent incoming invite, for a transient in-app toast (cleared by the UI). */
  toast: RoomToast | null
  /** Room id currently shown on screen (for polling / seen tracking). */
  openRoomId: string | null

  upsert: (v: RoomView) => void
  setOpenRoom: (id: string | null) => void
  markSeen: (id: string) => void
  clearToast: () => void
  loadActive: () => Promise<void>
  loadFinished: (page?: number) => Promise<RoomSummary[]>
  loadRoom: (id: string) => Promise<RoomView>
  createRoom: (req: CreateRoomRequest) => Promise<RoomView>
  /** POST /rooms/solo: me + computer players, already PLAYING. */
  createSolo: (req: SoloRoomRequest) => Promise<RoomView>
  join: (id: string) => Promise<RoomView>
  decline: (id: string) => Promise<RoomView>
  leave: (id: string) => Promise<RoomView>
  setReady: (id: string, ready: boolean) => Promise<RoomView>
  start: (id: string) => Promise<RoomView>
  action: (id: string, payload: Record<string, unknown>) => Promise<RoomView>
  rematch: (id: string) => Promise<RoomView>
  /** Ludo lobby: take a free colour (seat 0 red, 1 green, 2 yellow, 3 blue); the server refuses a taken one (409). */
  setColor: (id: string, seat: number) => Promise<RoomView>
  reset: () => void
}

function isActive(v: { state: string }): boolean { return v.state === 'LOBBY' || v.state === 'PLAYING' }
/** Active AND still mine: a match I left never comes back into "Continue playing" (tester row 116), invites stay. */
function keepActive(v: RoomView): boolean {
  if (!isActive(v)) return false
  const myId = useAuthStore.getState().userId
  return stillMine(v, myId) || isPendingInviteFor(v, myId)
}

export const useRooms = create<RoomsState>()((set, get) => ({
  rooms: {},
  active: [],
  finished: [],
  loaded: false,
  loading: false,
  unseenInvites: [],
  toast: null,
  openRoomId: null,

  upsert: (v) => set((s) => {
    const rooms = { ...s.rooms, [v.id]: v }
    let active = s.active
    if (keepActive(v)) { if (!active.includes(v.id)) active = [v.id, ...active] }
    else if (active.includes(v.id)) active = active.filter((x) => x !== v.id)
    let finished = s.finished
    if (v.state === 'FINISHED' && stillMine(v, useAuthStore.getState().userId) && !finished.some((f) => f.id === v.id)) finished = [summaryOf(v, useAuthStore.getState().userId), ...finished].slice(0, 20)
    return { rooms, active, finished }
  }),
  setOpenRoom: (id) => { set({ openRoomId: id }); if (id) get().markSeen(id) },
  markSeen: (id) => set((s) => (s.unseenInvites.includes(id) ? { unseenInvites: s.unseenInvites.filter((x) => x !== id) } : s)),
  clearToast: () => set({ toast: null }),

  loadActive: async () => {
    if (get().loading) return
    set({ loading: true })
    try {
      // The list is summaries (ids + counts); the home needs myTurn/players/invites, so pull each full view
      // (at most a handful of open rooms per user). A failed fetch keeps whatever we had cached.
      const list = await roomsApi.list('active')
      const views = await Promise.all(list.map((r) => roomsApi.get(r.id).catch(() => get().rooms[r.id] ?? null)))
      set((s) => {
        const rooms = { ...s.rooms }
        const active: string[] = []
        views.forEach((v, i) => {
          if (v) rooms[v.id] = v
          const r = v ?? rooms[list[i].id]
          if (r && keepActive(r)) active.push(list[i].id)
        })
        // The server list is "my" rooms; keep lobby rooms I'm only invited to (they arrive by frame) visible.
        const myId = useAuthStore.getState().userId
        for (const id of s.active) {
          const r = rooms[id]
          if (r && !active.includes(id) && isPendingInviteFor(r, myId)) active.push(id)
        }
        return { rooms, active, loaded: true }
      })
    } finally {
      set({ loading: false })
    }
  },
  loadFinished: async (page = 0) => {
    const list = await roomsApi.list('finished', page)
    set((s) => (page === 0 ? { finished: list } : { finished: [...s.finished, ...list.filter((r) => !s.finished.some((f) => f.id === r.id))] }))
    return list
  },
  loadRoom: async (id) => {
    const v = await roomsApi.get(id)
    get().upsert(v)
    return v
  },
  createRoom: async (req) => {
    const v = await roomsApi.create(req)
    get().upsert(v)
    return v
  },
  createSolo: async (req) => {
    const v = await roomsApi.solo(req)
    get().upsert(v)
    return v
  },
  join: async (id) => {
    const v = await roomsApi.join(id)
    get().upsert(v)
    get().markSeen(id)
    return v
  },
  decline: async (id) => {
    const v = await roomsApi.decline(id)
    get().markSeen(id)
    set((s) => ({ rooms: { ...s.rooms, [id]: v }, active: s.active.filter((x) => x !== id) }))
    return v
  },
  leave: async (id) => {
    const v = await roomsApi.leave(id)
    set((s) => ({ rooms: { ...s.rooms, [id]: v }, active: s.active.filter((x) => x !== id) }))
    return v
  },
  setReady: async (id, ready) => {
    const v = await roomsApi.ready(id, ready)
    get().upsert(v)
    return v
  },
  start: async (id) => {
    const v = await roomsApi.start(id)
    get().upsert(v)
    return v
  },
  action: async (id, payload) => {
    const v = await roomsApi.action(id, payload)
    get().upsert(v)
    if (v.state === 'FINISHED') void useGames.getState().loadRatings().catch(() => undefined)
    return v
  },
  rematch: async (id) => {
    const v = await roomsApi.rematch(id)
    get().upsert(v)
    return v
  },
  setColor: async (id, seat) => {
    const v = await apiPost<RoomView>(`/games/rooms/${id}/color`, { seat })
    get().upsert(v)
    return v
  },
  reset: () => set({ rooms: {}, active: [], finished: [], loaded: false, unseenInvites: [], toast: null, openRoomId: null })
}))

// ---------------------------------------------------------------- realtime

interface RoomFrameData { roomId: string; event: RoomEvent; view: RoomView }

let unsubscribe: (() => void) | null = null
let subscribers = 0

/**
 * Applies `game.room` frames to the store (ref-counted; call the returned function on unmount).
 * `data.view` is the RoomView for this user. On reconnect we refetch the active list and, if a room
 * screen is open, that room.
 */
export function subscribeRoomsRealtime(): () => void {
  subscribers++
  if (!unsubscribe) {
    unsubscribe = realtime.on((frame: RealtimeFrame) => {
      const st = useRooms.getState()
      if (frame.type === 'realtime.connected') {
        if (st.loaded) void st.loadActive().catch(() => undefined)
        if (st.openRoomId) void st.loadRoom(st.openRoomId).catch(() => undefined)
        return
      }
      if (frame.type !== 'game.room') return
      const d = frame.data as unknown as Partial<RoomFrameData>
      const view = d?.view
      const roomId = d?.roomId ?? view?.id
      if (!roomId) return
      if (view && typeof view.id === 'string') st.upsert(view)
      else void st.loadRoom(roomId).catch(() => undefined)
      switch (d.event) {
        case 'invited':
          if (st.openRoomId !== roomId) {
            useRooms.setState((s) => ({
              unseenInvites: s.unseenInvites.includes(roomId) ? s.unseenInvites : [roomId, ...s.unseenInvites],
              toast: view ? { roomId, game: view.game, hostId: view.hostId, at: Date.now() } : s.toast
            }))
          }
          break
        case 'finished':
          void useGames.getState().loadRatings().catch(() => undefined)
          break
        case 'abandoned':
          useRooms.setState((s) => ({ active: s.active.filter((x) => x !== roomId), unseenInvites: s.unseenInvites.filter((x) => x !== roomId) }))
          break
        default:
          break
      }
    })
  }
  return () => {
    subscribers = Math.max(0, subscribers - 1)
    if (subscribers === 0 && unsubscribe) { unsubscribe(); unsubscribe = null }
  }
}

// ---------------------------------------------------------------- selectors

export function myPlayer(v: RoomView | undefined, myId: string | null) {
  return v?.players.find((p) => p.userId === myId)
}
export function isHost(v: RoomView | undefined, myId: string | null): boolean {
  return !!v && v.hostId === myId
}
/** Rooms where I'm a pending invitee (not yet seated). */
export function isPendingInviteFor(v: RoomView, myId: string | null): boolean {
  return v.state === 'LOBBY' && !v.players.some((p) => p.userId === myId) && v.invites.some((i) => i.userId === myId && i.state === 'PENDING')
}
export function seatColorIndex(v: RoomView, userId: string): number {
  return v.players.find((p) => p.userId === userId)?.seat ?? 0
}
