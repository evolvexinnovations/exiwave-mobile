import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// 30 Dec (owner): "when i sign out one account but you have 2 accounts it should not show login page it should show
// another account". accounts.ts pulls native modules, so the pure helper is read as text.
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const acc = read('src/core/auth/accounts.ts')
const body = acc.slice(acc.indexOf('export function otherAccount'), acc.indexOf('/** Called after every successful sign-in'))
// eslint-disable-next-line no-new-func
const otherAccount = new Function(`${body.replace('export function', 'function').replace(/\(list: SavedAccount\[\], currentUserId: string \| null \| undefined\): SavedAccount \| null/, '(list, currentUserId)')}; return otherAccount`)() as (l: { userId: string }[], c: string | null) => { userId: string } | null

let n = 0
const t = (name: string, f: () => void) => { f(); n++; console.log('ok', name) }
const list = [{ userId: 'u-va', phone: '+919908738530', name: 'Vasantha' }, { userId: 'u-ne', phone: '+919392373284', name: 'Neetha' }]

t('signing out of Neetha opens Vasantha (and the other way round)', () => {
  assert.equal(otherAccount(list, 'u-ne')?.userId, 'u-va')
  assert.equal(otherAccount(list, 'u-va')?.userId, 'u-ne')
})
t('only one account → nobody to open (sign-in screen as before)', () => {
  assert.equal(otherAccount([list[1]], 'u-ne'), null)
  assert.equal(otherAccount([], 'u-ne'), null)
})
t('logout switches to the other account without passing through the sign-in screen', () => {
  const s = read('src/core/auth/session.ts')
  const lo = s.slice(s.indexOf('export async function logout'), s.indexOf('async function endLocalSession'))
  assert.match(lo, /otherAccount\(await listAccounts\(\)/)
  assert.match(lo, /switchAccount\(other\.userId, \(\) => endLocalSession\(null, false, label\), bootstrapSession\)/)
  assert.ok(lo.indexOf('switchAccount(') < lo.lastIndexOf('await endLocalSession(null)'), 'the plain sign-out stays for one account')
})
t('the signed-out account is still forgotten (switching=false) and its chats come back if it signs in again', () => {
  const s = read('src/core/auth/session.ts')
  assert.ok(s.includes("if (!switching) { const uid = useAuthStore.getState().userId; if (uid) await forgetAccount(uid)"))
  assert.ok(s.includes("if (owner === '') await restoreParkedData(userId)"))
})
t('Settings → Sign out lands on Home of the other account', () => {
  assert.ok(read('src/app/(tabs)/more.tsx').includes("void logout().then(() => { if (useAuthStore.getState().status === 'signedIn') router.replace('/(tabs)') })"))
})
console.log(`${n} checks passed`)
