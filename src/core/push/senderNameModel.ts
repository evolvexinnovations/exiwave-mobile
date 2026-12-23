// Pure (no React Native): which name a message notification shows for the person who sent it.

/**
 * Same order as the chat list (useDisplayName): the alias you saved in ExiWave, then the name saved in
 * your phone's contacts, then their phone number, then a neutral fallback. The server can't do this —
 * it never knows your contact names — so the phone picks the title when it raises the notification.
 */
export function pickSenderName(n: { alias?: string | null; phonebook?: string | null; addressBook?: string | null; phone?: string | null; business?: string | null; profile?: string | null }, fallback: string): string {
  // TC-287: someone you haven't saved shows their ExiWave name; the number is only the last resort.
  for (const v of [n.alias, n.phonebook, n.addressBook, n.business, n.profile, n.phone]) {
    const t = (v ?? '').trim()
    if (t) return t
  }
  return fallback
}
