import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
// 30 Dec (owner): turning two-step verification off - "the verify button is hiding behind the keyboard".
const s = readFileSync(new URL('../src/app/settings/two-step.tsx', import.meta.url), 'utf8')
const off = s.slice(s.indexOf(") : mode === 'off' ? ("), s.indexOf(") : mode !== 'idle' ? ("))
const pin = off.indexOf('<PinInput'), verify = off.indexOf("primary(u('u22.2sv.verify'), () => void offWithPin()")
assert.ok(pin > 0 && verify > pin, 'Verify comes right after the PIN')
assert.ok(!off.includes("<View style={{ flex: 1 }} />"), 'no spacer pushing Verify to the bottom (under the keyboard)')
assert.ok(off.indexOf("lk('lk.2sv.forgot')") > verify, 'Forgot PIN sits under Verify')
console.log('ok two-step off: Verify above the keyboard (3 checks)')
