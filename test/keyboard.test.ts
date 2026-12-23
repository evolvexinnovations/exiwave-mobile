import assert from 'node:assert'
import { keyboardOverlap } from '../src/ui/keyboardMath'

// container bottom 800, keyboard top 500 -> 300 px covered (edge-to-edge: window does not shrink)
assert.strictEqual(keyboardOverlap(800, 500), 300)
// window already resized: container ends at the keyboard top -> no extra padding (no double inset)
assert.strictEqual(keyboardOverlap(500, 500), 0)
assert.strictEqual(keyboardOverlap(480, 500), 0)
// fractional pixels round
assert.strictEqual(keyboardOverlap(800.6, 500), 301)
// garbage in -> 0
assert.strictEqual(keyboardOverlap(NaN, 500), 0)
assert.strictEqual(keyboardOverlap(800, Infinity), 0)
console.log('keyboard: 6 checks passed')
