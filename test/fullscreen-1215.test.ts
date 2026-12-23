import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

// 15 Dec (owner): no "Make secure audio calls" banner on Calls; Games and Exi are full screen (no bottom bar, no footer) with a back arrow to Home.
const src = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8')
const calls = src('app/(tabs)/calls.tsx')
assert.ok(!calls.includes('ui.callsPromoTitle'), 'calls banner removed')
const layout = src('app/(tabs)/_layout.tsx')
assert.match(layout, /if \(current === 'games' \|\| current === 'exi'\) return null/, 'bar + footer hidden on games/exi')
for (const f of ['app/(tabs)/games.tsx', 'app/(tabs)/exi.tsx']) {
  const s = src(f)
  assert.match(s, /edges=\{\['top', 'bottom'\]\}/, `${f}: bottom safe area`)
  assert.match(s, /setTab\('home'\); router\.navigate\('\/' as never\)/, `${f}: back to Home`)
}
console.log('fullscreen-1215: ok')
