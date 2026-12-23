import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { assessLink } from '../src/features/security/linkGuardian'

// 11 Dec phone security test: two findings fixed.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

const ip = assessLink('http://192.168.4.20/kyc-update')!
assert.equal(ip.risk, 'HIGH'); assert.equal(ip.recommendation, 'DO_NOT_OPEN'); assert.ok(ip.signals.includes('BAIT_WORDS'))
assert.equal(assessLink('http://10.0.0.5/')!.risk, 'HIGH', 'a bare IP without https')
assert.notEqual(assessLink('https://203.0.113.7/dashboard')!.risk, 'HIGH', 'https IP with no bait stays a caution')
assert.equal(assessLink('https://www.google.com')!.recommendation, 'OPEN')
assert.equal(assessLink('https://example.com/kyc-update')!.recommendation, 'OPEN', 'bait words in a normal site\'s path still mean nothing')
ok('bare-IP links: http or bait words in the address → High / Do not open; normal sites unaffected')

const host = read('src/features/security/SecurityHosts.tsx')
assert.ok(host.includes("useHiddenInRecents(hydrated && mode !== 'off')") && host.includes('ExiWake.setRecentsHidden(true)') && host.includes("preventScreenCaptureAsync('applock')"))
assert.ok(read('modules/exi-wake/android/src/main/java/com/evolvex/exiwave/wake/ExiWakeModule.kt').includes('a.setRecentsScreenshotEnabled(!hidden)'))
ok('App lock on → no preview in recent apps (Android 13+), FLAG_SECURE fallback on older phones')
console.log(`security-1211: ${n} checks passed`)
