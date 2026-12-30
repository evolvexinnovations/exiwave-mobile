// Pure (no React Native imports) so tests can load it.

/**
 * 17 Dec (tester TC46/TC47): every popup in ExiWave uses one design (the "Common Popup Design System" reference):
 * a round tinted icon, a bold centred title, the message, and Cancel (outlined) beside the action (filled).
 * The icon and colour follow what the popup is about.
 */
export type DialogTone = 'confirm' | 'delete' | 'block' | 'success' | 'error' | 'logout' | 'info' | 'permission' | 'undelivered'

export interface ToneButton { text?: string; style?: 'default' | 'cancel' | 'destructive' }

const has = (s: string, re: RegExp) => re.test(s)

/** Which kind of popup this is, from its words and buttons (English words; other languages fall back to the buttons). */
export function dialogTone(title: string | undefined, message: string | undefined, buttons: ToneButton[] | undefined): DialogTone {
  const words = `${title ?? ''} ${(buttons ?? []).map((b) => b.text ?? '').join(' ')}`.toLowerCase()
  const all = `${words} ${message ?? ''}`.toLowerCase()
  const destructive = (buttons ?? []).some((b) => b.style === 'destructive')
  const single = (buttons ?? []).filter((b) => b.style !== 'cancel').length <= 1 && !(buttons ?? []).some((b) => b.style === 'cancel')
  // 30 Dec (owner mockup): "Not delivered" — paper plane with "!", brand colour, one wide OK.
  if (has(words, /\bnot delivered\b/)) return 'undelivered'
  if (has(words, /\bunblock\b/)) return 'confirm'
  if (has(words, /\bblock\b/)) return 'block'
  if (has(words, /\b(log ?out|sign ?out)\b/)) return 'logout'
  if (has(words, /\b(delete|remove|clear|discard|erase|leave|exit group|reset)\b/)) return 'delete'
  if (has(all, /(fail|error|couldn.?t|can.?t|cannot|unable|went wrong|not allowed|try again|invalid|expired|too (big|large|long|many)|no internet|offline)/)) return 'error'
  if (has(words, /\b(permission|allow|access|camera|microphone|location)\b/)) return 'permission'
  if (single && has(all, /\b(saved|success|done|sent|copied|added|updated|created|restored|backed up|verified|welcome)\b/)) return 'success'
  if (destructive) return 'delete'
  if (single) return 'info'
  return 'confirm'
}

/** Is the action button red (only for deleting / errors), or the brand colour (everything else)? */
export function toneIsDanger(t: DialogTone): boolean {
  return t === 'delete' || t === 'error'
}

/**
 * How Back / tapping outside / the ✕ closes a popup, as Android's own alert would: the Cancel button's action, the
 * only button's action for a one-button notice, or nothing (and no ✕) when the person has to choose.
 */
export function dismissIndex(buttons: ToneButton[], cancelable: boolean): number | 'plain' | null {
  const c = buttons.findIndex((b) => b.style === 'cancel')
  if (c >= 0) return c
  if (buttons.length <= 1) return buttons.length === 1 ? 0 : 'plain'
  return cancelable ? 'plain' : null
}

/** Buttons in the order shown: Cancel first (left), then the actions; an error's Retry goes first. */
export function orderButtons<T extends ToneButton>(buttons: T[], tone: DialogTone): T[] {
  const cancel = buttons.filter((b) => b.style === 'cancel')
  const rest = buttons.filter((b) => b.style !== 'cancel')
  return tone === 'error' ? [...rest, ...cancel] : [...cancel, ...rest]
}
