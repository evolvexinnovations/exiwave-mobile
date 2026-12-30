// Pure (no React Native): what home search shows for a phone number (TC-324).
//
// Root cause of "your own number shows as an external contact with Invite": the server's discovery deliberately
// never returns your own account as a match (you can't add or invite yourself), and the app treated "no match"
// as "not on ExiWave". The only guard was a client-side comparison with the cached profile number, which is
// missing until the profile has loaded (and the phone-book pass had the same gap) — so your own number, saved
// in the phone as "Me", came out under "Invite to ExiWave". Now the server says which asked number is the
// caller's own (`selfDigest`, authenticated, never anyone else's), and the profile comparison stays as a
// second, offline-safe signal. Numbers are compared as normalised E.164 only — never by substring or name.

export type PersonResult =
  | { kind: 'on'; userId: string; name: string; phone: string | null; isContact: boolean; self?: boolean }
  | { kind: 'invite'; name: string; phone: string }

export interface SelfCheck {
  myId: string | null
  /** Your registered number, normalised (from the profile), if known. */
  myE164: string | null
  /** Numbers the server confirmed are yours (from `selfDigest`). */
  serverSelf: ReadonlySet<string>
}

export function isSelfNumber(e164: string | null | undefined, chk: SelfCheck): boolean {
  if (!e164 || !chk.myId) return false
  return chk.serverSelf.has(e164) || (!!chk.myE164 && chk.myE164 === e164)
}

/**
 * The one result for a typed number: yourself ("Me" — or how your phone book names you — "Your ExiWave account",
 * Message), a registered person (saved name > phone-book name > their ExiWave name > number, Message), or Invite
 * only when the server found nobody. `match` undefined = the lookup failed (offline): no Invite guess then.
 */
export function numberResult(
  e164: string,
  chk: SelfCheck,
  match: { userId: string; displayName?: string; alreadyContact: boolean } | null | undefined,
  names: { alias?: string | null; phoneBook?: string | null; me: string }
): PersonResult | null {
  if (isSelfNumber(e164, chk)) return { kind: 'on', userId: chk.myId!, name: names.phoneBook?.trim() || names.me, phone: e164, isContact: true, self: true }
  if (match === undefined) return null
  if (match && match.userId !== chk.myId) {
    return { kind: 'on', userId: match.userId, name: names.alias?.trim() || names.phoneBook?.trim() || match.displayName?.trim() || e164, phone: e164, isContact: match.alreadyContact }
  }
  if (match && match.userId === chk.myId) return { kind: 'on', userId: chk.myId!, name: names.phoneBook?.trim() || names.me, phone: e164, isContact: true, self: true }
  return { kind: 'invite', name: names.phoneBook?.trim() || e164, phone: e164 }
}
