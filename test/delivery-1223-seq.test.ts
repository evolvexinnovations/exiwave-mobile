// 23 Dec (delivery reliability): per-conversation message numbers and gap repair.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { note, isNew, gaps, settleUpTo, type SeqState } from '../src/features/chat/convSeqModel'
import { applyResync, noteEnvelopes, noteSent, pendingGaps, resetConvSeq } from '../src/features/chat/convSeq'
import type { InboundEnvelope } from '../src/modules/types'

const K = 'd:11111111-1111-1111-1111-111111111111:22222222-2222-2222-2222-222222222222'
let s: SeqState = {}
s = note(s, K, 40)
assert.deepEqual(s[K], { upTo: 40, above: [] }, 'first number seen is the start point')
s = note(s, K, 41); s = note(s, K, 43); s = note(s, K, 44)
assert.deepEqual(s[K], { upTo: 41, above: [43, 44] })
assert.deepEqual(gaps(s), [{ key: K, after: 41 }], '42 is missing')
assert.equal(isNew(s, K, 42), true); assert.equal(isNew(s, K, 43), false); assert.equal(isNew(s, K, 30), false)
s = note(s, K, 42)
assert.deepEqual(s[K], { upTo: 44, above: [] }, 'filling the hole closes it')
assert.deepEqual(gaps(s), [])
s = note(s, K, 44); s = note(s, null, 5); s = note(s, K, undefined)
assert.deepEqual(s[K], { upTo: 44, above: [] }, 'repeats and server metadata (no number) change nothing')
s = note(s, K, 47)
s = settleUpTo(s, K, 46)
assert.deepEqual(s[K], { upTo: 47, above: [] }, 'server says nothing more for this phone up to 46 → settled, 47 joins')
console.log('  ✓ gap model')

const env = (seq: number, id = `e${seq}`): InboundEnvelope => ({ deliveryId: 'd' + seq, envelopeId: id, senderId: 's', senderDeviceId: 'x', clientMessageId: 'c' + seq,
  conversationType: 'DIRECT', groupId: null, contentType: 'text', header: null, ciphertext: null, sequence: seq, sentAt: '', expiresAt: '', state: 'QUEUED', conversationKey: K, convSeq: seq })
resetConvSeq()
noteEnvelopes([env(10), env(13)])
noteSent(K, 11)
assert.deepEqual(pendingGaps(), [{ key: K, after: 11 }], 'own sends are not gaps; 12 is')
const fresh = applyResync(K, { envelopes: [env(12), env(13)], ownSeqs: [11], latestSeq: 15, hasMore: false })
assert.deepEqual(fresh.map((e) => e.convSeq), [12], 'resync passes on only what this phone has not seen (13 is never applied twice)')
assert.deepEqual(pendingGaps(), [], 'settled up to the newest number')
console.log('  ✓ resync keeps only new messages and settles the rest')

const ms = readFileSync('src/features/chat/messageStore.ts', 'utf8')
assert.ok(ms.includes('const pager = syncPager()') && ms.includes('const res = await pager.next()') && ms.includes('if (!res) break'))
assert.ok(ms.includes('await messagingApi.resync(g.key, g.after)') && ms.includes('pendingGaps(5)'))
assert.ok(!ms.includes('    if (!res.hasMore) break\n  }'), 'the pager owns paging')
const api = readFileSync('src/modules/messaging.ts', 'utf8')
assert.ok(api.includes("'/messages/resync'") && (api.match(/\.then\(noted\)/g) ?? []).length === 2, 'both send paths record their number')
console.log('delivery-1223-seq ok')
