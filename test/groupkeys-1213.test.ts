import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { sendCheckingDevices, rememberReseal } from '../src/features/chat/sealRegistry'

// 13 Dec (owner): "in groups some messages don't decrypt, some don't show at all for a few members - only groups".
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const src = fs.readFileSync(path.join(__dirname, '..', 'src/features/chat/secureSend.ts'), 'utf8')

assert.ok(src.includes('await prefetch(userIds)') && src.includes('messagingApi.keysMany(part)'), 'a group fetches all members in one request')
assert.ok(src.includes('if (st === 404 || st === 405) { manySupported = false; return }'), 'older server: falls back to one-by-one')
assert.ok(src.includes('await sleep(1200)') && src.includes('if (permanent(e)) throw e'), 'a passing failure (rate limit / network) is retried, not skipped')
assert.ok(src.includes('return sealOnce([...userIds, ...stale], plaintext)'), 'members the server says were missed are added on the re-send')
assert.ok(fs.readFileSync(path.join(__dirname, '..', 'src/modules/messaging.ts'), 'utf8').includes("apiPost<{ users:") && fs.readFileSync(path.join(__dirname, '..', 'src/modules/messaging.ts'), 'utf8').includes("'/messages/keys', { userIds }"))
ok('sender: one key request per group, retry instead of skip, missed members added')

void (async () => {
  // The re-send after STALE_DEVICES gets exactly what the server named.
  let asked: string[] = []
  const first = rememberReseal({ d1: 'x' }, async (stale) => { asked = stale; return { d1: 'x', d2: 'y' } })
  const posts: { check: boolean; keys: string[] }[] = []
  const res = await sendCheckingDevices({ deviceCiphertexts: first }, async (b, check) => {
    posts.push({ check, keys: Object.keys(b.deviceCiphertexts ?? {}) })
    if (check) throw Object.assign(new Error('stale'), { code: 'STALE_DEVICES', details: { userIds: 'u-new, u-old' } })
    return 'sent'
  })
  assert.equal(res, 'sent')
  assert.deepEqual(asked, ['u-new', 'u-old'])
  assert.deepEqual(posts, [{ check: true, keys: ['d1'] }, { check: false, keys: ['d1', 'd2'] }])
  ok('STALE_DEVICES: re-encrypted for the named people and sent once more')
  console.log(`groupkeys-1213: ${n} checks passed`)
})().catch((e) => { console.error(e); process.exit(1) })
