import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'

// 29 Dec: crash reports 1.1.29 (vivo V2510, Android 16, 18:33 and 18:34) in Quiet hours & DND —
// "addViewAt: failed to insert view … The specified child already has a parent". Source checks only; the phone test
// is separate.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

const ch = read('src/app/privacy/[channel].tsx')
const qh = read('src/app/privacy/quiet-hours.tsx')
const rows = read('src/features/privacy/privacyRows.tsx')

// 1. The picker list stays as it is while the sheet closes (it was emptied on the first closing frame).
assert.ok(!ch.includes('if (!visible) frozen.current = null'), 'old emptying code gone')
assert.ok(ch.includes('if (visible !== shownFor) { setShownFor(visible); if (visible) setList(contacts.filter((c) => !exclude.includes(c.userId))) }'))
ok('contact picker keeps its list while the sheet slides away; fresh list on the next open')

// 2. Adding a person waits until the sheet has finished closing before the screen behind it changes.
assert.ok(ch.includes('export function afterSheetClosed(ms = 450)'))
assert.ok(/setPicker\(false\)[^\n]*\n\s+await afterSheetClosed\(\)/.test(qh))
assert.ok(/setPicker\(false\)\n\s+await afterSheetClosed\(\)/.test(ch))
ok('Quiet hours exceptions and Who can call / message wait for the sheet to close')

// 3. Save settles the screen first, then goes back on the next frame, then refetches.
assert.ok(qh.includes("done = true\n      setSaving(false)\n      requestAnimationFrame(() => { router.back(); void qc.invalidateQueries({ queryKey: ['policy'] }) })"))
assert.ok(qh.includes('} finally { if (!done) setSaving(false) }'))
ok('Save: no state change on a screen that is being closed')

// 4. The Privacy row that opens Quiet hours stays one real view while pressed.
assert.ok(rows.includes('<Pressable collapsable={false} onPress={() => router.push(r.route as never)}'))
ok('Privacy rows keep one real view while pressed')

console.log(`quiet-hours-crash-1229: ${n} checks passed`)
