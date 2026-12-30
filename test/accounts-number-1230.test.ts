import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// 30 Dec (owner screenshot, Settings → Accounts): after Change number the list still showed the old number.
// Pure list logic is copied by import below; accounts.ts pulls native modules, so it is read as text for wiring checks.
const src = readFileSync(new URL('../src/core/auth/accounts.ts', import.meta.url), 'utf8')
const fn = src.slice(src.indexOf('export function withAccountInfo'), src.indexOf('export async function updateAccountInfo'))
  .replace('export function', 'function').replace(/: SavedAccount\[\] \| null/, '').replace(/\(list: SavedAccount\[\], userId: string, info: \{ name\?: string; phone\?: string \}\)/, '(list, userId, info)')
// eslint-disable-next-line no-new-func
const withAccountInfo = new Function(`${fn}; return withAccountInfo`)() as (l: { userId: string; phone: string; name: string }[], id: string, i: { name?: string; phone?: string }) => { userId: string; phone: string; name: string }[] | null

let n = 0
const t = (name: string, f: () => void) => { f(); n++; console.log('ok', name) }
const list = [{ userId: 'u-va', phone: '+919908738530', name: 'Vasantha' }, { userId: 'u-ne', phone: '+919392373284', name: 'Neetha' }]

t('the new number replaces the old one for that account only', () => {
  const got = withAccountInfo(list, 'u-ne', { phone: '+919000000001' })!
  assert.equal(got[1].phone, '+919000000001')
  assert.equal(got[1].name, 'Neetha')
  assert.deepEqual(got[0], list[0])
})
t('nothing changed → no write', () => {
  assert.equal(withAccountInfo(list, 'u-ne', { phone: '+919392373284', name: 'Neetha' }), null)
  assert.equal(withAccountInfo(list, 'u-x', { phone: '+91' }), null)
  assert.equal(withAccountInfo(list, 'u-ne', { phone: '  ', name: '' }), null)
})
t('Change number saves the new number into the Accounts list', () => {
  const s = readFileSync(new URL('../src/app/settings/change-number.tsx', import.meta.url), 'utf8')
  assert.match(s, /updateAccountInfo\(myId, \{ phone: r\.phoneNumber \}\)/)
})
t('Accounts screen syncs the open account\'s current number from the server', () => {
  const s = readFileSync(new URL('../src/app/settings/accounts.tsx', import.meta.url), 'utf8')
  assert.match(s, /updateAccountInfo\(myId, \{ name: me\.data\?\.displayName, phone: me\.data\?\.phoneNumber \?\? undefined \}\)/)
  assert.match(s, /me\.data\?\.phoneNumber\]\)/)
})
console.log(`${n} checks passed`)
