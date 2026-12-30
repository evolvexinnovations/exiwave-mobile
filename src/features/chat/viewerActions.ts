import { create } from 'zustand'

/**
 * 15 Dec (owner, WhatsApp screenshot): the photo/video viewer's ⋮ menu. Actions that need the chat screen
 * (forward picker, scroll to the message, edit & send, make a sticker, delete, report) are handed back to it:
 * the viewer stores the request and closes; the chat runs it when it's on screen again.
 */
export type ViewerAction = 'forward' | 'show' | 'edit' | 'sticker' | 'delete' | 'report'
export const useViewerAction = create<{ pending: { key: string; mid: string; action: ViewerAction } | null; request: (key: string, mid: string, action: ViewerAction) => void; take: (key: string) => { mid: string; action: ViewerAction } | null }>((set, get) => ({
  pending: null,
  request: (key, mid, action) => set({ pending: { key, mid, action } }),
  take: (key) => {
    const p = get().pending
    if (!p || p.key !== key) return null
    set({ pending: null })
    return { mid: p.mid, action: p.action }
  }
}))

/** Which menu items a viewed file gets (pure, for tests). */
export function viewerMenu(opts: { image: boolean; mine: boolean; hasMessage: boolean; viewOnce: boolean }): string[] {
  if (opts.viewOnce) return []
  const out: string[] = []
  if (opts.hasMessage && opts.image) out.push('edit')
  out.push('share')
  if (opts.hasMessage) out.push('star', 'show')
  if (opts.image) out.push('sticker')
  if (opts.image) out.push('exi')
  if (opts.hasMessage) out.push('delete')
  if (opts.hasMessage && !opts.mine) out.push('report')
  return out
}
