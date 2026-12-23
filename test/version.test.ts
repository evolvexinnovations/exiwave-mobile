import assert from 'node:assert'
import { updatedLabel, baseVersion, versionLine } from '../src/core/version/versionLabel'

const iso = new Date(2026, 10, 16, 15, 43).toISOString() // local time 16 Nov 2026 15:43
assert.strictEqual(updatedLabel(iso), '16 Nov 2026, 3:43 PM')
assert.strictEqual(updatedLabel(new Date(2026, 0, 2, 0, 5).toISOString()), '2 Jan 2026, 12:05 AM')
assert.strictEqual(updatedLabel(''), ''); assert.strictEqual(updatedLabel('nope'), '')
console.log('  ✓ the update date reads like "16 Nov 2026, 3:43 PM" in the phone\'s time')
assert.strictEqual(baseVersion('1.1.0 (2026-11-16 15:43)'), '1.1.0')
assert.strictEqual(baseVersion(undefined), '1.0.0')
assert.strictEqual(versionLine('1.1.0 (2026-11-16 15:43)', iso), 'ExiWave 1.1.0 · Updated 16 Nov 2026, 3:43 PM')
assert.strictEqual(versionLine('1.1.0', ''), 'ExiWave 1.1.0')
console.log('  ✓ Settings and sign-in show "ExiWave 1.1.0 · Updated <date>"')
console.log('version: 2 checks passed')
