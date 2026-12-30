// 23 Dec (owner mockup screens 5–6): paid channel verification in the app (payment opens ExiWave Web).
import './setup'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { payUrl, rupees, requirements, planAction, cpTranslate } from '../src/features/channels/channelPlan'
import type { ChannelPlanOverview } from '../src/modules/round5'

const ID = '0b6f2c1e-8f1a-4c2b-9d3e-1a2b3c4d5e6f'
assert.equal(payUrl(ID, 'YEARLY'), `https://web.exiwave.org/#/channel/${ID}/pay-yearly`)
assert.equal(payUrl(ID, 'MONTHLY'), `https://web.exiwave.org/#/channel/${ID}/pay-monthly`)
assert.equal(rupees(49_900), '₹499')
assert.equal(rupees(499_900), '₹4,999')

const base: ChannelPlanOverview = { channelId: ID, channelName: 'Evolve X', verified: false, plan: null, verifiedUntil: null,
  plans: [{ id: 'MONTHLY', amountPaise: 49_900, currency: 'INR', period: 'P30D', savePercent: null }, { id: 'YEARLY', amountPaise: 499_900, currency: 'INR', period: 'P365D', savePercent: 17 }],
  eligibility: { followers: 1500, minFollowers: 1000, hasName: true, hasDescription: true, hasLogo: false, hasBanner: true, noRecentViolations: true, eligible: false },
  latest: null, paymentsEnabled: true, isOwner: true, canRenew: false }
const r = requirements(base.eligibility)
assert.deepEqual(r.map((x) => x.ok), [false, true, true])
assert.deepEqual(r[0].missing, ['logo'])
assert.equal(planAction(base), 'notEligible')
assert.equal(planAction({ ...base, eligibility: { ...base.eligibility, hasLogo: true, eligible: true } }), 'choose')
assert.equal(planAction({ ...base, isOwner: false }), 'notOwner')
assert.equal(planAction({ ...base, latest: { requestId: 'r', plan: 'YEARLY', status: 'PENDING', paidAt: null, reviewNote: null } }), 'pending')
assert.equal(planAction({ ...base, paymentsEnabled: false }), 'unavailable')
assert.equal(planAction({ ...base, verified: true, canRenew: true }), 'renew')
assert.equal(planAction({ ...base, verified: true, canRenew: false }), 'none')

for (const l of ['en', 'te', 'ta', 'hi']) { assert.ok(cpTranslate(l, 'cp.pay').length > 3); assert.ok(cpTranslate(l, 'cp.save', { n: 17 }).includes('17')) }
assert.equal(cpTranslate('en', 'cp.followers', { min: '1,000' }), 'Maintain active followers (min. 1,000)')

const info = readFileSync('src/app/channel-info.tsx', 'utf8')
assert.ok(info.includes('/channel-admin/get-verified?id='), 'Verification row opens Get Verified')
const gv = readFileSync('src/app/channel-admin/get-verified.tsx', 'utf8')
assert.ok(gv.includes("'/channel-admin/verification-plan?id=") || gv.includes('/channel-admin/verification-plan?id='))
assert.ok(gv.includes('/channel-admin/verification?id='), 'the existing free request stays reachable')
const vp = readFileSync('src/app/channel-admin/verification-plan.tsx', 'utf8')
assert.ok(vp.includes('WebBrowser.openBrowserAsync(url)') && vp.includes('payUrl(id!, plan)'), 'Proceed to Pay opens ExiWave Web')
assert.ok(!vp.includes('react-native-razorpay'), 'no in-app card payment')
console.log('owner-1223-plan: ok')
assert.ok(readFileSync('src/app/admin/channel-verification.tsx', 'utf8').includes("'cp.paidTag'"), 'reviewers see paid requests')
