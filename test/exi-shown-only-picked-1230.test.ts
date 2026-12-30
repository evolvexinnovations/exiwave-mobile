import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { exiShown, exiDenied } from '../src/features/exi/exiAccessModel'

// 30 Dec (owner): Exi only for the people picked at random (about 1 in 200) and the owner's numbers.
let n = 0
const t = (name: string, f: () => void) => { f(); n++; console.log('ok', name) }
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

t('shown only once the server said yes; an older server (no answer field) keeps it', () => {
  assert.equal(exiShown({ available: true }), true)
  assert.equal(exiShown({ available: false }), false)
  assert.equal(exiShown(undefined), false)          // still loading: not shown
  assert.equal(exiShown({}), true)                  // older server
})
t('"Hey Exi" stops only on a clear no', () => {
  assert.equal(exiDenied({ available: false }), true)
  assert.equal(exiDenied(undefined), false)
  assert.equal(exiDenied({ available: true }), false)
})
t('every way into Exi checks it', () => {
  assert.ok(read('src/app/(tabs)/index.tsx').includes('{exiOn && ('))
  const exi = read('src/app/(tabs)/exi.tsx')
  assert.ok(exi.includes('if (denied) return <Redirect href="/(tabs)" />'))
  assert.ok(read('src/app/viewer.tsx').includes(".filter((k) => exiOn || k !== 'exi')"))
  assert.ok(read('src/features/exi/panel/ExiPanelHost.tsx').includes('return shown ? <ExiPanelHostInner /> : null'))
  assert.ok(read('src/features/exi/wake.ts').includes('useAppPrefs.getState().heyExi && !exiDeniedNow()'))
})
console.log(`${n} checks passed`)
