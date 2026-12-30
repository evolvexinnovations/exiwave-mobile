import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { toVerifiedSet, isVerifiedIn } from '../src/features/verified/verifiedModel'
import { enStrings, STRINGS } from '../src/core/i18n/strings'
import { OFFICIAL_ACCOUNT_ID, officialMediaUrl, withTrustedMedia } from '../src/features/official/officialAccount'

// 11 Dec: the blue verified badge.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

// ── Who is verified comes only from the server's list ────────────────────────────────────────────────
const ids = toVerifiedSet({ ids: ['a', 'b'], version: '2026-12-11T00:00:00Z' })
assert.ok(isVerifiedIn(ids, 'a'))
ok('a verified account shows the badge')
assert.ok(!isVerifiedIn(ids, 'c'))
ok('an unverified account does not')
assert.ok(!isVerifiedIn(toVerifiedSet({ ids: ['b'] }), 'a'))
ok('after a revoke (account missing from the refreshed list) the badge goes')
assert.equal(toVerifiedSet(null).size, 0)
assert.equal(toVerifiedSet({ ids: 'a' }).size, 0)
assert.equal(toVerifiedSet({ ids: [1, null, '', 'x'] }).size, 1)
assert.ok(!isVerifiedIn(ids, null) && !isVerifiedIn(undefined, 'a'))
ok('a malformed or missing answer verifies nobody')

// ── The badge is an SVG component, not an emoji or icon font; fixed size; labelled ───────────────────
const badge = read('src/features/verified/VerifiedBadge.tsx')
assert.ok(badge.includes("from 'react-native-svg'") && badge.includes('d={SEAL_PATH}') && badge.includes('<Path'))
assert.ok(!/✓|✔|☑|checkmark-circle/.test(badge))
assert.ok(badge.includes('accessibilityLabel') && badge.includes('width: size, height: size, flexShrink: 0'))
assert.ok(badge.includes('list: 15') && badge.includes('header: 18') && badge.includes('profile: 22') && badge.includes('status: 15'))
ok('VerifiedBadge: SVG, accessible label, spec sizes, no layout shift')
for (const l of ['te', 'ta', 'hi'] as const) assert.ok((STRINGS as Record<string, Record<string, string>>)[l]['verified.badge'], l)
assert.ok(enStrings['verified.badge'])
ok('badge label translated (en, te, ta, hi)')

// ── No hard-coded verified accounts on the phone ─────────────────────────────────────────────────────
assert.ok(!badge.includes('OFFICIAL_ACCOUNT_ID') && !read('src/features/verified/verified.ts').includes('OFFICIAL_ACCOUNT_ID'))
assert.ok(read('src/features/verified/verified.ts').includes("'/verified-accounts'"))
ok('the badge is driven by the server list only (the official account included)')

// ── Shown next to the name everywhere a person is named ──────────────────────────────────────────────
const surfaces: [string, string][] = [
  ['src/app/(tabs)/index.tsx', 'chat list'], ['src/app/chat/[id].tsx', 'chat header + group sender names'],
  ['src/features/status/StatusList.tsx', 'status list'], ['src/app/status/view.tsx', 'status viewer'],
  ['src/app/contact/[id].tsx', 'contact info / profile'], ['src/app/group/[id].tsx', 'group participants'],
  ['src/app/new-chat.tsx', 'new chat search'], ['src/app/find-username.tsx', 'username search'],
  ['src/features/chat/r1123Ui.tsx', 'message info'], ['src/features/calls/CallOverlay.tsx', 'call screen'],
  ['src/app/call/details.tsx', 'call details'], ['src/app/shop/[handle].tsx', 'business profile'], ['src/app/settings/index.tsx', 'own profile'],
]
for (const [f, what] of surfaces) {
  assert.ok(read(f).includes('<VerifiedMark'), `${what} (${f})`)
}
ok(`badge on ${surfaces.length} name surfaces`)
assert.ok(!read('src/app/(tabs)/index.tsx').includes('OfficialTick') && !read('src/app/status/view.tsx').includes('OfficialTick'))
ok('the old hard-coded official tick is gone')

// ── Security: plain media links only from the official account, only https; official.* only from it ─
assert.equal(officialMediaUrl(OFFICIAL_ACCOUNT_ID, 'https://app.exiwave.org/official/a.png'), 'https://app.exiwave.org/official/a.png')
assert.equal(officialMediaUrl('someone-else', 'https://evil.example/p.png'), undefined)
assert.equal(officialMediaUrl(OFFICIAL_ACCOUNT_ID, 'http://app.exiwave.org/a.png'), undefined)
const evilStatus = withTrustedMedia({ kind: 'image', text: '', mediaUrl: 'https://evil.example/p.png' }, 'someone-else')
assert.equal(evilStatus?.mediaUrl, undefined)
assert.equal(withTrustedMedia({ kind: 'image', text: '', mediaUrl: 'https://app.exiwave.org/a.png' }, OFFICIAL_ACCOUNT_ID)?.mediaUrl, 'https://app.exiwave.org/a.png')
ok('a media link in anyone else\'s message or status is ignored (no IP/read tracking)')
assert.ok(read('src/features/chat/messageStore.ts').includes('if (env.senderId !== OFFICIAL_ACCOUNT_ID) { done(env); continue }'))
ok('official announcements/retractions are accepted only from the official account')

console.log(`verified-1211: ${n} checks passed`)
