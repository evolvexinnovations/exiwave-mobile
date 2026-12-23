import { apiGet, apiPost } from '../core/http/client'

/** 15 Dec (tester TC8): the in-app royalty-free song library for statuses. */
export type MusicTrack = { id: string; title: string; artist: string; category: string; durationMs: number; audioUrl: string; coverUrl: string | null; licence: string; attribution: string | null }
export type MusicCategory = { name: string; count: number }
export type MusicLibrary = { categories: MusicCategory[]; tracks: MusicTrack[] }

export const musicApi = {
  library: (params: { category?: string | null; q?: string }) =>
    apiGet<MusicLibrary>('/music', { params: { ...(params.category ? { category: params.category } : {}), ...(params.q?.trim() ? { q: params.q.trim() } : {}) } }),
  used: (id: string) => apiPost<void>(`/music/${id}/used`)
}
