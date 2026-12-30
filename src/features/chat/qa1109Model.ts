// Pure chat helpers for the 9 Nov tester round (no React Native imports, unit-tested under node).

/**
 * Where the on-screen keyboard's top edge is, in window coordinates (dp), on Android.
 *
 * React Native reports `screenY` from the window's *visible display frame*. On Android 15+ edge-to-edge
 * windows that frame no longer excludes the keyboard, so `screenY` came back as the bottom of the screen,
 * the chat computed "the keyboard covers 0 px" and the message box stayed behind the keyboard. The
 * keyboard `height` (IME inset minus the navigation bar) is reliable in both cases, so the top edge is
 * also worked out from the screen height; the higher of the two (smaller y) wins. On phones where the
 * window still shrinks for the keyboard both agree, and the container ends above the keyboard anyway,
 * so the overlap stays 0 (never double padding).
 */
export function keyboardTop(e: { screenY?: number; height?: number }, screenHeight: number, bottomInset: number): number | null {
  const fromY = typeof e.screenY === 'number' && Number.isFinite(e.screenY) && e.screenY > 0 ? e.screenY : null
  const h = typeof e.height === 'number' && Number.isFinite(e.height) ? e.height : 0
  const fromHeight = h > 0 && Number.isFinite(screenHeight) && screenHeight > 0 ? screenHeight - Math.max(0, bottomInset) - h : null
  if (fromY == null) return fromHeight
  if (fromHeight == null) return fromY
  return Math.min(fromY, fromHeight)
}

/** How much of a view (bottom edge `viewBottom`) the keyboard (top edge `top`) covers. */
export function coveredBy(viewBottom: number, top: number | null): number {
  if (top == null || !Number.isFinite(viewBottom) || !Number.isFinite(top)) return 0
  return Math.max(0, Math.round(viewBottom - top))
}

/**
 * The three typing dots: each dot's lift (0..1) at animation phase `p` (0..1, looping). Dots rise one
 * after another, like WhatsApp's "typing" bubble.
 */
export function typingDotLift(p: number, index: number): number {
  const phase = (((p - index * 0.18) % 1) + 1) % 1
  // Up during the first 40% of its own cycle, then rest.
  if (phase >= 0.4) return 0
  return Math.sin((phase / 0.4) * Math.PI)
}

/**
 * Mic button: what to do once the permission check is done. `asked` = the system prompt was shown (the
 * finger has left the button by then, so a hold can't continue: record hands-free instead);
 * `stillWanted` = the hold wasn't released / cancelled while we waited.
 */
export function micStartPlan(granted: boolean, asked: boolean, stillWanted: boolean): 'denied' | 'abort' | 'hold' | 'handsFree' {
  if (!granted) return 'denied'
  if (asked) return 'handsFree'
  return stillWanted ? 'hold' : 'abort'
}

/** Which kinds of messages can be long-pressed for the action sheet (everything except system lines). */
export function hasActions(m: { deleted?: boolean; body: { kind?: string } }): boolean {
  return !m.deleted && m.body.kind !== 'system'
}

/**
 * 12 Dec (owner: "multiple messages in chats are not able to delete like WhatsApp"): which messages a long press
 * SELECTS. Like WhatsApp, a deleted placeholder ("This message was deleted") or an unreadable message can be selected
 * too, so it can be removed with "Delete for me". Only system lines (date / group events) can't.
 */
export function canSelect(m: { body: { kind?: string } }): boolean {
  return m.body.kind !== 'system'
}

/**
 * What the delete dialog offers for a selection: "for everyone" only when EVERY selected message qualifies
 * (WhatsApp), "for me" always (when something is selected).
 */
export function deleteChoices(ms: { fromMe: boolean; deleted?: boolean; undecryptable?: boolean; sentAt: string }[], now: number): { everyone: boolean; forMe: boolean } {
  return { everyone: ms.length > 0 && ms.every((m) => canDeleteForEveryone(m, now)), forMe: ms.length > 0 }
}

/**
 * "Delete for everyone": your own message, not already deleted, readable, sent less than 48 h ago. The
 * same rule for text, photos, GIFs, videos, voice and video notes. "Delete for me" is always offered.
 */
export function canDeleteForEveryone(m: { fromMe: boolean; deleted?: boolean; undecryptable?: boolean; sentAt: string }, now: number): boolean {
  const at = new Date(m.sentAt).getTime()
  return m.fromMe && !m.deleted && !m.undecryptable && Number.isFinite(at) && now - at < 48 * 3600_000
}
