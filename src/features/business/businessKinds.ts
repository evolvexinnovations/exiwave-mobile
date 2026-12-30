import type { MessageBody, BusinessItem } from '../../core/crypto/envelope'

/**
 * Pure helpers for business-chat messages (ExiWave Connect): which interactive kind a body carries, the options a
 * tap can choose from, chat-list previews and price text. No React, no I/O.
 */
export type BusinessKind = 'bmenu' | 'bbuttons' | 'bproducts' | 'bcard'
export interface BusinessOption { id: string; label: string; description?: string; item?: BusinessItem }

const ID = /^[A-Za-z0-9_-]{1,64}$/
const okId = (v: unknown): v is string => typeof v === 'string' && ID.test(v)

/** The interactive kind of a body a business sent, validated; null for anything else (renders as plain text). */
export function businessKindOf(body: MessageBody | undefined | null): BusinessKind | null {
  if (!body) return null
  // Only when at least one option can actually be tapped — otherwise the plain text (which lists the options
  // as "1. …, 2. …") is shown instead, so a malformed menu never leaves the customer with nothing.
  const anyOk = (list: unknown) => Array.isArray(list) && list.some((o) => okId((o as { id?: unknown } | null)?.id))
  if (body.kind === 'bmenu' && body.bmenu && anyOk(body.bmenu.items)) return 'bmenu'
  if (body.kind === 'bbuttons' && body.bbuttons && anyOk(body.bbuttons.buttons)) return 'bbuttons'
  if (body.kind === 'bproducts' && body.bproducts && anyOk(body.bproducts.items)) return 'bproducts'
  if (body.kind === 'bcard' && body.bcard && typeof body.bcard.name === 'string') return 'bcard'
  return null
}

/** The choices a tap on this message can make (malformed entries are dropped). */
export function optionsOf(body: MessageBody): BusinessOption[] {
  const kind = businessKindOf(body)
  const cut = (s: unknown, n: number) => String(s ?? '').slice(0, n)
  if (kind === 'bmenu') return body.bmenu!.items.filter((o) => okId(o?.id)).slice(0, 10).map((o) => ({ id: o.id, label: cut(o.label, 80), ...(o.description ? { description: cut(o.description, 160) } : {}) }))
  if (kind === 'bbuttons') return body.bbuttons!.buttons.filter((o) => okId(o?.id)).slice(0, 3).map((o) => ({ id: o.id, label: cut(o.label, 40) }))
  if (kind === 'bproducts') return body.bproducts!.items.filter((o) => okId(o?.id)).slice(0, 10).map((o) => ({ id: o.id, label: cut(o.name, 80), item: o }))
  return []
}

export function tokenOf(body: MessageBody): string | undefined {
  return body.bmenu?.token ?? body.bbuttons?.token ?? body.bproducts?.token
}

/** Title line shown above the options. */
export function titleOf(body: MessageBody): string {
  if (body.kind === 'bmenu') return body.bmenu?.title ?? ''
  if (body.kind === 'bbuttons') return body.bbuttons?.text ?? ''
  if (body.kind === 'bproducts') return body.bproducts?.title ?? ''
  return ''
}

/** One-line summary for the chat list and notifications. */
export function businessPreview(body: MessageBody | undefined | null): string | null {
  const kind = businessKindOf(body)
  if (!kind || !body) return null
  if (kind === 'bcard') return `🛍️ ${body.bcard!.name}`
  const title = titleOf(body).split('\n')[0].trim()
  if (kind === 'bproducts') return `🛍️ ${title || body.bproducts!.items.map((i) => i.name).slice(0, 3).join(', ')}`
  return `📋 ${title || optionsOf(body).map((o) => o.label).join(' · ')}`
}

const SYMBOL: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£', AED: 'AED ', JPY: '¥' }

/** "₹1,499.00" — grouping in the Indian style for INR, international otherwise. */
export function priceText(item: Pick<BusinessItem, 'price' | 'currency'>): string | null {
  if (!item.price || !/^-?\d+(\.\d+)?$/.test(item.price)) return null
  const [int, frac] = item.price.split('.')
  const neg = int.startsWith('-')
  const digits = neg ? int.slice(1) : int
  let grouped: string
  if (item.currency === 'INR' && digits.length > 3) {
    const last3 = digits.slice(-3)
    grouped = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3
  } else grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const sym = item.currency ? (SYMBOL[item.currency] ?? item.currency + ' ') : ''
  return `${neg ? '-' : ''}${sym}${grouped}${frac ? '.' + frac : ''}`
}

/** The product in an "Ask about this" message (validated; null when it isn't one). */
export function askedItemOf(body: MessageBody | undefined | null): BusinessItem | null {
  if (!body || body.kind !== 'bask' || !body.bask || !okId(body.bask.id)) return null
  const it = body.bask.item
  if (!it || typeof it.name !== 'string' || !it.name.trim()) return { id: body.bask.id, name: '' }
  const cut = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : undefined)
  return { id: body.bask.id, name: it.name.slice(0, 120), price: cut(it.price, 20), currency: cut(it.currency, 3), imageUrl: cut(it.imageUrl, 500),
    availability: it.availability }
}

/** The shop's categories as chips: "All" first, then each named category with how many items it has. */
export function shopChips(categories: { name: string; count: number }[] | undefined, allLabel: string): { key: string; label: string }[] {
  const out = [{ key: '', label: allLabel }]
  for (const c of categories ?? []) if (c.count > 0 && c.name.trim() && !out.some((x) => x.key === c.name)) out.push({ key: c.name, label: `${c.name} · ${c.count}` })
  return out.slice(0, 30)
}

/** Only https links open from a business message. */
/**
 * A product photo the app may load: only one uploaded to ExiWave itself (…/api/v1/public/catalog/images/<id>). Photos on a
 * business's own server are never fetched — that would tell the business who opened the chat, and when.
 */
export function exiwavePhoto(url: string | undefined | null, apiV1: string): string | null {
  if (!url) return null
  const base = apiV1.replace(/\/+$/, '') + '/public/catalog/images/'
  const rest = url.startsWith(base) ? url.slice(base.length) : null
  return rest && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(rest) ? url : null
}

/**
 * Width : height for a product photo in the chat, from its real size. Very tall photos are capped at 1 : 1.6 (the
 * full-screen view always shows all of it); very wide ones at 2 : 1; unknown sizes show square.
 */
export function photoAspect(w: number, h: number): number {
  if (!(w > 0) || !(h > 0)) return 1
  return Math.min(2, Math.max(1 / 1.6, w / h))
}

export function safeLink(url: string | undefined | null): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    return u.protocol === 'https:' ? u.toString() : null
  } catch { return null }
}
