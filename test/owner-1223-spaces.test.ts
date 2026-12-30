import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import {
  DEFAULT_SPACE_PREFS, sanitizeSpacePrefs, spaceOfChat, spaceAllowsAutoDownload, sortGroups, sortCircles, sortChannels, categoryFilter,
  mediaTypeOf, breakdown, percentOf, groupAddChoice, channelLink, spaceNotify, ownedPrivacy, createPrivacy, CHANNEL_CATS
} from '../src/features/spaces/spaceModel'
import { channelSpec } from '../src/features/contacts/contactNotifyModel'
import { spStrings, spTranslate } from '../src/core/i18n/extra/space1223'
import { tabMenuItems, tabMenuRoute } from '../src/features/home/homeMenuItems'

// 23 Dec (owner mockups): Group settings, Circle settings, Channels settings.
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }

// ---- defaults keep today's behaviour; stored values are checked
assert.equal(DEFAULT_SPACE_PREFS.groups.autoDl, 'wifiMobile')
assert.equal(DEFAULT_SPACE_PREFS.circles.display, 'card', 'circles were cards already')
assert.deepEqual(DEFAULT_SPACE_PREFS.channels.categories, [...CHANNEL_CATS])
const bad = sanitizeSpacePrefs({ groups: { view: 'weird', sort: 'az', showMembers: 'yes' }, channels: { categories: ['TECH', 'NOPE', 'TECH'], find: 'NOBODY', follow: 'HACK' } })
assert.equal(bad.groups.view, 'all'); assert.equal(bad.groups.sort, 'az'); assert.equal(bad.groups.showMembers, true)
assert.deepEqual(bad.channels.categories, ['TECH']); assert.equal(bad.channels.find, 'NOBODY'); assert.equal(bad.channels.follow, 'EVERYONE')
assert.deepEqual(sanitizeSpacePrefs(null), DEFAULT_SPACE_PREFS)
ok('defaults + sanitising saved settings')

// ---- which space a chat belongs to; auto-download rule on top of Storage and data
assert.equal(spaceOfChat('group:c1', ['c1']), 'circles')
assert.equal(spaceOfChat('group:g1', ['c1']), 'groups')
assert.equal(spaceOfChat('direct:u1', ['c1']), null)
assert.equal(spaceOfChat(undefined, []), null)
assert.ok(spaceAllowsAutoDownload('wifiMobile', 'cellular') && spaceAllowsAutoDownload(undefined, 'cellular'))
assert.ok(spaceAllowsAutoDownload('wifi', 'wifi') && !spaceAllowsAutoDownload('wifi', 'cellular') && !spaceAllowsAutoDownload('wifi', 'unknown'))
assert.ok(!spaceAllowsAutoDownload('never', 'wifi'))
ok('space of a chat + Media Auto-Download')

// ---- sorting
const gs = [{ name: 'beta', lastAt: '2026-12-01', createdAt: '2026-01-01' }, { name: 'Alpha', lastAt: '2026-12-20', createdAt: '2025-01-01' }, { name: 'gamma', lastAt: null, createdAt: '2026-12-22' }]
assert.deepEqual(sortGroups(gs, 'az').map((g) => g.name), ['Alpha', 'beta', 'gamma'])
assert.deepEqual(sortGroups(gs, 'newest').map((g) => g.name), ['gamma', 'beta', 'Alpha'])
assert.deepEqual(sortGroups(gs, 'recent').map((g) => g.name), ['gamma', 'Alpha', 'beta'], 'a new group with no messages counts from when it was made')
assert.deepEqual(sortCircles([{ name: 'b', lastAt: '1' }, { name: 'a', lastAt: '2' }], 'recent').map((c) => c.name), ['a', 'b'])
const chs = [{ name: 'News', followers: 5, lastPostAt: '2026-12-02' }, { name: 'cricket', followers: 90, lastPostAt: null, createdAt: '2026-12-10' }]
assert.deepEqual(sortChannels(chs, 'followers').map((c) => c.name), ['cricket', 'News'])
assert.deepEqual(sortChannels(chs, 'updated').map((c) => c.name), ['cricket', 'News'])
assert.deepEqual(sortChannels(chs, 'az').map((c) => c.name), ['cricket', 'News'])
ok('Sort Groups / Circles / Channels By')

