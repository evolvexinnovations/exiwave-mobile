import assert from 'node:assert/strict'
import { applyAllServer, applyServer, diffLocal, idsClearedBy, mergePatch, type LocalChatState } from '../src/features/chat/chatSyncModel'

const empty: LocalChatState = { pinned: [], mutedUntil: {}, favorites: [], archived: [], markedUnread: [], starred: {} }
let n = 0
const t = (name: string, fn: () => void) => { fn(); n++; console.log('  ✓', name) }
console.log('chat settings sync (phone ⇄ web)')

t('pin / archive / favourite / unread / mute / star changes become patches', () => {
  const next: LocalChatState = { pinned: ['direct:a'], mutedUntil: { 'group:g': -1 }, favorites: ['direct:b'], archived: ['direct:c'], markedUnread: ['direct:a'], starred: { 'direct:a': ['m1'] } }
  const d = diffLocal(empty, next)
  assert.deepEqual(d['direct:a'], { pinned: true, markedUnread: true, star: ['m1'] })
  assert.deepEqual(d['group:g'], { mutedUntil: -1 })
  assert.deepEqual(d['direct:b'], { favourite: true })
  assert.deepEqual(d['direct:c'], { archived: true })
  const back = diffLocal(next, { ...next, mutedUntil: {}, starred: {}, pinned: [] })
  assert.deepEqual(back['group:g'], { mutedUntil: 0 })
  assert.deepEqual(back['direct:a'], { pinned: false, unstar: ['m1'] })
})
t('no change → nothing to send', () => assert.deepEqual(diffLocal(empty, { ...empty }), {}))
t('offline changes merge per chat', () => {
  assert.deepEqual(mergePatch(mergePatch({ star: ['a'] }, { unstar: ['a'] }), { pinned: true }), { unstar: ['a'], pinned: true })
})
t('a change made on web shows here', () => {
  const s = applyServer(empty, { conversationKey: 'direct:a', pinned: true, archived: false, favourite: true, markedUnread: false, mutedUntil: -1, starred: ['x'] })
  assert.deepEqual(s.pinned, ['direct:a'])
  assert.equal(s.mutedUntil['direct:a'], -1)
  assert.deepEqual(s.starred['direct:a'], ['x'])
  const un = applyServer(s, { conversationKey: 'direct:a', pinned: false, archived: true, favourite: false, markedUnread: false, mutedUntil: null, starred: [] })
  assert.deepEqual(un.pinned, []); assert.deepEqual(un.archived, ['direct:a']); assert.equal(un.mutedUntil['direct:a'], undefined); assert.equal(un.starred['direct:a'], undefined)
})
t('full refresh orders pins newest first, max 3', () => {
  const mk = (k: string, at: string) => ({ conversationKey: k, pinned: true, pinnedAt: at, archived: false, favourite: false, markedUnread: false })
  const st = applyAllServer([mk('a', '2026-01-01'), mk('b', '2026-03-01'), mk('c', '2026-02-01'), mk('d', '2025-01-01')])
  assert.deepEqual(st.pinned, ['b', 'c', 'a'])
})
t('clear on web drops messages up to the clear point', () => {
  const ids = idsClearedBy([{ id: '1', sentAt: '2026-10-30T10:00:00Z' }, { id: '2', sentAt: '2026-10-30T12:00:00Z' }], '2026-10-30T11:00:00Z')
  assert.deepEqual(ids, ['1'])
})
console.log(`  ${n} checks passed`)
