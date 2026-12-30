import './setup'
import assert from 'node:assert/strict'
import { requirements } from '../src/features/channels/channelPlan'

// 30 Dec (owner): "remove constraint and set to minimum 2 for now for testing".
const base = { followers: 2, minFollowers: 2, hasName: true, hasDescription: false, hasLogo: false, hasBanner: false, noRecentViolations: true, eligible: true }
const now = requirements({ ...base, profileRequired: false })
assert.deepEqual(now.map((r) => r.key), ['followers', 'violations'], 'no profile row when it is not required')
assert.ok(now.every((r) => r.ok), '2 followers meets the minimum of 2')
assert.deepEqual(requirements(base).map((r) => r.key), ['profile', 'followers', 'violations'], 'an older server still shows the profile row')
assert.equal(requirements({ ...base, followers: 1, profileRequired: false })[0].ok, false)
console.log('ok channel verify min 2 (4 checks)')
