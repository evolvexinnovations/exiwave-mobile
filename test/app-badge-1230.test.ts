import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// 30 Dec (owner): the app icon still showed 1, 2 … after reading every message.
const s = readFileSync(new URL('../src/features/chat/messageStore.ts', import.meta.url), 'utf8')
let n = 0
const t = (name: string, f: () => void) => { f(); n++; console.log('ok', name) }
t('the icon number follows every change to the messages', () => {
  const sub = s.slice(s.indexOf('useMessageStore.subscribe((s, prev) => {'))
  assert.ok(sub.includes('if (s.byConversation === prev.byConversation && s.openKey === prev.openKey) return'))
  assert.ok(sub.includes('setUnreadBadge(useMessageStore.getState().unreadTotal())'))
})
t('the icon counts what the chat list counts (and lines made on the phone can be read)', () => {
  assert.ok(s.includes('return get().conversations().reduce((n, c) => n + c.unread, 0)'))
  assert.ok(s.includes("const toRead = msgs.filter((m) => !m.fromMe && m.state === 'delivered')"))
})
console.log(`${n} checks passed`)
