import assert from 'node:assert'
import { cropRect, clampOffset } from '../src/ui/cropMath'
import { matchesQuery } from '../src/shared/contactSearch'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// ---- square crop geometry (frame 300 px over a 4000×3000 landscape photo)
const g = { imageW: 4000, imageH: 3000, frame: 300 }
const c0 = cropRect(g, 1, 0, 0)
assert.deepStrictEqual(c0, { originX: 500, originY: 0, width: 3000, height: 3000 }); ok('centred, zoom 1: largest centred square')
const c2 = cropRect(g, 2, 0, 0)
assert.deepStrictEqual(c2, { originX: 1250, originY: 750, width: 1500, height: 1500 }); ok('zoom 2: half-size square, centred')
assert.deepStrictEqual(clampOffset(g, 1, 9999, 50), { tx: 50, ty: 0 }); ok('cannot drag past the edges (no empty borders)')
const left = cropRect(g, 1, 9999, 0)
assert.strictEqual(left.originX, 0); ok('dragged fully right → crop starts at the left edge')
const r = cropRect({ imageW: 1080, imageH: 1920, frame: 343 }, 3.7, -120, 200)
assert.ok(r.originX >= 0 && r.originY >= 0 && r.originX + r.width <= 1080 && r.originY + r.height <= 1920); ok('crop always inside the image')

// ---- contact search
assert.ok(matchesQuery('', 'Amma', '+919876543210')); ok('empty query shows everyone')
assert.ok(matchesQuery('ravi', 'Ravi Office', null)); ok('name, case-insensitive')
assert.ok(matchesQuery('jose', 'José', null)); ok('accent-insensitive')
assert.ok(matchesQuery('98765', 'X', '+919876543210')); ok('part of the number')
assert.ok(matchesQuery('098765 43210', 'X', '+919876543210')); ok('number with trunk 0 and spaces')
assert.ok(matchesQuery('+91 98765', 'X', '+919876543210')); ok('number with country code')
assert.ok(!matchesQuery('12', 'X', '+919876543210')); ok('1–2 digits never match numbers')
assert.ok(!matchesQuery('sita', 'Ravi', '+91 98765 43210')); ok('no match')
console.log(`fixes: ${n} checks passed`)