// ---- content preferences → Find Channels filter
assert.equal(categoryFilter([...CHANNEL_CATS]), null, 'everything picked = no filter')
assert.equal(categoryFilter([]), null, 'nothing picked would show nothing: no filter')
assert.deepEqual(categoryFilter(['TECH', 'NEWS']), ['TECH', 'NEWS'])
ok('Content Preferences filter')

// ---- storage usage by type
assert.equal(mediaTypeOf('image/jpeg'), 'photos'); assert.equal(mediaTypeOf('video/mp4'), 'videos')
assert.equal(mediaTypeOf('application/pdf'), 'documents'); assert.equal(mediaTypeOf(undefined, 'notes.DOCX'), 'documents')
assert.equal(mediaTypeOf('audio/ogg'), 'other')
const b = breakdown([{ mime: 'image/png', bytes: 100 }, { mime: 'video/mp4', bytes: 300 }, { mime: 'text/plain', bytes: 50 }, { mime: 'audio/aac', bytes: 50 }, { mime: 'image/png', bytes: 0 }])
assert.deepEqual(b, { photos: 100, videos: 300, documents: 50, other: 50, total: 500 })
assert.equal(percentOf(500, 1000), 50); assert.equal(percentOf(1, 0), 0); assert.equal(percentOf(5, 4), 100)
ok('Storage Usage: photos / videos / documents / other, and the percentage')

// ---- who can add me (4 choices ↔ server setting + except list)
assert.equal(groupAddChoice('CONTACTS', 2), 'CONTACTS_EXCEPT')
assert.equal(groupAddChoice('CONTACTS', 0), 'CONTACTS')
assert.equal(groupAddChoice('NOBODY', 3), 'NOBODY')
assert.equal(groupAddChoice(undefined, 0), 'EVERYONE')
ok('Who Can Add Me to Groups (incl. My Contacts Except…)')

// ---- channels: privacy, link, create
assert.equal(channelLink('https://x.in', 'c1'), 'https://x.in/channel/c1')
assert.equal(channelLink('https://x.in', 'c1', 'a b'), 'https://x.in/channel/c1?code=a%20b')
const mine = [{ myRole: 'OWNER', discoverable: 'CONTACTS', followPolicy: 'INVITE' }, { myRole: 'OWNER', discoverable: 'CONTACTS', followPolicy: 'EVERYONE' }, { myRole: null, discoverable: 'NOBODY' }]
assert.deepEqual(ownedPrivacy(mine, { find: 'EVERYONE', follow: 'CONTACTS' }), { find: 'CONTACTS', follow: 'CONTACTS', owned: 2 }, 'mixed values fall back to the saved choice')
assert.deepEqual(ownedPrivacy([], { find: 'NOBODY', follow: 'INVITE' }), { find: 'NOBODY', follow: 'INVITE', owned: 0 })
assert.deepEqual(createPrivacy('private', { find: 'EVERYONE', follow: 'EVERYONE' }), { discoverable: 'NOBODY', followPolicy: 'INVITE' })
assert.deepEqual(createPrivacy('public', { find: 'NOBODY', follow: 'INVITE' }), { discoverable: 'EVERYONE', followPolicy: 'EVERYONE' }, 'public is never hidden or invite-only')
assert.deepEqual(createPrivacy('public', { find: 'CONTACTS', follow: 'CONTACTS' }), { discoverable: 'CONTACTS', followPolicy: 'CONTACTS' })
ok('channel privacy, invite links, Create Channel public / private')

// ---- tone + vibration → Android channel (the same ids the server accepts: exi-c-<tone>-<vibration>-v1)
assert.equal(spaceNotify({ tone: 'default', vibrate: true }, 'groups'), null, 'unchanged = normal channel')
const ids = { direct: 'messages-v2', group: 'groups-v2' }
const quiet = channelSpec(spaceNotify({ tone: 'default', vibrate: false }, 'groups'), 'group', ids)
assert.equal(quiet.id, 'exi-c-group-off-v1'); assert.equal(quiet.enableVibrate, false)
assert.equal(channelSpec(spaceNotify({ tone: 'default', vibrate: false }, 'channels'), 'group', ids).id, 'exi-c-community-off-v1', 'channels keep their own sound')
assert.equal(channelSpec(spaceNotify({ tone: 'none', vibrate: true }, 'circles'), 'group', ids).sound, null)
for (const s of [quiet.id, channelSpec(spaceNotify({ tone: 'soft', vibrate: true }, 'groups'), 'group', ids).id]) assert.match(s, /^exi-c-[a-z]{2,12}-[a-z]{2,12}-v1$/)
ok('Notification Sound / Vibration → Android channel')

