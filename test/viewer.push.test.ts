import './setup'
import assert from 'node:assert'
import { viewerMimeType, openPlan, GRANT_READ_URI } from '../src/features/files/viewerModel'
import { pushFieldOf, pushTypeOf, isSilentWakeUp, bannerAlreadyShown, isRemoteMessagePush } from '../src/core/realtime/catchUpModel'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// ---- documents open in a viewer
assert.strictEqual(openPlan('android'), 'view-intent')
assert.strictEqual(openPlan('ios'), 'share-sheet')
assert.strictEqual(GRANT_READ_URI, 1)
ok('Android opens documents straight in a viewer app; iOS keeps the share sheet')
assert.strictEqual(viewerMimeType('application/pdf', 'bill.pdf'), 'application/pdf')
assert.strictEqual(viewerMimeType('application/octet-stream', 'Invoice.PDF'), 'application/pdf')
assert.strictEqual(viewerMimeType(undefined, 'sheet.xlsx'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
assert.strictEqual(viewerMimeType('', 'notes.txt'), 'text/plain')
assert.strictEqual(viewerMimeType(null, 'mystery.bin'), 'application/octet-stream')
assert.strictEqual(viewerMimeType('text/html; charset=utf-8', 'x.docx'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
ok('the viewer gets a specific type: the sender\'s, else one from the file name, never junk')

// ---- delivery ticks with the app closed: the silent wake-up push
const androidTask = { data: { dataString: JSON.stringify({ type: 'message.sync', envelopeId: 'e-1', shown: '1' }) } }
assert.strictEqual(pushTypeOf(androidTask), 'message.sync')
assert.strictEqual(pushFieldOf(androidTask, 'envelopeId'), 'e-1')
assert.strictEqual(pushFieldOf({ type: 'message.new', envelopeId: 'e-2' }, 'envelopeId'), 'e-2')
assert.strictEqual(pushFieldOf({ body: '{"envelopeId":"e-3"}' }, 'envelopeId'), 'e-3')
assert.strictEqual(pushFieldOf({ data: { x: 1 } }, 'envelopeId'), null)
assert.strictEqual(pushFieldOf(null, 'type'), null)
ok('the background task reads the type and envelope from every payload shape')
assert.ok(isSilentWakeUp('message.sync'))
assert.ok(!isSilentWakeUp('message.new'))
assert.ok(isRemoteMessagePush({ type: 'push' }, { type: 'message.sync' })) // the wake-up also triggers a catch-up when the app is open
ok('the wake-up never shows a banner of its own but still triggers a sync')
assert.ok(bannerAlreadyShown('message.new', null))
assert.ok(bannerAlreadyShown('message.sync', '1'))
assert.ok(!bannerAlreadyShown('message.sync', '0'))   // muted chat: the app may still alert for an @mention
assert.ok(!bannerAlreadyShown('message.sync', null))
assert.ok(!bannerAlreadyShown('call.incoming', '1'))
ok('no duplicate banner after the background sync; a muted chat\'s wake-up leaves the decision to the app')

console.log(`viewer + wake-up push: ${n} checks passed`)
