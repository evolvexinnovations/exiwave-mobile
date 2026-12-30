import assert from 'node:assert'
import { toE164 } from '../src/shared/phone'
import { COUNTRIES, composeE164, countryByIso, countryOfE164, flagOf, plausible } from '../src/shared/countries'

let passed = 0
const ok = (n: string) => { passed++; console.log('  ✓', n) }
const IN = countryByIso('IN')!, US = countryByIso('US')!

// toE164
assert.strictEqual(toE164('98765 43210', '91'), '+919876543210'); ok('10-digit national gets default cc')
assert.strictEqual(toE164('09876543210', '91'), '+919876543210'); ok('trunk zero dropped')
assert.strictEqual(toE164('+91 98765-43210'), '+919876543210'); ok('+ number kept, punctuation stripped')
assert.strictEqual(toE164('919876543210', '91'), '+919876543210'); ok('12 digits already carry cc')
assert.strictEqual(toE164('0091 9876543210', '1'), '+919876543210'); ok('00 international prefix')
assert.strictEqual(toE164('5551234', '65'), '+655551234'); ok('7-digit short national')
assert.strictEqual(toE164('', '91'), null); assert.strictEqual(toE164(null, '91'), null); assert.strictEqual(toE164('abc', '91'), null); ok('empty/garbage → null')
assert.strictEqual(toE164('+123', '91'), null); assert.strictEqual(toE164('+1234567890123456', '91'), null); ok('+ length bounds')
assert.strictEqual(toE164('123456', '91'), null); assert.strictEqual(toE164('1234567890123456', '91'), null); ok('too short / too long → null')

// countries
assert.strictEqual(flagOf('in'), '🇮🇳'); ok('flagOf')
assert.strictEqual(countryByIso('in')?.dial, '91'); assert.strictEqual(countryByIso(null), undefined); assert.strictEqual(countryByIso('ZZ'), undefined); ok('countryByIso')
assert.strictEqual(countryOfE164('+919876543210')?.iso, 'IN'); ok('prefix → IN')
assert.strictEqual(countryOfE164('+97150123456')?.iso, 'AE'); ok('longest prefix wins (971 over 9..)')
assert.strictEqual(new Set(COUNTRIES.map((c) => c.iso)).size, COUNTRIES.length); ok('ISO codes unique')
for (const c of COUNTRIES) assert.ok(/^\d{1,4}$/.test(c.dial) && c.iso.length === 2, c.iso); ok('dial codes numeric')

// composeE164
assert.strictEqual(composeE164(IN, '98765 43210'), '+919876543210'); ok('compose basic')
assert.strictEqual(composeE164(IN, '098765 43210'), '+919876543210'); ok('compose drops trunk zero')
assert.strictEqual(composeE164(IN, '+44 20 7946 0958'), '+442079460958'); ok('explicit + overrides country')
assert.strictEqual(composeE164(IN, '919876543210'), '+919876543210'); ok('repeated cc stripped')
assert.strictEqual(composeE164(IN, ''), ''); ok('empty → empty')
// REGRESSION: an Indian mobile whose first digits happen to be "91" must not lose them.
assert.strictEqual(composeE164(IN, '9123456789'), '+919123456789'); ok('national number starting with 91 preserved')
assert.strictEqual(composeE164(US, '2125551234'), '+12125551234'); ok('US compose')

// plausible
assert.ok(plausible(IN, '+919876543210')); assert.ok(!plausible(IN, '+91987654321')); assert.ok(!plausible(IN, '+9198765432100')); ok('plausible lengths')

console.log(`phone/countries: ${passed} checks passed`)

// libphonenumber-backed normalisation (calls: caller ↔ address-book matching)
import { samePhone } from '../src/shared/phone'
assert.strictEqual(toE164('020 7946 0018', '44'), '+442079460018'); ok('UK national with trunk 0')
assert.strictEqual(toE164('0812-3456-7890', '62'), '+6281234567890'); ok('Indonesian 12-digit national (heuristic got this wrong)')
assert.strictEqual(toE164('(415) 555-2671', '1'), '+14155552671'); ok('US formatted')
assert.strictEqual(toE164('00 44 20 7946 0018', '91'), '+442079460018'); ok('00 prefix from India')
assert.ok(samePhone('+91 98765 43210', '098765 43210', '91')); ok('same subscriber, different formats')
assert.ok(!samePhone('+919876543210', '+919876543211', '91')); ok('different numbers')
assert.ok(!samePhone('43210', '+919876543210', '91')); ok('no partial-suffix matching')
