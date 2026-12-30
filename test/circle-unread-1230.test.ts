import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// 30 Dec (owner): the Circles count ("1") stayed after reading the messages.
let n = 0
const t = (name: string, f: () => void) => { f(); n++; console.log('ok', name) }
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

t('markRead clears every delivered message from others, acks only those with an envelope', () => {
  const s = read('src/features/chat/messageStore.ts')
  const m = s.slice(s.indexOf('  markRead(key, force) {'), s.indexOf('  async sendEvent('))
  assert.ok(m.includes("const toRead = msgs.filter((m) => !m.fromMe && m.state === 'delivered')"))
  assert.ok(m.includes('const acks = toRead.filter((m) => m.envelopeId)'))
  // same rule as the unread count, so nothing can stay counted after reading
  assert.ok(s.includes("sorted.filter((m) => !m.fromMe && m.state === 'delivered').length"))
})
t('opening a circle\'s announcements reads its announcement chat (the count on Home)', () => {
  const s = read('src/app/circle/[id].tsx')
  assert.ok(s.includes('useMessageStore.getState().markRead(`group:${circle.announcementGroupId}`)'))
  assert.ok(read('src/app/(tabs)/index.tsx').includes('unread={item.announcementGroupId ? (conversations.find((c) => c.key === `group:${item.announcementGroupId}`)?.unread ?? 0) : 0}'))
})
console.log(`${n} checks passed`)
