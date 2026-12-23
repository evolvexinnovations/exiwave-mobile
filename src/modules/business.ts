import { apiGet, apiPost } from '../core/http/client'
import type { Page } from './types'
import type { BusinessItem } from '../core/crypto/envelope'

/** A business account as app users see it (ExiWave Connect). */
export interface BusinessEntry {
  id: string
  userId: string
  handle: string
  displayName: string
  about: string
  verified: boolean
  orgName: string | null
  industry: string | null
  logoUrl: string | null
  website: string | null
  /** The business answers chats right now. */
  available: boolean
  /** The category ExiWave verified it for (null when not verified); the tick is drawn in that category's colour. */
  category?: string | null
  categoryLabel?: string | null
}

/** A business's Shop: what it sells, by category, with photos and prices. */
export interface ShopView {
  business: BusinessEntry
  categories: { name: string; count: number }[]
  items: Page<BusinessItem>
}

export type BusinessReportReason = 'SCAM' | 'IMPERSONATION' | 'SPAM' | 'ABUSE' | 'OTHER'

export const businessApi = {
  /** Verified businesses, by name, @handle or phone number. */
  directory: (q: string, page = 0) => apiGet<Page<BusinessEntry>>('/businesses', { params: { q: q || undefined, page, size: 25 } }),
  /** Products and services of a verified business (photos, prices, details); optional category and search. */
  shop: (handle: string, opts: { category?: string; q?: string; page?: number } = {}) =>
    apiGet<ShopView>(`/businesses/${encodeURIComponent(handle.replace(/^@/, ''))}/shop`, { params: { category: opts.category || undefined, q: opts.q || undefined, page: opts.page ?? 0, size: 24 } }),
  byHandle: (handle: string) => apiGet<BusinessEntry>(`/businesses/${encodeURIComponent(handle.replace(/^@/, ''))}`),
  /** Is this chat partner a business? 404 for people. */
  byUser: (userId: string) => apiGet<BusinessEntry>(`/businesses/by-user/${userId}`),
  /** Report a business to ExiWave (scam, impersonation, spam). Several reports put it on hold until reviewed. */
  report: (userId: string, reason: BusinessReportReason, note?: string) => apiPost<{ id: string }>(`/businesses/by-user/${userId}/report`, { reason, note })
}
