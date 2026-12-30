import './setup'
import assert from 'node:assert'
import { ApiError, UserFacingError, errorMessage, toApiError } from '../src/shared/errors'
import { firebaseError, firebaseErrorMessage, FIREBASE_FALLBACK_CODES } from '../src/core/auth/firebaseErrors'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// Repeated sign-in attempts: Google's "too many requests" must reach the person, not "Something went wrong".
{
  const fb = firebaseError({ code: 'auth/too-many-requests', message: '[auth/too-many-requests] blocked' })
  assert.ok(fb instanceof UserFacingError)
  assert.strictEqual(fb.code, 'auth/too-many-requests')
  assert.strictEqual(errorMessage(fb), firebaseErrorMessage({ code: 'auth/too-many-requests' }))
  assert.notStrictEqual(errorMessage(fb), errorMessage(new Error('x')))
  ok('Firebase throttling message is shown as is')
}
{
  assert.ok((FIREBASE_FALLBACK_CODES as readonly string[]).includes('auth/too-many-requests'))
  assert.ok((FIREBASE_FALLBACK_CODES as readonly string[]).includes('auth/quota-exceeded'))
  assert.ok(!(FIREBASE_FALLBACK_CODES as readonly string[]).includes('auth/invalid-phone-number'))
  ok('throttling / quota fall back to ExiWave\'s own code; a wrong number does not')
}
{
  const fb = firebaseError({ code: 'auth/invalid-verification-code' })
  assert.strictEqual(toApiError(fb), fb)
  const api = new ApiError('Please wait 27 seconds before requesting another code.', 'RATE_LIMITED', 'TOO_MANY_ATTEMPTS', 429, 'abc123')
  assert.strictEqual(toApiError(api), api)
  ok('already-explained errors pass through toApiError unchanged')
}
{
  const server = toApiError({ response: { status: 500, data: { success: false, errorCode: 'INTERNAL_ERROR', message: 'stack trace', reference: 'ref42' } } })
  const msg = errorMessage(server)
  assert.ok(msg.endsWith('(ref ref42)'), msg)
  assert.ok(!msg.includes('stack trace'))
  const limited = toApiError({ response: { status: 429, data: { success: false, errorCode: 'TOO_MANY_ATTEMPTS', message: 'Please wait 27 seconds before requesting another code.', reference: 'r1' } } })
  assert.strictEqual(errorMessage(limited), 'Please wait 27 seconds before requesting another code.')
  ok('server failures show a reference; rate limits show the server\'s wait message')
}
{
  assert.strictEqual(errorMessage(new Error('internal detail')), errorMessage(undefined))
  assert.strictEqual(errorMessage(new Error('internal detail'), 'Fallback'), 'Fallback')
  ok('unknown errors never leak their technical text')
}
console.log(`login errors: ${n} checks passed`)
{
  const gone = toApiError({ response: { status: 410, data: { success: false, errorCode: 'GONE', message: 'This feature has been retired.' } } })
  assert.ok(gone instanceof ApiError && gone.kind === 'NOT_FOUND')
  assert.strictEqual(errorMessage(gone), 'This feature has been retired.')
  console.log('  ✓ GONE / 410 reads as "not found", not "Something went wrong"')
}
