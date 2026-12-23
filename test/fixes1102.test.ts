import './setup'
import assert from 'node:assert'
import { isOffline, phoneHint } from '../src/ui/offline'
import { fixStrings } from '../src/core/i18n/extra/fixes1102'
import { effectiveScheme, featureColors } from '../src/ui/themeModel'
import * as E2E from '../src/core/crypto/e2ee'
import { messageTooLong, utf8Length, utf8Bytes, MAX_TEXT_BYTES } from '../src/features/chat/messageLimit'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

assert.strictEqual(isOffline({ isConnected: false, isInternetReachable: false }), true)
assert.strictEqual(isOffline({ isConnected: true, isInternetReachable: false }), false) // Android's internet check can fail on 5G / Private DNS while the app works
assert.strictEqual(isOffline({ isConnected: true, isInternetReachable: true }), false)
assert.strictEqual(isOffline({ isConnected: true, isInternetReachable: null }), false)
assert.strictEqual(isOffline({ isConnected: null, isInternetReachable: null }), false)
assert.strictEqual(isOffline({}), false)
assert.strictEqual(isOffline(null), false)
assert.strictEqual(isOffline(undefined), false)
ok('offline: no connection or no internet shows the banner; unknown (still checking) does not')

assert.strictEqual(phoneHint('', false), null)
assert.strictEqual(phoneHint('98765', false), null)
assert.strictEqual(phoneHint('987654321', false), null)
assert.strictEqual(phoneHint('9876543210', true), null)
assert.strictEqual(phoneHint('1234567890', false), 'invalid')
assert.strictEqual(phoneHint('98765432101', false), 'tooLong')
assert.strictEqual(phoneHint('98765 43210 1', false), 'tooLong')
assert.strictEqual(phoneHint('98765432101', true), null)
assert.strictEqual(phoneHint('123456', false, 6), 'invalid')
ok('phone hint: >10 digits says too long, 10 invalid digits says invalid, typing in progress says nothing')

const keys = Object.keys(fixStrings.en)
for (const l of ['te', 'ta', 'hi'] as const) for (const k of keys) assert.ok((fixStrings[l] as Record<string, string>)[k]?.trim(), `${l} ${k}`)
ok('all fix strings present in 4 languages')
{
  // 23 Dec (owner): themes are back — Black (default) is always dark; Classic follows light / dark / system.
  for (const mode of ['system', 'light', 'dark'] as const) for (const sys of ['light', 'dark', null] as const) assert.strictEqual(effectiveScheme('neon', mode, sys), 'dark')
  assert.strictEqual(effectiveScheme('classic', 'light', 'dark'), 'light')
  assert.strictEqual(effectiveScheme('classic', 'dark', 'light'), 'dark')
  assert.strictEqual(effectiveScheme('classic', 'system', 'dark'), 'dark')
  assert.strictEqual(effectiveScheme('classic', 'system', 'light'), 'light')
  assert.strictEqual(effectiveScheme('classic', 'system', null), 'light')
  const black = featureColors('neon')
  assert.strictEqual(new Set(Object.values(black)).size, 1, 'Black: one purple for every icon')
  assert.strictEqual(black.chats, '#A855F7')
  assert.notStrictEqual(featureColors('classic').calls, black.calls)
  ok('Black is always dark with purple icons; Classic follows light / dark / system')
}
{
  assert.strictEqual(utf8Length('abc'), 3)
  assert.strictEqual(utf8Length('é'), 2)
  assert.strictEqual(utf8Length('తె'), 6)
  assert.strictEqual(utf8Length('😀'), 4)
  assert.strictEqual(messageTooLong('a'.repeat(MAX_TEXT_BYTES)), false)
  assert.strictEqual(messageTooLong('a'.repeat(MAX_TEXT_BYTES + 1)), true)
  assert.strictEqual(messageTooLong('త'.repeat(15_334)), true)
  assert.strictEqual(messageTooLong('త'.repeat(15_333)), false)
  assert.strictEqual(messageTooLong('a\n'.repeat(15_334)), true)      // newlines count twice inside the sealed JSON
  assert.strictEqual(messageTooLong('a\n'.repeat(15_333)), false)
  for (const s of ['hello', 'తెలుగు', 'हिंदी', 'தமிழ்', 'mix 😀 é ✓']) assert.deepStrictEqual(Array.from(utf8Bytes(s)), Array.from(Buffer.from(s, 'utf8')), s)
  ok('long messages: limit counted as sealed JSON UTF-8 (46,000 bytes); the .txt fallback bytes are exact')
}
{
  // The largest text the app allows still fits the server's 64 KiB per-device limit, with a reply + link attached.
  const bob = E2E.generateIdentity(); const spk = E2E.generateSignedPrekey(bob); const otk = E2E.generateOneTimePrekeys(1)
  const bundle = E2E.parseBundle({ deviceId: 'bob', identityKey: E2E.serializeIdentityKey(bob), signedPrekey: E2E.serializeSignedPrekey(spk), oneTimePrekey: E2E.serializeOneTimePrekey(otk[0]), keyVersion: 1 })
  const alice = E2E.generateIdentity()
  for (const text of ['a'.repeat(MAX_TEXT_BYTES), 'a\n'.repeat(MAX_TEXT_BYTES / 4), 'త'.repeat(Math.floor(MAX_TEXT_BYTES / 3)), '"'.repeat(MAX_TEXT_BYTES / 2)]) {
    assert.strictEqual(messageTooLong(text), false)
    const body = JSON.stringify({ text, sentAt: new Date().toISOString(), to: '3f2a1c9e-1111-2222-3333-444455556666', replyTo: { id: 'x'.repeat(36), text: 'y'.repeat(300), author: 'Some Name' }, link: { url: 'https://example.com/' + 'p'.repeat(200), title: 't'.repeat(200), description: 'd'.repeat(300) }, mentions: ['u'.repeat(36)] })
    const bytes = Buffer.from(E2E.sealFor(alice, bundle, body), 'base64').length
    assert.ok(bytes <= 65536, `sealed ${bytes} bytes`)
  }
  ok('the longest allowed message (any script, newlines, quotes, reply + link) seals under 65,536 bytes')
}
console.log(`fixes 2 Nov: ${n} checks passed`)
