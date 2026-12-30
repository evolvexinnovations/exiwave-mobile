import { stripWakePhrase } from './transcript'

/**
 * The other commands the floating Hey Exi panel handles on the phone (TC-338, 1 Dec), next to "call
 * Neetha" (voiceCall.ts). Pure logic (no React Native) — tested in test/r1201-qa337.test.ts.
 *
 *  "open chat with Neetha" / "open Neetha's chat" / "chat with Neetha"       → { kind: 'chat' }
 *  "message Neetha" / "text Neetha" / "send a message to Neetha"            → { kind: 'chat' }
 *  "send a message to Neetha saying I'm late" / "tell Neetha that I'm late" → { kind: 'chat', body }
 *     (the words go into the chat as a DRAFT — nothing is ever sent without you pressing Send)
 *  "open settings" / "go to calls" / "show my status" …                     → { kind: 'nav' }
 *
 * Anything else returns null and goes to Exi's server as before (reminders, lists, music, questions…).
 */
export type NavTarget = 'chats' | 'calls' | 'status' | 'settings' | 'contacts' | 'exi' | 'notifications' | 'privacy' | 'starred' | 'games'
export type AppCommand =
  | { kind: 'chat'; name: string; body?: string }
  | { kind: 'nav'; to: NavTarget }

/** Where each navigation target lives (expo-router paths). */
export const NAV_PATHS: Record<NavTarget, string> = {
  chats: '/(tabs)',
  calls: '/(tabs)/calls',
  status: '/status',
  settings: '/settings',
  contacts: '/contacts',
  exi: '/(tabs)/exi',
  notifications: '/settings/notifications',
  privacy: '/privacy',
  starred: '/starred',
  games: '/(tabs)/games',
}

const NAV_WORDS: [RegExp, NavTarget][] = [
  [/^(?:my\s+)?(?:chats?|messages|inbox|home)(?:\s+(?:list|tab|screen))?$/, 'chats'],
  [/^(?:my\s+)?(?:calls?|call\s+(?:log|history)|recent\s+calls)(?:\s+(?:tab|screen))?$/, 'calls'],
  [/^(?:my\s+)?(?:status(?:es)?|stories|updates)(?:\s+(?:tab|screen))?$/, 'status'],
  [/^(?:the\s+)?(?:app\s+)?settings$/, 'settings'],
  [/^(?:my\s+)?contacts?(?:\s+list)?$/, 'contacts'],
  [/^(?:the\s+)?exi(?:\s+(?:chat|tab|assistant))?$/, 'exi'],
  [/^(?:the\s+)?notification(?:s|\s+settings)?$/, 'notifications'],
  [/^(?:the\s+)?privacy(?:\s+settings)?$/, 'privacy'],
  [/^(?:my\s+)?starred(?:\s+messages)?$/, 'starred'],
  [/^(?:the\s+)?games?$/, 'games'],
]

const PRE = "(?:(?:please|can\\s+you|could\\s+you|i\\s+want\\s+to|let'?s|ok(?:ay)?|hey)\\s+)*"
const RE_NAV = new RegExp(`^${PRE}(?:open|show(?:\\s+me)?|go\\s+to|take\\s+me\\s+to|launch|navigate\\s+to)\\s+(?:the\\s+|my\\s+)?(.+)$`, 'i')
const RE_SEND_BODY = new RegExp(`^${PRE}(?:send|write)\\s+(?:a\\s+)?(?:message|msg|text)\\s+to\\s+(.+?)\\s+(?:saying|that\\s+says|that|:)\\s+(.+)$`, 'i')
const RE_TELL = new RegExp(`^${PRE}(?:tell|message|text)\\s+(.+?)\\s+(?:that|saying)\\s+(.+)$`, 'i')
const RE_MSG = new RegExp(`^${PRE}(?:send\\s+(?:a\\s+)?(?:message|msg|text)\\s+to|message|text|whatsapp|chat\\s+with|open\\s+(?:a\\s+|the\\s+|my\\s+)?(?:chat|conversation)\\s+(?:with|of)|open\\s+(?:a\\s+|the\\s+)?(?:chat|conversation)\\s+for)\\s+(.+)$`, 'i')
const RE_OPEN_POSS = new RegExp(`^${PRE}(?:open|show)\\s+(.+?)['’]s?\\s+(?:chat|conversation|messages)$`, 'i')
const NOT_A_NAME = /^(?:me|it|that|this|him|her|them|someone|somebody|everyone|all|back)$/i

function clean(raw: string): string {
  return raw.trim().replace(/[.!?।]+$/, '').replace(/\s+(?:please|now|for\s+me)$/i, '').replace(/\s+on\s+(?:exi\s*wave|exiwave)$/i, '').trim()
}
function okName(n: string): boolean {
  return !!n && n.length <= 40 && n.split(' ').length <= 4 && !NOT_A_NAME.test(n)
}

export function parseAppCommand(text: string): AppCommand | null {
  const t = stripWakePhrase(text ?? '').replace(/\s+/g, ' ').trim()
  // A spoken command is short; longer text goes to Exi's server (and the patterns below never see huge input).
  if (!t || t.length > 300) return null
  let m: RegExpExecArray | null
  if ((m = RE_SEND_BODY.exec(t)) || (m = RE_TELL.exec(t))) {
    const name = clean(m[1]); const body = m[2].trim().replace(/^["“]|["”]$/g, '').trim()
    if (okName(name) && body) return { kind: 'chat', name, body }
  }
  if ((m = RE_OPEN_POSS.exec(t))) { const name = clean(m[1]); if (okName(name)) return { kind: 'chat', name } }
  if ((m = RE_MSG.exec(t))) {
    const name = clean(m[1])
    // "message me later", "text me at 5" are reminders, not a chat.
    if (okName(name) && !/\b(?:at|tomorrow|today|tonight|later|in\s+\d+|remind)\b/i.test(name)) return { kind: 'chat', name }
  }
  if ((m = RE_NAV.exec(t))) {
    const what = clean(m[1]).toLowerCase().replace(/\s+(?:page|screen|section|tab)$/, '').trim()
    for (const [re, to] of NAV_WORDS) if (re.test(what)) return { kind: 'nav', to }
  }
  return null
}
