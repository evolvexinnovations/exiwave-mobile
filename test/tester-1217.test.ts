import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { BOTTOM_TABS, mentionBadge } from '../src/features/home/homeTab'

// 17 Dec tester sheet (TC12–TC17).
const src = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8')

// TC12: several photos picked in the in-app gallery all reach the send preview (max 10).
const gal = src('features/chat/ChatGallery.tsx')
assert.match(gal, /onPickMany=\{\(gs\) => \{ void pick\(gs\) \}\}/, 'multi-select is handed over')
assert.match(gal, /onPicked: \(m: PickedMedia\[\]\) => void/)
const chat = src('app/chat/[id].tsx')
assert.match(chat, /const \{ kept, dropped \} = capMedia\(ms\)[\s\S]{0,200}setPendingMedia\(kept\)/)
assert.ok(!chat.includes('setPendingMedia([m])'), 'no longer only the first')

// TC13: Contact info shows Message · Audio · Video, no Search.
assert.ok(!src('app/contact/[id].tsx').includes("r5('r5.ci.search')"))

// TC14 / TC15: community member options in a sheet (Back closes it) with Remove; long menus never cut off.
const circle = src('app/circle/[id].tsx')
assert.match(circle, /<MemberOptionsSheet member=\{optionsFor\}/)
assert.match(circle, /onRequestClose=\{onClose\}/)
assert.match(circle, /canRemove && row\('remove', 'person-remove-outline', cm\('cm\.remove'\)/)
assert.ok(!/Alert\.alert\(m\.displayName/.test(circle), 'not the 3-button system alert any more')
const oa = src('ui/OptionsAlert.tsx')
assert.match(oa, /if \(buttons\.length <= SYSTEM_ALERT_MAX\) \{ Alert\.alert\(title, message, buttons, \{ cancelable: true \}\); return \}/)
assert.match(src('app/_layout.tsx'), /<OptionsAlertHost \/>/)
for (const f of ['app/contacts.tsx', 'app/settings/storage.tsx', 'app/lists/[id].tsx', 'features/chat/RichAttachments.tsx', 'features/chat/ChatActionsSheet.tsx'])
  assert.ok(src(f).includes('optionsAlert('), `${f} uses optionsAlert`)
assert.equal((circle.match(/optionsAlert\(/g) ?? []).length, 2, 'circle: announcement + group-policy menus')

// TC16 / TC17: no Mentions tab; a purple @ (with the count when more than one) beside the chat.
assert.deepEqual(BOTTOM_TABS.map((t) => t.key), ['home', 'calls', 'channels', 'settings'])  // 17 Dec later round: TC23
assert.deepEqual([mentionBadge(0), mentionBadge(undefined), mentionBadge(1), mentionBadge(4), mentionBadge(120)], [null, null, '1', '4', '120'])  // TC18: no cap
const home = src('app/(tabs)/index.tsx')
assert.match(home, /const mention = mentionBadge\(useHomeTab\(\(st\) => st\.mentionsByKey\[conv\.key\]\)\)/)
assert.match(home, /mentionsByKey: Object\.fromEntries\(mentioned\.filter\(\(m\) => m\.unread > 0\)/)
console.log('tester-1217: ok')
