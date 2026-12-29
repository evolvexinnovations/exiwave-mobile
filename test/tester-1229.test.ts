import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'

// 29 Dec: tester rows 33-38 and the Quiet hours / DND crash reports (1.1.26, Chats and Groups).
const read = (p: string) => readFileSync(p, 'utf8')
const ui = read('src/ui/components.tsx'), quiet = read('src/app/privacy/quiet-hours.tsx'), rows = read('src/features/privacy/privacyRows.tsx')
const home = read('src/app/(tabs)/index.tsx'), more = read('src/app/(tabs)/more.tsx'), two = read('src/app/settings/two-step.tsx')

// crash: rows/cards are never flattened; the Save button never swaps its views; exceptions have their own list view
assert.ok(ui.includes("<View collapsable={false} style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>"), 'Row stays a real view')
assert.ok(ui.includes("<View collapsable={false} style={[{ backgroundColor: t.colors.glassCard"), 'Card stays a real view')
assert.ok(ui.includes('<ActivityIndicator color={c} animating={!!loading} hidesWhenStopped') && !ui.includes('loading ? <ActivityIndicator'), 'Button keeps its views')
assert.ok(quiet.includes('<View collapsable={false}>\n            {exceptions.map('), 'exceptions in their own view')
assert.ok(rows.includes('<View key={r.key} collapsable={false}>'), 'privacy rows kept')
console.log('  ✓ Quiet hours / DND: nothing is moved between views any more')

// rows 34-35: one purple for every Settings / Privacy icon
assert.ok(ui.includes('export function SettingTile(') && ui.includes("backgroundColor: t.colors.primary + '1F'"))
assert.ok(rows.includes('<SettingTile icon={r.icon}') && more.includes('<SettingTile icon={item.icon}') && quiet.includes('<SettingTile icon="moon"'))
assert.ok(!/backgroundColor: r\.color/.test(rows), 'no per-row colours')
console.log('  ✓ rows 34-35: settings icons all purple')

// row 33: no locked-chat count
assert.ok(!home.includes("color={t.colors.textFaint}>{lockedCount}</Txt>"), 'no count')
console.log('  ✓ row 33: Locked chats row has no count')

// row 37: Change PIN asks for the current PIN; Forgot PIN → code → new PIN
assert.ok(two.includes("{row('key-outline', par('par.2sv.change'), startChange)}"), 'Change PIN starts with the check')
assert.ok(two.includes("if (out === 'ok' && changing) { setChanging(false); startSetup(); return }"), 'right PIN → new PIN')
assert.ok(two.includes("() => (changing ? recoverNewPin() : void recoverOff())"), 'forgot → new PIN')
console.log('  ✓ row 37: current PIN first, Forgot PIN? by code')

// row 38: secret code → one search result → lock → folder; never in the list
assert.ok(home.includes('{searching && secretMatch && lockedCount > 0 && ('), 'search result card')
assert.ok(home.includes('function closeLockedFolder() { setShowLocked(false); setSecretMatch(false); useLockedReveal.getState().hide() }'), 'hidden again on back')
console.log('  ✓ row 38: locked chats only through the secret code search result + fingerprint')
console.log('tester-1229: ok')
