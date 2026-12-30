import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dialogTone, toneIsDanger } from '../src/ui/dialogTone'

// 30 Dec (owner): phone number on Profile; the "Not delivered" popup like the mockup; empty Status shows only Add status.
let n = 0
const t = (name: string, f: () => void) => { f(); n++; console.log('ok', name) }
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

t('phone shown as +91 XXXXX XXXXX', () => {
  const src = read('src/shared/phone.ts')
  const body = src.slice(src.indexOf('export function displayPhone'))
  // eslint-disable-next-line no-new-func
  const displayPhone = new Function(`${body.replace('export function', 'function').replace(/: string \| null \| undefined\): string/, ')')}; return displayPhone`)() as (s: string | null) => string
  assert.equal(displayPhone('+916302533237'), '+91 63025 33237')
  assert.equal(displayPhone('+14155550100'), '+14155550100')
  assert.equal(displayPhone(null), '')
})
t('Profile has a Phone row under About that opens Change number', () => {
  const s = read('src/app/settings/profile.tsx')
  const about = s.indexOf('<AboutPicker'), phone = s.indexOf('displayPhone(me.data.phoneNumber)'), langs = s.indexOf("par('par.lang.title')")
  assert.ok(about > 0 && phone > about && langs > phone)
  assert.ok(s.includes("router.push('/settings/change-number' as never)"))
})
t('"Not delivered" is its own popup: paper plane, brand colour (not the red error)', () => {
  assert.equal(dialogTone('Not delivered', 'You can’t message this person right now.', [{ text: 'OK' }]), 'undelivered')
  assert.equal(toneIsDanger('undelivered'), false)
  const d = read('src/ui/ExiDialog.tsx')
  assert.ok(d.includes("undelivered: { lib: 'ion', name: 'paper-plane-outline' }"))
  assert.ok(read('src/app/chat/[id].tsx').includes("tr('chat.notDeliveredHint')), undefined, undefined, 'undelivered')"))
})
t('other popups keep their kind', () => {
  assert.equal(dialogTone('Delete chat?', '', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive' }]), 'delete')
  assert.equal(dialogTone('Couldn’t send', 'Try again', [{ text: 'OK' }]), 'error')
})
t('empty Status: only Add status (no picture, Invite, Photo/Video/Text/Voice, Recent updates header)', () => {
  const s = read('src/features/status/StatusList.tsx')
  for (const x of ['EmptyOrbit', 'quickRow', "lk('lk.st.inviteTitle')", "lk('lk.st.noneTitle')"]) assert.ok(!s.includes(x), x)
  assert.ok(s.includes("{!anyStatus && <View style={{ alignItems: 'center', marginTop: 2 }}><Button title={lk('lk.st.add')}"))
  assert.ok(s.includes('{anyStatus && <Row style={{ alignItems: \'center\', marginTop: 4 }}>'))
})
console.log(`${n} checks passed`)
