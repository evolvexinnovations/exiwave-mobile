import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { BOTTOM_TABS, bottomTabActive, fixedFilterFor } from '../src/features/home/homeTab'
import { home1214Strings } from '../src/core/i18n/extra/home1214'

// 14 Dec (owner): bottom bar Home · Calls · Mentions · Unknown; Games + Exi as floating buttons (like Meta AI on
// WhatsApp), Games gone in Professional mode; Privacy checkup and the repeated settings removed.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

// 17 Dec (TC16): Mentions left the bottom bar.
// 17 Dec (TC19–23): Home · Calls · Channels · Settings.
assert.deepStrictEqual(BOTTOM_TABS.map((t) => t.key), ['home', 'calls', 'channels', 'settings'])
assert.strictEqual(fixedFilterFor('home'), null)
assert.strictEqual(fixedFilterFor('mentions'), 'Mentions')
assert.strictEqual(fixedFilterFor('unknown'), 'Unknown')
assert.ok(bottomTabActive('home', 'index', 'home') && bottomTabActive('settings', 'more', 'home') && bottomTabActive('channels', 'updates', 'home'))
assert.ok(bottomTabActive('calls', 'calls', 'mentions') && !bottomTabActive('calls', 'index', 'home'))
assert.ok(!bottomTabActive('home', 'exi', 'home') && !bottomTabActive('home', 'games', 'home'), 'on Games / Exi no tab is lit')
ok('bottom bar: Home, Calls, Mentions, Unknown; Mentions/Unknown = the home list with that filter')

const layout = read('src/app/(tabs)/_layout.tsx')
assert.ok(layout.includes('{BOTTOM_TABS.map(item)}'))
assert.ok(layout.includes('<Tabs.Screen name="games" options={{ href: null }} />') && layout.includes('<Tabs.Screen name="exi" options={{ href: null }} />'))
assert.ok(layout.includes("const badge = tab.key === 'home' ? unread : 0") && !layout.includes('unreadMentions'), 'badges')
ok('Games and Exi are no longer in the bar (still openable); Mentions/Unknown show unread badges')

const home = read('src/app/(tabs)/index.tsx')
// 28 Dec (owner's mockup): All · Unread · Favorites · Lists ▾ — Unknown is in the Lists menu now.
assert.ok(home.includes("(['All', 'Unread', 'Favorites'] as Filter[]).map((f) =>") && home.includes("label: t28h('t28.chip.unknown'), count: unreadUnknown"), 'chips: Unknown in the Lists menu (28 Dec mockup; was beside Favorites, 17 Dec TC19)')
assert.ok(home.includes('const filter: Filter = fixed ?? chipFilter') && home.includes("const segment: Segment = fixed ? 'chats' : segmentState"))
assert.ok(home.includes('{!fixed && !searching && segmentPill}') && home.includes('{!fixed && !searching && fixedFilters}'))
assert.ok(home.includes("swipeRef.current.enabled = !showSearch && !fixed"), 'no section swiping on Mentions/Unknown')
assert.ok(home.includes("BackHandler.addEventListener('hardwareBackPress', () => { useHomeTab.getState().setTab('home'); return true })"), 'back → Home')
ok('home: chips are All/Unread/Favorites/lists; on Mentions/Unknown the list is fixed to that filter, back goes Home')

const fab = home.slice(home.indexOf('Games and Exi as small floating buttons'), home.indexOf('<ComposeStatus'))
assert.ok(fab.includes('{gamesVisible && (') && fab.includes("router.push('/(tabs)/games' as Href)"), 'Games only when visible (not Professional mode)')
assert.ok(fab.includes("router.push('/(tabs)/exi' as Href)") && fab.includes('name="sparkles"'))
assert.ok(fab.includes("{!fixed && !searching && !selecting && (segment === 'chats' || segment === 'groups') && ("))
assert.ok(read('src/core/prefs/appPrefs.ts').includes('s.gamesEnabled && !s.professionalMode'))
ok('floating Games + Exi buttons on Home (Games hidden in Professional mode / Games off)')

const priv = read('src/app/privacy/index.tsx') + read('src/features/privacy/privacyRows.tsx')
// 15 Dec (owner): the "Calls" row is back, inside Privacy → Chats (owner listed it); the duplicate in Who can call is gone.
assert.ok(!priv.includes("'/privacy/checkup'") && priv.includes("route: '/privacy/calls'") && !read('src/app/privacy/[channel].tsx').includes('SilenceUnknown'))
assert.ok(!read('src/features/settings/SettingsSections.tsx').includes("'/privacy/default-timer'"))
ok('Privacy: no Privacy checkup, default timer only in Privacy')

for (const l of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(home1214Strings.en)) assert.ok((home1214Strings[l] as Record<string, string>)[k], l + k)
ok('strings in English, Telugu, Tamil, Hindi')
console.log(`home-1214: ${n} checks passed`)
