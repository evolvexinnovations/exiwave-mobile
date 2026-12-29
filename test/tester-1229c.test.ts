import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'

// 29 Dec: tester rows 44 and 46.
const read = (p: string) => readFileSync(p, 'utf8')
const restore = read('src/app/restore.tsx'), backup = read('src/features/backup/backup.ts'), tones = read('src/features/chat/chatTones.ts')
const mod = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/ExiCallsModule.kt')

// row 44: the password field is only locked by a restore in progress; no automatic backup while Restore is open
assert.ok(restore.includes('autoFocus editable={!busy} />') && restore.includes('keyboardShouldPersistTaps="handled"'))
assert.ok(restore.includes('setRestoreScreenOpen(true); return () => setRestoreScreenOpen(false)'))
assert.ok(backup.includes('if (restoreScreenOpen || s.running || !(await hasBackupPassword(userId))) return'))
console.log('  ✓ row 44: backup password field can be typed in')

// row 46: in-app tones follow Silent / Vibrate mode
assert.ok(mod.includes('Function("ringerMode")') && mod.includes('RINGER_MODE_SILENT -> "silent"'))
assert.ok(tones.includes("if (mode === 'silent' || mode === 'vibrate') return"))
console.log('  ✓ row 46: no in-app tones in Silent mode')
console.log('tester-1229c: ok')
