import { apiGet, apiPost, apiDelete, apiPut } from '../core/http/client'
import type { OwnStatus, StatusItem } from './types'

/**
 * Extra fields the like-enabled server adds to my own statuses (absent on the old server):
 * `views` = who viewed and whether they liked, `likeCount` = number of likes.
 */
export type OwnStatusLikes = OwnStatus & { views?: { userId: string; viewedAt?: string | null; liked?: boolean | null }[]; likeCount?: number; likes?: string[] }
/** A feed item on the like-enabled server also says whether I liked it. */
export type StatusItemLikes = StatusItem & { liked?: boolean }

export const statusApi = {
  create: (body: { contentType: string; ciphertext: string; audience: 'CONTACTS' | 'SELECTED' | 'CONTACTS_EXCEPT'; audienceUserIds?: string[]; ttlSeconds?: number; mediaTransferId?: string; allowShare?: boolean; publishAt?: string }) =>
    apiPost<OwnStatus>('/status', body),
  mine: () => apiGet<OwnStatusLikes[]>('/status/mine'),
  feed: (limit = 100) => apiGet<StatusItemLikes[]>('/status/feed', { params: { limit } }),
  view: (id: string) => apiGet<StatusItem>(`/status/${id}`),
  remove: (id: string) => apiDelete<void>(`/status/${id}`),
  /** Like someone's status (the author is notified). Idempotent. Not on the old server (404/405). */
  like: (id: string) => apiPost<{ liked: boolean; likeCount?: number } | void>(`/status/${id}/like`),
  unlike: (id: string) => apiDelete<{ liked: boolean } | void>(`/status/${id}/like`),
  /**
   * TC-253: reshare a status to My Status. The server checks the author allows it, that I can see it, keeps one
   * reshare per person (a repeated tap returns the same one) and shows it only to people allowed to see the original.
   */
  reshare: (id: string, body: { audience: 'CONTACTS' | 'SELECTED' | 'CONTACTS_EXCEPT'; audienceUserIds?: string[] }) => apiPost<OwnStatusLikes>(`/status/${id}/reshare`, body),
  /** "Allow sharing" for my live statuses (off = no new reshares and existing reshares are hidden). */
  setAllowShare: (allowShare: boolean) => apiPut<{ updated: number }>('/status/allow-share', { allowShare })
}
