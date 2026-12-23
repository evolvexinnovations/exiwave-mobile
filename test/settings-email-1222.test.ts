/* 22 Dec decisions: 1 = B (full Status / Group / Circle settings pages), 3 = B (two-step recovery email). */
import './setup'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { statusAudienceSummary, TAB_SETTINGS_ROUTE } from '../src/features/settings/tabSettingsModel'
import { twoStepTitleKey } from '../src/features/security/twoStepScreens'
import { u1222Strings } from '../src/core/i18n/extra/ui1222'

const read = (f: string) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
let n = 0
const check = (name: string, fn: () => void) => { fn(); n++; console.log('  ok', name) }

check('audience summary', () => {
  assert.deepStrictEqual(statusAudienceSummary('CONTACTS', [], []), { key: 'contacts', count: 0 })
  assert.deepStrictEqual(statusAudienceSummary('CONTACTS_EXCEPT', ['a', 'b'], []), { key: 'except', count: 2 })
  assert.deepStrictEqual(statusAudienceSummary('SELECTED', [], ['x']), { key: 'only', count: 1 })
})
check('settings routes have screens', () => {
  for (const r of Object.values(TAB_SETTINGS_ROUTE)) assert.ok(fs.existsSync(path.join(__dirname, '..', 'src/app', r + '.tsx')), r)
})
check('status settings content', () => {
  const s = read('src/app/settings/status.tsx')
  for (const k of ["'/status/privacy'", 'setAllowShare', 'toggleMuteStatus', "'/status/archive'", "cat: 'status'"]) assert.ok(s.includes(k), k)
})
check('group + circle settings content', () => {
  // 23 Dec (owner's newer mockups): the pages were redesigned — who-can-add / invites moved to Privacy & Invitations,
  // notifications to their own page; circle invitations stay on the Circles screen, archived circles in the ⋮ menu.
  const gp = read('src/app/settings/group-privacy.tsx'); const g = read('src/app/settings/groups.tsx'); const c = read('src/app/settings/circles.tsx')
  for (const k of ["'/settings/group-add'", "'/group-invites'"]) assert.ok(gp.includes(k), k)
  assert.ok(g.includes("space: 'groups'") && c.includes("space: 'circles'"))
  assert.ok(read('src/app/(tabs)/index.tsx').includes('archiveOpenRequested'))
})
check('two-step email modes', () => {
  assert.strictEqual(twoStepTitleKey('email'), 'u22.2sv.emailTitle')
  assert.strictEqual(twoStepTitleKey('emailCode'), 'u22.2sv.enterOtp')
  const s = read('src/app/settings/two-step.tsx')
  for (const k of ['requestEmail', 'verifyEmail', 'removeEmail', "sendCode('email')"]) assert.ok(s.includes(k), k)
})
check('sign-in Forgot PIN tries email first', () => {
  const s = read('src/app/onboarding/pin.tsx')
  assert.ok(s.indexOf('forgotTwoStepByEmail(') < s.indexOf('waitSevenDays()'))
  assert.ok(s.includes('verifyTwoStepByEmail(phone!, challenge!, code)'))
  const a = read('src/core/auth/session.ts')
  assert.ok(a.includes("'two-step/forgot/email'") && a.includes("'two-step/forgot/email/verify'"))
})
check('every u22 string in all 4 languages', () => {
  const langs = ['en', 'te', 'ta', 'hi'] as const
  const keys = Object.keys(u1222Strings.en)
  for (const l of langs) for (const k of keys) assert.ok((u1222Strings as Record<string, Record<string, string>>)[l][k], `${l} ${k}`)
  const used = new Set<string>()
  for (const f of ['src/app/settings/status.tsx', 'src/app/settings/groups.tsx', 'src/app/settings/circles.tsx', 'src/app/settings/two-step.tsx', 'src/app/onboarding/pin.tsx'])
    for (const m of read(f).matchAll(/u\('(u22\.[^']+)'/g)) used.add(m[1])
  for (const k of used) assert.ok(keys.includes(k), 'missing ' + k)
})
console.log(`settings-email-1222: ${n} checks passed`)
