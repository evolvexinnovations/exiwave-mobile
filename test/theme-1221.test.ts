import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { effectiveScheme, featureColors } from '../src/ui/themeModel'

// 21 Dec 2026 (owner): black + purple look. 23 Dec (owner): it stays the DEFAULT, but users may change it
// again "like before" (Classic, with Light / Dark / System) — those checks live in theme-1223.test.ts.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

{
  for (const m of ['system', 'light', 'dark', null] as const) for (const sys of ['light', 'dark', null] as const) {
    assert.strictEqual(effectiveScheme('neon', m, sys), 'dark')
    assert.strictEqual(effectiveScheme(null, m, sys), 'dark')
  }
  assert.strictEqual(new Set(Object.values(featureColors('neon'))).size, 1)
  ok('Black (default) is always dark with all-purple icons')
}
{
  const theme = read('src/ui/theme.ts')
  assert.match(theme, /bg: '#000000'/)
  assert.match(theme, /glassBorder: 'rgba\(139,92,246,0\.42\)'/)
  ok('Black palette: black canvas, indigo-black cards with a violet glow outline')
}
{
  const layout = read('src/app/(tabs)/_layout.tsx')
  assert.match(layout, /const color = focused \? BRAND\.purple : t\.colors\.textMuted/)
  assert.match(layout, /focused && \{ backgroundColor: t\.colors\.accentSoft, borderWidth: 1, borderColor: t\.colors\.glassBorder, shadowColor: BRAND\.violet/)
  const comp = read('src/ui/components.tsx')
  assert.match(comp, /variant === 'gradient' \|\| \(variant === 'primary' && !color\)/)
  ok('bottom bar: selected tab in a glowing violet pill; main buttons are glowing gradient pills')
}
console.log(`\ntheme-1221: ${n} checks passed`)
