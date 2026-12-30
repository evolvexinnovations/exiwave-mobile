import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { forwardState } from '../src/core/realtime/receiptApply'
import { nextNetworkRetry, staleFailed } from '../src/features/chat/sendRetryNet'

// A receipt that arrived during the send keeps its ticks when the send then times out.
assert.equal(forwardState('delivered', 'failed'), 'delivered')
assert.equal(forwardState('read', 'failed'), 'read')
assert.equal(forwardState('read', 'sending'), 'read')
assert.equal(forwardState('sending', 'failed'), 'failed')
assert.equal(forwardState('failed', 'sending'), 'sending')
// Lost answers are retried soon with the same id, three times.
const m = new Map<string, number>()
assert.deepEqual([nextNetworkRetry(m, 'a'), nextNetworkRetry(m, 'a'), nextNetworkRetry(m, 'a'), nextNetworkRetry(m, 'a')], [5000, 30000, 120000, null])
// After a restart: own, failed, recent, not a half-uploaded file.
const now = Date.parse('2026-12-29T10:00:00Z')
const mk = (o: object) => ({ fromMe: true, state: 'failed', sentAt: '2026-12-29T09:00:00Z', body: {}, ...o })
const picked = staleFailed([mk({}), mk({ fromMe: false }), mk({ state: 'sent' }), mk({ sentAt: '2026-12-20T09:00:00Z' }), mk({ body: { fileName: 'a.jpg' } }), mk({ body: { fileName: 'a.jpg', transferId: 't' } })], now)
assert.equal(picked.length, 2)
const store = readFileSync('src/features/chat/messageStore.ts', 'utf8')
assert.ok(store.includes('void retryStaleFailed()'), 'stale failed re-sent after the first sync')
console.log('retry-settle-1229 ok')
