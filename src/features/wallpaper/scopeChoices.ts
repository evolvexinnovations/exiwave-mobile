import type { ApplyScope } from './wallpaperFrame'

/**
 * 22 Dec (owner mockup) "Set Chat Wallpaper": the choices, in order, and the one picked to start with.
 * For me only (this chat, my phone) · For this chat (both of us; one-to-one chats only) · For all chats —
 * plus "all chats, replacing their own" when some chats have their own wallpaper.
 */
export function scopeChoices(p: { share: boolean; othersWithOwn: number }): { choices: ApplyScope[]; initial: ApplyScope } {
  const choices: ApplyScope[] = ['chat', ...(p.share ? (['both'] as const) : []), 'all', ...(p.othersWithOwn > 0 ? (['everywhere'] as const) : [])]
  return { choices, initial: p.share ? 'both' : 'chat' }
}

/** Whether the other person's phone shows the new wallpaper in this chat. */
export function otherSees(scope: ApplyScope): boolean {
  return scope === 'both'
}
