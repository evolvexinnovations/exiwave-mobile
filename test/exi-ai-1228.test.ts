// 28 Dec (owner's AI spec): "8/20 used" and the daily-limit state on the Exi screens; at most 10 earlier messages sent.
import './setup'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { exiUsageOf } from '../src/features/exi/exiAllowanceModel'
import { t28Strings } from '../src/core/i18n/extra/tester1228'

const read = (p: string) => readFileSync(p, 'utf8')

assert.deepEqual(exiUsageOf({ limit: 20, used: 8, remaining: 12 }), { kind: 'count', used: 8, limit: 20 })
assert.deepEqual(exiUsageOf({ limit: 20, used: 20, remaining: 0 }), { kind: 'reached', limit: 20 })
assert.deepEqual(exiUsageOf({ limit: 20, used: 25, remaining: 0 }), { kind: 'reached', limit: 20 })
assert.deepEqual(exiUsageOf({ limit: 0, used: 0, remaining: 0 }), { kind: 'none' }, 'no limit: nothing shown')
assert.deepEqual(exiUsageOf(null), { kind: 'none' })
assert.equal(t28Strings.en['t28.exi.usage'].replace('{used}', '8').replace('{limit}', '20'), '8/20 today')
for (const l of ['en', 'te', 'ta', 'hi'] as const) {
  assert.ok(t28Strings[l]['t28.exi.usage'].includes('{used}/{limit}'), l)
  assert.ok(t28Strings[l]['t28.exi.reached'].includes('{limit}'), l)
}

assert.ok(read('src/modules/assistant.ts').includes("apiGet<{ available?: boolean; questions: { limit: number; used: number; remaining: number } | null"), 'allowances API')
const tab = read('src/app/(tabs)/exi.tsx')
assert.ok(tab.includes("usage={exiUsage.label ? { label: exiUsage.label, reached: exiUsage.usage.kind === 'reached' } : null}"), 'Exi tab shows usage')
assert.ok(tab.includes('refreshAllowance() // 28 Dec'), 'Exi tab refreshes it after each answer')
const panel = read('src/features/exi/panel/ExiPanelHost.tsx')
assert.ok(panel.includes('{`· ${exiUsage.label}`}') && panel.includes('refreshAllowance()'), 'voice panel shows usage')
assert.ok(read('src/features/exi/ui/ExiTopBar.tsx').includes("usage.reached ? '#F59E0B'"), 'limit reached shown in amber')
// at most 10 earlier messages go to the AI (the server rejects more)
assert.ok(read('src/modules/assistant.ts').includes('history: (history ?? []).slice(-10)'))
assert.ok(panel.includes('history.current.slice(-10)'))
console.log('ok exi-ai-1228')
