import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { holdAction, startGate, lifecycleOf, holdBanner } from '../src/features/calls/phoneCallModel'
import { supportsLang, sttPlan, sttErrorAction, localeOf } from '../src/features/calls/captionPolicy'
import { callStrings } from '../src/core/i18n/extra/call1130'
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { patches, apply } = require('../scripts/patch-native-deps.cjs') as { patches: { file: string; find: string; marker: string }[]; apply: (root: string, p: unknown) => string }

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// ── TC-128 / TC-129: one interruption model ─────────────────────────────────────────────────────────
assert.strictEqual(holdAction(false, 'offhook'), 'hold', 'SIM call answered → hold')
assert.strictEqual(holdAction(true, 'offhook'), 'none', 'stays on hold while the SIM call lasts')
assert.strictEqual(holdAction(true, 'idle'), 'resume', 'SIM call ended → resume')
assert.strictEqual(holdAction(false, 'ringing'), 'none', 'ringing alone doesn’t hold (rejecting it changes nothing)')
assert.strictEqual(holdAction(true, 'ringing'), 'resume', 'rejected / hung up while another rings: recover')
assert.strictEqual(holdAction(false, 'idle'), 'none')
assert.strictEqual(holdAction(false, null), 'none')
ok('hold / resume follow the SIM call; the ExiWave call is never ended by it')

assert.strictEqual(startGate('offhook', 'idle'), 'phone', 'TC-129: blocked during a SIM call')
assert.strictEqual(startGate('offhook', 'active'), 'phone')
assert.strictEqual(startGate('ringing', 'idle'), 'ok', 'a ringing phone doesn’t block')
assert.strictEqual(startGate('idle', 'idle'), 'ok', 'TC-129-04: after the SIM call, calls work again')
assert.strictEqual(startGate('idle', 'active'), 'busy', 'never a second ExiWave call')
ok('new calls: blocked during a SIM call, allowed after it, never two at once')

const L = (o: Partial<Parameters<typeof lifecycleOf>[0]>) => lifecycleOf({ phase: 'active', onHold: false, ...o })
assert.strictEqual(L({ phase: 'idle' }), 'IDLE')
assert.strictEqual(L({ phase: 'outgoing' }), 'OUTGOING')
assert.strictEqual(L({ phase: 'incoming' }), 'RINGING')
assert.strictEqual(L({ remoteJoined: false }), 'CONNECTING')
assert.strictEqual(L({}), 'ACTIVE')
assert.strictEqual(L({ onHold: true, reconnecting: true }), 'HOLD', 'hold wins')
assert.strictEqual(L({ resuming: true }), 'RESUMING')
assert.strictEqual(L({ reconnecting: true }), 'RECONNECTING')
assert.strictEqual(L({ phase: 'ended' }), 'ENDED')
assert.strictEqual(L({ phase: 'ended', error: 'x' }), 'FAILED')
assert.strictEqual(holdBanner(true, true), 'me')
assert.strictEqual(holdBanner(false, true), 'peer', 'the other phone shows the hold too')
ok('call lifecycle states (IDLE … FAILED) derived the same way on both phones')

const en = callStrings.en
assert.strictEqual(en['phone.title'], 'Phone Call In Progress')
assert.strictEqual(en['phone.body'], 'You are currently attending a normal phone call. Please end that call before starting an ExiWave call.')
assert.strictEqual(en['ok'], 'OK')
assert.strictEqual(en['hold.title'], 'Call On Hold')
assert.strictEqual(en['hold.body'], 'Your ExiWave call is on hold because you are attending another phone call.')
for (const lang of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(en) as (keyof typeof en)[]) assert.ok(callStrings[lang][k]?.trim(), `${lang} ${k}`)
for (const lang of ['en', 'te', 'ta', 'hi'] as const) for (const k of ['hold.peer', 'share.peerSharing', 'cap.theySpeak', 'cap.theySpeakHint', 'cap.peerLang'] as const) assert.ok(callStrings[lang][k].includes('{name}'), `${lang} ${k} names the person`)
ok('wording as asked; four languages')

