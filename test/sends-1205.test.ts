import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { rememberReseal, sendCheckingDevices, staleUserIds } from '../src/features/chat/sealRegistry'
import { isTransientSendFailure, transientRetryDelay, nextTimedRetry } from '../src/features/chat/sendRetry'
import { ApiError } from '../src/shared/errors'

// 5 Dec owner round 2: messages / images missing or stuck "failed".
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
const apiErr = (kind: ConstructorParameters<typeof ApiError>[1], code: string | null, status: number | null, details?: Record<string, string>) =>
  new ApiError('x', kind, code, status, null, details)

async function main() {
  // ── every device gets its own copy ─────────────────────────────────────────────────────────────────────
  {
    const asked: string[][] = []
    const map = rememberReseal({ phone: 'x' }, async (stale) => { asked.push(stale); return { phone: 'x', web: 'y' } })
    const calls: { per: Record<string, string>; check: boolean }[] = []
    const res = await sendCheckingDevices({ deviceCiphertexts: map }, async (b, check) => {
      calls.push({ per: b.deviceCiphertexts!, check })
      if (check) throw apiErr('CONFLICT', 'STALE_DEVICES', 409, { userIds: 'u1,u2' })
      return 'sent'
    })
    assert.strictEqual(res, 'sent')
    assert.deepStrictEqual(asked, [['u1', 'u2']])
    assert.deepStrictEqual(calls, [{ per: { phone: 'x' }, check: true }, { per: { phone: 'x', web: 'y' }, check: false }])
    ok('a missed device → fresh keys → sent once more (without the check)')
    const checks: boolean[] = []
    await assert.rejects(sendCheckingDevices({ deviceCiphertexts: rememberReseal({}, async () => ({})) }, async (_b, c) => { checks.push(c); throw apiErr('FORBIDDEN', 'PERMISSION_DENIED', 403) }))
    assert.deepStrictEqual(checks, [true])
    const plain: boolean[] = []
    await sendCheckingDevices({ deviceCiphertexts: { a: 'b' } }, async (_b, c) => { plain.push(c); return 1 })
    assert.deepStrictEqual(plain, [false])
    assert.deepStrictEqual(staleUserIds(apiErr('CONFLICT', 'STALE_DEVICES', 409, { userIds: 'a, b' })), ['a', 'b'])
    assert.strictEqual(staleUserIds(apiErr('CONFLICT', 'CONFLICT', 409)), null)
    ok('other refusals are not retried; maps not made by sealForUsers are sent as before')
    const secure = read('src/features/chat/secureSend.ts'), api = read('src/modules/messaging.ts')
    assert.match(secure, /return rememberReseal\(out, async \(stale\) => \{ for \(const u of stale\) forgetDevices\(u\); return sealOnce/)
    assert.match(api, /'\/messages\/direct', b, check \? \{ headers: \{ 'X-Device-Check': '1' \} \}/)
    assert.match(api, /'\/messages\/group', b, check \? \{ headers: \{ 'X-Device-Check': '1' \} \}/)
    ok('every send goes through the check (direct and group)')
  }
  // ── a busy / briefly-down server: retried on a timer, refusals never ──────────────────────────────────
  {
    assert.ok(isTransientSendFailure(apiErr('RATE_LIMITED', 'RATE_LIMITED', 429)))
    assert.ok(isTransientSendFailure(apiErr('SERVER', null, 503)))
    assert.ok(isTransientSendFailure(apiErr('SERVER', 'INTERNAL_ERROR', 500)))
    assert.ok(!isTransientSendFailure(apiErr('FORBIDDEN', 'PERMISSION_DENIED', 403)))
    assert.ok(!isTransientSendFailure(apiErr('VALIDATION', 'PAYLOAD_TOO_LARGE', 413)))
    assert.ok(!isTransientSendFailure(apiErr('COMMUNICATION_NOT_ALLOWED', 'X', 403)))
    assert.ok(!isTransientSendFailure(new Error('boom')))
    ok('"too many, wait" and server hiccups count as temporary; refusals do not')
    assert.deepStrictEqual([0, 1, 2, 3, 4].map(transientRetryDelay), [20_000, 60_000, 180_000, 600_000, null])
    ok('retried after 20 s, 1 min, 3 min, 10 min, then left for the user')
    assert.ok(!isTransientSendFailure(apiErr('SERVER', null, 404)))
    const tries = new Map<string, number>(), busy = apiErr('RATE_LIMITED', 'RATE_LIMITED', 429)
    assert.deepStrictEqual([1, 2, 3, 4, 5, 6].map(() => nextTimedRetry(tries, 'm1', busy)), [20_000, 60_000, 180_000, 600_000, null, 20_000])
    assert.strictEqual(nextTimedRetry(tries, 'm1', apiErr('FORBIDDEN', 'PERMISSION_DENIED', 403)), null)
    assert.ok(!tries.has('m1'))
    ok('each message is retried at most 4 times by itself; a refusal stops it')
    const ms = read('src/features/chat/messageStore.ts')
    const nf = ms.slice(ms.indexOf('function noteFailure'))
    assert.match(nf, /nextTimedRetry\(timedAttempts, id, e\)\n  if \(wait !== null\) setTimeout\(\(\) => \{ void useMessageStore\.getState\(\)\.retryMessage\(key, id\)/)
    ok('a failed message / image with a temporary failure is re-sent by itself')
  }
  console.log(`\nsends-1205: ${n} checks passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
