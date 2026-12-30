import assert from 'node:assert'
import { buildUpiUri, toPayee, validAmount } from '../src/features/payments/upi'

// dummy data only
assert.strictEqual(toPayee('test.user@okaxis'), 'test.user@okaxis')
assert.strictEqual(toPayee('98765 43210'), '9876543210@upi')
assert.strictEqual(toPayee('+91 98765 43210'), '9876543210@upi')
assert.strictEqual(toPayee('abc'), null)
assert.ok(validAmount('1') && validAmount('10.50') && validAmount(''))
assert.ok(!validAmount('1.234') && !validAmount('-1') && !validAmount('1,000'))
const u = buildUpiUri({ pa: 'test.user@okaxis', pn: 'Test User', am: '1', tn: 'Lunch & tea' })
assert.strictEqual(u, 'upi://pay?pa=test.user@okaxis&pn=Test%20User&cu=INR&am=1&tn=Lunch%20%26%20tea')
assert.ok(!/[ +]/.test(u), 'no raw spaces or plus signs')
assert.ok(!/[?&](tr|mc|url)=/.test(u), 'no merchant-only fields')
assert.strictEqual(buildUpiUri({ pa: 'a.b@ybl' }, 'phonepe://pay?'), 'phonepe://pay?pa=a.b@ybl&pn=a.b&cu=INR')
console.log('upi: 11 checks passed')
console.log('sample link →', u)
