import assert from 'node:assert/strict'
import nacl from 'tweetnacl'
import { encodeUTF8 } from 'tweetnacl-util'
import { pickHistory, sealBundle, CHUNK_BYTES, PER_CHAT, type HistoryMessage } from '../src/features/chat/historyBundle'

let n = 0
const t = (name: string, fn: () => void) => { fn(); n++; console.log('  ✓', name) }
console.log('history hand-over to a new linked device')
const now = Date.parse('2026-10-30T12:00:00Z')
const m = (id: string, sentAt: string, extra: Partial<HistoryMessage> = {}): HistoryMessage => ({ id, envelopeId: 'e' + id, conversationKey: 'direct:a', fromMe: false, senderId: 'a', body: { text: id, sentAt }, sentAt, state: 'read', ...extra })

t('recent, readable, non-view-once messages only; local paths stripped; receipts renamed for web', () => {
  const picked = pickHistory({ 'direct:a': [
    m('old', '2026-01-01T00:00:00Z'), m('ok', '2026-10-29T00:00:00Z', { localUri: 'file:///x', receipts: { u: { state: 'read' } } }),
    m('vo', '2026-10-29T01:00:00Z', { body: { sentAt: '2026-10-29T01:00:00Z', viewOnce: true } }), m('bad', '2026-10-29T02:00:00Z', { undecryptable: true }),
    m('pending', '2026-10-29T03:00:00Z', { state: 'sending' }),
  ] }, now)
  assert.deepEqual(picked.map((x) => x.id), ['ok'])
  assert.equal((picked[0] as unknown as Record<string, unknown>).localUri, undefined)
  assert.deepEqual((picked[0] as unknown as Record<string, unknown>).memberReceipts, { u: { state: 'read' } })
})
t(`at most ${PER_CHAT} per chat, newest kept`, () => {
  const list = Array.from({ length: PER_CHAT + 20 }, (_, i) => m('m' + i, new Date(now - (PER_CHAT + 20 - i) * 60_000).toISOString()))
  const picked = pickHistory({ 'direct:a': list }, now)
  assert.equal(picked.length, PER_CHAT)
  assert.equal(picked[picked.length - 1].id, 'm' + (PER_CHAT + 19))
})
t('the encrypted bundle round-trips with the key and is cut into parts', () => {
  const msgs = Array.from({ length: 4000 }, (_, i) => m('x' + i, new Date(now - i * 1000).toISOString(), { body: { sentAt: '', text: 'lorem ipsum '.repeat(30) } }))
  const { key, parts, totalBytes } = sealBundle(msgs)
  assert.ok(parts.length > 1)
  assert.ok(parts.every((p) => p.length <= CHUNK_BYTES))
  const all = new Uint8Array(totalBytes); let o = 0
  for (const p of parts) { all.set(p, o); o += p.length }
  const plain = nacl.secretbox.open(all.slice(24), all.slice(0, 24), key)
  assert.ok(plain)
  assert.equal(JSON.parse(encodeUTF8(plain!)).messages.length, 4000)
  assert.equal(nacl.secretbox.open(all.slice(24), all.slice(0, 24), nacl.randomBytes(32)), null)
})
console.log(`  ${n} checks passed`)