// ---- strings in all four languages, placeholders kept
const en = spStrings.en as Record<string, string>
for (const l of ['te', 'ta', 'hi'] as const) {
  const tbl = spStrings[l] as Record<string, string>
  for (const k of Object.keys(en)) {
    assert.ok(tbl[k], `${l} ${k}`)
    for (const ph of en[k]!.match(/\{\w+\}/g) ?? []) assert.ok(tbl[k]!.includes(ph), `${l} ${k} keeps ${ph}`)
  }
}
assert.equal(spTranslate('te', 'sp.gr.pending', { n: 2 }), 'పెండింగ్ (2)')
const used = new Set<string>()
const files = ['src/app/settings/circles.tsx', 'src/app/settings/groups.tsx', 'src/app/settings/channels.tsx', 'src/app/settings/space-choice.tsx', 'src/app/settings/space-notifications.tsx',
  'src/app/settings/space-tone.tsx', 'src/app/settings/space-storage.tsx', 'src/app/settings/space-appearance.tsx', 'src/app/settings/group-experience.tsx', 'src/app/settings/group-privacy.tsx',
  'src/app/settings/group-add.tsx', 'src/app/settings/group-media.tsx', 'src/app/settings/channel-experience.tsx', 'src/app/settings/channel-privacy.tsx', 'src/app/settings/channel-who.tsx',
  'src/app/settings/channel-blocked.tsx', 'src/app/settings/channel-content.tsx', 'src/app/channel-new.tsx', 'src/app/group-invites.tsx', 'src/app/channels.tsx', 'src/features/spaces/SpaceParts.tsx',
  'src/features/spaces/StorageCard.tsx', 'src/features/spaces/labels.ts', 'src/app/channel/[id].tsx']
for (const f of files) for (const m of read(f).matchAll(/'(sp\.[A-Za-z.]+)'/g)) used.add(m[1]!)
for (const k of used) assert.ok(k in en, 'missing ' + k)
ok(`every text in English, Telugu, Tamil and Hindi (${Object.keys(en).length} strings, ${used.size} used directly)`)

// ---- menus and wiring
assert.deepEqual(tabMenuItems('groups'), ['createGroup', 'groupSettings', 'groupInvites', 'groupArchive'])
assert.equal(tabMenuRoute('createGroup'), '/new-group'); assert.equal(tabMenuRoute('groupInvites'), '/group-invites')
const ch = read('src/app/channels.tsx')
assert.ok(ch.includes("'/channel-new'") && ch.includes("'/settings/channels'"), 'Channels ⋮ → Create Channel, Channels Settings')
assert.ok(ch.includes('categoryFilter(prefs.categories)') && ch.includes('sortChannels(') && ch.includes('numColumns={card ? 2 : 1}') && ch.includes("useState<Tab>(ownedOnly ? 'mine' : prefs.view)"))
const home = read('src/app/(tabs)/index.tsx')
assert.ok(home.includes('sortGroups(') && home.includes('groupPrefs.showMembers') && home.includes('key="group-cards"') && home.includes("circlePrefs.view === 'all'") && home.includes("list={circlePrefs.display === 'list'}"))
assert.ok(read('src/features/chat/attachments.ts').includes('spaceAllowsAutoDownload(useSpacePrefs.getState()[space].autoDl, network)'))
// 28 Dec: + the album tile (tester row 31) — it follows the same per-space auto-download rule.
assert.equal((read('src/app/chat/[id].tsx').match(/b\.fileName, msg\.conversationKey\)/g) ?? []).length, 3)
assert.ok(read('src/features/contacts/contactNotify.ts').includes('spaceNotify(useSpacePrefs.getState()[space], space)'), 'app-shown notifications follow the space tone / vibration')
const one = read('src/app/channel/[id].tsx')
assert.ok(one.includes('channelsApi.follow(id!, code || undefined)') && one.includes("sp('sp.ch.block')") && one.includes("c?.followPolicy === 'INVITE' ? c?.inviteCode : null"))
assert.ok(read('src/features/spaces/SpaceParts.tsx').includes("sp('sp.saved')"), 'Settings updated successfully.')
ok('menus, Create Channel, list/card, sort, member count, auto-download, tone, block, invite links')

console.log(`owner-1223-spaces: ${n} checks passed`)
