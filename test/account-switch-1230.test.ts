import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = (p: string) => readFileSync(p, 'utf8')

// 30 Dec (owner): switching to the other saved number goes straight into the app — no "Continue with phone" screen.
const store = read('src/core/auth/authStore.ts')
assert.ok(store.includes("'booting' | 'signedOut' | 'signedIn' | 'switching'") && store.includes("beginSwitch: (to) =>"), 'switching state')
const session = read('src/core/auth/session.ts')
assert.ok(session.includes("endLocalSession(null, true, label ?? null)"), 'switch ends the session in switching mode')
assert.ok(session.includes("if (switchTo !== undefined) useAuthStore.getState().beginSwitch(switchTo)\n  else useAuthStore.getState().signOutLocal(notice)"), 'no signedOut while switching')
// Add account still goes to the sign-in screen
assert.ok(session.includes("await prepareAddAccount(() => endLocalSession(null, true))"), 'add account unchanged')
// the layout only sends signedOut to the welcome screen; switching shows the overlay instead
const layout = read('src/app/_layout.tsx')
assert.ok(layout.includes("if (status === 'signedOut' && !inOnboarding) router.replace('/onboarding/welcome')") && layout.includes('<SwitchingOverlay />'), 'overlay, no welcome')
assert.ok(read('src/features/accounts/SwitchingOverlay.tsx').includes("if (status !== 'switching') return null"), 'overlay only while switching')
assert.ok(read('src/app/settings/accounts.tsx').includes('switchToAccount(a.userId, a.name || a.phone)'), 'shows who')
// background work waits instead of signing in mid-switch
for (const f of ['src/core/push/backgroundSync.ts', 'src/features/chat/notificationActions.ts', 'src/features/backup/backgroundTask.ts'])
  assert.ok(read(f).includes("status === 'switching'"), f)
assert.equal((read('src/core/i18n/extra/parity.ts').match(/'par\.acc\.switching':/g) ?? []).length, 4, '4 languages')
console.log('account-switch-1230 ok')
