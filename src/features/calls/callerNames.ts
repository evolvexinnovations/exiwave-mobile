/**
 * Contact names the phone shows on the incoming-call screen when ExiWave is closed (the push carries
 * only the caller's id). Saved on the phone only. Alias (your name for them) wins over their own name.
 */
export const MAX_CALLER_NAMES = 2000

export function callerNamesJson(list: unknown, phonebook: Record<string, string> = {}): string {
  const out: Record<string, string> = {}
  // Names saved in the phone's address book first; an ExiWave alias still wins below (TC-287 / calls).
  for (const [id, n] of Object.entries(phonebook).slice(0, MAX_CALLER_NAMES)) if (n && n.trim()) out[id] = n.trim().slice(0, 80)
  if (Array.isArray(list)) {
    for (const c of list.slice(0, MAX_CALLER_NAMES)) {
      const x = c as { userId?: unknown; alias?: unknown; displayName?: unknown }
      if (typeof x?.userId !== 'string') continue
      const alias = typeof x.alias === 'string' ? x.alias.trim() : ''
      const own = typeof x.displayName === 'string' ? x.displayName.trim() : ''
      if (alias) out[x.userId] = alias.slice(0, 80)
      else if (!out[x.userId] && own) out[x.userId] = own.slice(0, 80)
    }
  }
  return JSON.stringify(out)
}

/** Group names for chat banners while ExiWave is closed: {groupId: name}. */
export function groupNamesJson(groups: Record<string, { name?: string | null } | undefined>): string {
  const out: Record<string, string> = {}
  for (const [id, g] of Object.entries(groups).slice(0, MAX_CALLER_NAMES)) {
    const n = (g?.name ?? '').trim()
    if (n) out[id] = n.slice(0, 80)
  }
  return JSON.stringify(out)
}
