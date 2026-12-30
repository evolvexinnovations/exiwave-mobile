import type { NewSupportRequest, SupportAbout, SupportCategory, SupportKind } from '../../modules/support'

/**
 * 23 Dec (owner): the steps of Settings → Help & support → "Report or get help".
 * 1. kind: report a problem / get help
 * 2. about: a chat, group, circle or channel (help also: something else)
 * 3. pick which one (skipped for "something else")
 * 4. details: for a report what's wrong (+ optional note, block for chats); for help what they need (required)
 */
export type Draft = { kind: SupportKind | null; about: SupportAbout | null; target: { id: string; name: string } | null; category: SupportCategory | null; message: string; alsoBlock: boolean }
export type Step = 'kind' | 'about' | 'pick' | 'details'

export const emptyDraft = (): Draft => ({ kind: null, about: null, target: null, category: null, message: '', alsoBlock: false })

export const MAX_MESSAGE = 1000

export function stepOf(d: Draft): Step {
  if (!d.kind) return 'kind'
  if (!d.about) return 'about'
  if (d.about !== 'OTHER' && !d.target) return 'pick'
  return 'details'
}

/** What "back" goes to from the current step (clears that step's choice). */
export function back(d: Draft): Draft | null {
  switch (stepOf(d)) {
    case 'kind': return null
    case 'about': return { ...d, kind: null }
    case 'pick': return { ...d, about: null }
    case 'details': return d.about === 'OTHER' ? { ...d, about: null, category: null } : { ...d, target: null, category: null, alsoBlock: false }
  }
}

/** Topics offered for each kind: you can only report a specific chat, group, circle or channel. */
export function topics(kind: SupportKind): SupportAbout[] {
  return kind === 'REPORT' ? ['CHAT', 'GROUP', 'CIRCLE', 'CHANNEL'] : ['CHAT', 'GROUP', 'CIRCLE', 'CHANNEL', 'OTHER']
}

export function canSend(d: Draft): boolean {
  if (stepOf(d) !== 'details') return false
  if (d.message.trim().length > MAX_MESSAGE) return false
  return d.kind === 'REPORT' ? !!d.category : d.message.trim().length > 0
}

export function toRequest(d: Draft): NewSupportRequest {
  const report = d.kind === 'REPORT'
  return {
    kind: d.kind as SupportKind,
    about: d.about as SupportAbout,
    ...(d.target ? { targetId: d.target.id, targetName: d.target.name.slice(0, 120) } : {}),
    ...(report && d.category ? { category: d.category } : {}),
    message: d.message.trim(),
    alsoBlock: report && d.about === 'CHAT' && d.alsoBlock,
  }
}

/** Filters a pick list by what the person typed (name, case-insensitive). */
export function filterPick<T extends { name: string }>(rows: T[], q: string): T[] {
  const s = q.trim().toLowerCase()
  return s ? rows.filter((r) => r.name.toLowerCase().includes(s)) : rows
}
