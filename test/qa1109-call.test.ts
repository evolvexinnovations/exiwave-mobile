import assert from 'node:assert'
import {
  cameraAttempts, p2pMediaAttempts, peerPresentAfterJoin, shouldRetryJoin, retryRingingReport, alertingFromPoll,
  RINGING_RETRY_MS, ALERT_POLL_FIRST_MS, ALERT_POLL_EVERY_MS, ALERT_POLL_MAX
} from '../src/features/calls/callConnectModel'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// ---- 20: video calls connect even when the camera is slow or fails
assert.ok(peerPresentAfterJoin(1))
assert.ok(!peerPresentAfterJoin(0))
ok('the phone that joins second counts the other person as joined as soon as the room connects')
const cam = cameraAttempts()
assert.deepStrictEqual(cam[0], { resolution: 'h720', simulcast: true })
assert.deepStrictEqual(cam[cam.length - 1], { resolution: 'h360', simulcast: false })
ok('the camera is tried at 720p with simulcast first, then a plain 360p layer')
assert.deepStrictEqual(p2pMediaAttempts('VIDEO').map((a) => a.video === false ? false : true), [true, true, false]) // 18 Dec: 720p first, then the default camera
assert.deepStrictEqual(p2pMediaAttempts('AUDIO').map((a) => a.video), [false])
assert.ok(p2pMediaAttempts('VIDEO').every((a) => a.audio))
ok('a P2P video call falls back to voice when the camera cannot open; voice calls never ask for it')
assert.ok(shouldRetryJoin(0, 'active', true))
assert.ok(shouldRetryJoin(0, 'outgoing', true))
assert.ok(!shouldRetryJoin(1, 'active', true))
assert.ok(!shouldRetryJoin(0, 'ended', true))
assert.ok(!shouldRetryJoin(0, 'active', false))
ok('joining the call room is retried once, only while that call is still up')

// ---- 50: "Calling…" → "Ringing"
assert.ok(retryRingingReport(null))
assert.ok(retryRingingReport(503))
assert.ok(retryRingingReport(429))
assert.ok(!retryRingingReport(404))
assert.ok(!retryRingingReport(409))
assert.ok(RINGING_RETRY_MS.length >= 1)
ok('the callee retries its "ringing" report on network/server errors, not when the call is gone')
assert.ok(alertingFromPoll({ phase: 'outgoing', alerting: false, sameCall: true, alertedAt: '2026-11-09T10:00:00Z' }))
assert.ok(!alertingFromPoll({ phase: 'outgoing', alerting: false, sameCall: true, alertedAt: null }))
assert.ok(!alertingFromPoll({ phase: 'outgoing', alerting: true, sameCall: true, alertedAt: '2026-11-09T10:00:00Z' }))
assert.ok(!alertingFromPoll({ phase: 'active', alerting: false, sameCall: true, alertedAt: '2026-11-09T10:00:00Z' }))
assert.ok(!alertingFromPoll({ phase: 'outgoing', alerting: false, sameCall: false, alertedAt: '2026-11-09T10:00:00Z' }))
ok('the caller switches to "Ringing" from a poll when the server says a callee device is ringing')
assert.ok(ALERT_POLL_FIRST_MS + ALERT_POLL_EVERY_MS * (ALERT_POLL_MAX - 1) >= 30_000)
ok('the caller keeps polling for most of the 45 s ring window, not just once')

console.log(`\nqa1109-call: ${n} checks passed`)
