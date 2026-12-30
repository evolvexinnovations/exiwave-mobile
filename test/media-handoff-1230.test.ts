import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseMediaRequest, storedNameFor, mayServe, MAX_ITEMS_PER_REQUEST, SERVE_AGAIN_AFTER_MS } from '../src/features/chat/mediaHandoffModel'

let n = 0
const t = (name: string, fn: () => void) => { fn(); n++; console.log('ok', name) }
const id = (i: number) => `0b7c1e2a-0000-4000-8000-${String(i).padStart(12, '0')}`

t('parses well-formed ids, drops junk and repeats', () => {
  const got = parseMediaRequest({ mediaRequest: [{ transferId: id(1) }, { transferId: id(1) }, { transferId: '../../etc/passwd' }, { transferId: 5 }, null, { transferId: id(2) }] })
  assert.deepEqual(got, [{ transferId: id(1) }, { transferId: id(2) }])
})
t('no list → nothing', () => { assert.deepEqual(parseMediaRequest({}), []); assert.deepEqual(parseMediaRequest(null), []) })
t('caps at 20 per request', () => {
  const got = parseMediaRequest({ mediaRequest: Array.from({ length: 50 }, (_, i) => ({ transferId: id(i) })) })
  assert.equal(got.length, MAX_ITEMS_PER_REQUEST)
})
t('finds the stored file by its transfer id prefix only', () => {
  const names = [`${id(10)}__a.jpg`, `${id(1)}__photo.jpg`]
  assert.equal(storedNameFor(names, id(1)), `${id(1)}__photo.jpg`)
  assert.equal(storedNameFor(names, id(2)), null)
})
t('serves a file at most once per 10 minutes', () => {
  assert.equal(mayServe(undefined, 1000), true)
  assert.equal(mayServe(1000, 1000 + SERVE_AGAIN_AFTER_MS - 1), false)
  assert.equal(mayServe(1000, 1000 + SERVE_AGAIN_AFTER_MS), true)
})
t('the store answers a media request only from my own account', () => {
  const s = readFileSync(new URL('../src/features/chat/messageStore.ts', import.meta.url), 'utf8')
  assert.match(s, /env\.contentType === MEDIA_REQUEST\) \{\s*if \(env\.senderId === myId\) void serveMediaRequest/)
})
t('the reply is sealed for my own devices only, never this phone', () => {
  const s = readFileSync(new URL('../src/features/chat/mediaHandoff.ts', import.meta.url), 'utf8')
  assert.match(s, /sealForUsers\(\[myId\]/)
  assert.match(s, /delete deviceCiphertexts\[deviceId/)
  assert.match(s, /recipientUserId: myId, fileName: SEALED_NAME/)
})
console.log(`${n} checks passed`)
