import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// 30 Dec (owner): "Hey Exi" removed; Exi memory stays, but its screen only for people who have Exi.
let n = 0
const t = (name: string, f: () => void) => { f(); n++; console.log('ok', name) }
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

t('"Hey Exi" is not offered and stops listening', () => {
  const w = read('src/features/exi/wake.ts')
  assert.ok(w.includes('export const HEY_EXI_OFFERED = false'))
  assert.ok(w.includes('const want = HEY_EXI_OFFERED && useAppPrefs.getState().heyExi && !exiDeniedNow()'))
  assert.ok(read('src/features/exi/ui/MoreOptions.tsx').includes('{HEY_EXI_OFFERED && <OptionCard'))
  assert.ok(read('src/features/exi/SetupPanel.tsx').includes("{HEY_EXI_OFFERED && <CapRow cap={caps.heyExi}"))
})
t('Exi memory kept; its menu entry and screen only for people who have Exi', () => {
  assert.ok(read('src/features/moreMenu/moreMenu.ts').includes("{ id: 'memory', route: '/settings/memory'"))
  assert.ok(read('src/app/(tabs)/more.tsx').includes("MORE_MENU.filter((m) => exiOn || m.id !== 'memory')"))
  assert.ok(read('src/app/settings/memory.tsx').includes('if (denied) return <Redirect href="/(tabs)" />'))
})
console.log(`${n} checks passed`)
