import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const r = (p: string) => readFileSync(p, 'utf8')
const tick = r('src/features/business/categoryTick.tsx')
assert.ok(tick.includes('<VerifiedBadge'), 'business tick is the blue seal')
assert.ok(!/#16a34a|success/.test(tick), 'no green in the business tick')
assert.ok(!r('src/app/(tabs)/index.tsx').includes("color={t.colors.success} accessibilityLabel={biz('biz.verified')}"), 'home business row uses blue')
assert.ok(!r('src/app/businesses.tsx').includes('tickColorOf'), 'category label not coloured')
console.log('blue-tick-1229 ok')
