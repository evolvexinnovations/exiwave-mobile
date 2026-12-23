import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { lkStrings } from '../src/core/i18n/extra/look1221'

// 23 Dec (owner's two Circles mockups), in the app's dark look.
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
const ui = read('src/features/communities/CommunityUi.tsx'), home = read('src/app/(tabs)/index.tsx')
const banner = ui.slice(ui.indexOf('export function CirclesBanner()'), ui.indexOf('export function CircleListCard('))
assert.ok(banner.includes('name="people" size={26}') && banner.includes("lk('lk.ci.bannerBody')"), 'banner: round icon + title + one line')
const card = ui.slice(ui.indexOf('export function CircleListCard('), ui.indexOf('export function StartCircle('))
assert.ok(card.includes('layers-outline') && card.includes('people-outline') && !card.includes('circle.description'), 'card: members | groups with icons, no description')
assert.ok(ui.includes('export function CirclesEmpty(') && ui.includes("<StartCircle title={false}"), 'empty state with the tiles')
assert.ok(ui.includes('export function AddCircleFab(') && ui.includes('name="add" size={26}') && ui.includes('name="people" size={22}'), '+ people button')
assert.ok(home.includes("lk('lk.ci.yoursN', { n: circleRows.length })"), 'Your Circles (N)')
assert.ok(home.includes("segment === 'communities' && !showArchivedCircles && circleRows.length > 0 && (\n        <AddCircleFab"), 'fab only with circles')
// 23 Dec (Circle settings → Default View → All Circles): the only footer now is the public circles list, and only then.
assert.ok(home.includes("ListFooterComponent={circlePrefs.view === 'all' && !showArchivedCircles ? (") && !home.includes('<StartCircle'), 'no Start-a-new-circle block under the list')
assert.ok(!home.includes('circleFilterMenu') && !home.includes("placeholder={cm('cm.search')}"), 'no search row (See all opens the Circles screen)')
for (const l of ['te', 'ta', 'hi'] as const) for (const k of ['lk.ci.bannerBody', 'lk.ci.emptyBody', 'lk.ci.yoursN'] as const) assert.ok(lkStrings[l][k], l + k)
console.log('owner-1223-circles: ok')