// ── TC-127: caption languages ─────────────────────────────────────────────────────────────────────
const google = ['en-IN', 'en-US', 'hi-IN', 'te-IN', 'ta-IN']
assert.strictEqual(supportsLang(google, 'te'), true)
assert.strictEqual(supportsLang(google, 'hi'), true)
assert.strictEqual(supportsLang(['en-US'], 'te'), false, 'really missing → said so')
assert.strictEqual(supportsLang([], 'te'), null, 'phone can’t tell → try')
assert.strictEqual(supportsLang(null, 'te'), null)
assert.strictEqual(supportsLang(['te_IN'], 'te'), true, 'underscore locales')
ok('language support checked against the recogniser actually used (online + offline)')

assert.deepStrictEqual(sttPlan('en', ['en-US', 'en-IN'], 34), { locale: 'en-IN', continuous: true, punctuation: true }, 'English installed offline: continuous')
assert.deepStrictEqual(sttPlan('te', ['en-US'], 34), { locale: 'te-IN', continuous: false, punctuation: false }, 'Telugu online: classic mode, not the offline-only path that failed')
assert.deepStrictEqual(sttPlan('hi', null, 34), { locale: 'hi-IN', continuous: false, punctuation: false })
assert.deepStrictEqual(sttPlan('hi', ['hi-IN'], 34), { locale: 'hi-IN', continuous: true, punctuation: true }, 'Hindi installed offline: continuous')
assert.strictEqual(sttPlan('en', ['en-IN'], 32).continuous, false, 'Android 12: classic')
assert.strictEqual(sttPlan('en', ['en-IN'], 34, true).continuous, false, 'forced classic after a refusal')
for (const code of ['te', 'hi', 'ta', 'kn', 'ml']) assert.ok(!localeOf(code).startsWith('en'), `${code} never English`)
assert.strictEqual(localeOf('fr'), 'fr', 'unknown code: itself, not en-IN')
ok('recognition plan per language; never English in place of the chosen language')

assert.strictEqual(sttErrorAction('language-not-supported', true), 'classic', 'continuous refused → retry classic once')
assert.strictEqual(sttErrorAction('language-not-supported', false), 'unsupported', 'still refused → say so, stop')
assert.strictEqual(sttErrorAction('no-speech', false), 'ignore')
assert.strictEqual(sttErrorAction('client', true), 'ignore')
assert.strictEqual(sttErrorAction('audio-capture', true), 'count')
assert.strictEqual(sttErrorAction('network', false), 'count')
ok('recogniser errors: retry classic, then an honest "not available" — no silent loop')

// ── TC-126 → TC-342: the screen-capture patches (Android offers one app or the whole screen) ─────────────
// (the full set is checked in r1201-qa337.test.ts; here: the dialog patch on a fresh and on a TC-126-patched file)
{
  const { TC126_INTENT, ORIGINAL_INTENT } = require('../scripts/patch-native-deps.cjs') as { TC126_INTENT: string; ORIGINAL_INTENT: string }
  const p0 = patches[0]
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'exipatch-'))
  const target = path.join(tmp, p0.file)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  for (const start of [ORIGINAL_INTENT, TC126_INTENT]) {
    fs.writeFileSync(target, `class X { void a() { x(${start} } }`)
    assert.strictEqual(apply(tmp, p0), 'applied')
    const patched = fs.readFileSync(target, 'utf8')
    assert.ok(patched.includes(p0.marker) && patched.includes('mediaProjectionManager.createScreenCaptureIntent(), PERMISSION_REQUEST_CODE);'), 'Android\'s own choice: one app or the entire screen')
    assert.ok(!patched.includes('createConfigForDefaultDisplay'), 'no whole-screen-only restriction left')
    assert.strictEqual(apply(tmp, p0), 'already', 'idempotent')
  }
  fs.writeFileSync(target, 'class Changed {}')
  assert.strictEqual(apply(tmp, p0), 'changed', 'a library update warns instead of breaking npm install')
  assert.strictEqual(apply(path.join(tmp, 'nope'), p0), 'missing')
  assert.ok(fs.readFileSync(path.join(__dirname, '..', p0.file), 'utf8').includes(p0.marker), 'applied in this install')
}
ok('screen sharing: capture dialog patch applied (also over the TC-126 version), idempotent, safe on library changes')

console.log(`calls QA 30 Nov (TC-126..129): ${n} checks passed`)
