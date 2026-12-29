import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { tabMenuItems, tabMenuRoute } from '../src/features/home/homeMenuItems'
import { showsInSegment } from '../src/features/home/homeTabs'
import { t7Strings } from '../src/core/i18n/extra/tester1223'

// 23 Dec tester sheet, rows 1–7.
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
const home = read('src/app/(tabs)/index.tsx')

// rows 1–2: Circles ⋮ → Create Circle, My Invitations
assert.deepEqual(tabMenuItems('communities'), ['myInvitations', 'circleSettings', 'circleArchive']) // 24 Dec: Create circle left the ⋮
assert.equal(tabMenuRoute('createCircle'), '/circles?create=1')
assert.equal(tabMenuRoute('myInvitations'), '/circle-invitations')
const inv = read('src/app/circle-invitations.tsx')
for (const x of ["'PENDING', 'ACCEPTED', 'DECLINED'", 'circlesApi.accept(', 'circlesApi.decline(', 'circlesApi.invitations']) assert.ok(inv.includes(x), x)
assert.ok(read('src/modules/circles.ts').includes("apiGet<CircleInvitation[]>('/circles/invitations')"))

// row 3: circle ⋮ = its own sheet over a dimmed screen (not the system dialog)
assert.ok(home.includes('function CircleSheet(') && home.includes("backgroundColor: 'rgba(0,0,0,0.72)'") && home.includes("borderColor: '#7C3AED'"))
assert.ok(!home.includes('optionsAlert('), 'no more system dialog for the circle menu')

// row 4: Status compact
const st = read('src/features/status/StatusList.tsx')
assert.ok(st.includes('width: 38, height: 38, borderRadius: 19') && st.includes('own size={50}') && st.includes('width: 96, height: 96') && st.includes('height: 40, paddingHorizontal: 28'))

// row 5: Circle Settings = global preferences only
const cs = read('src/app/settings/circles.tsx')
for (const x of ["field: 'view'", "field: 'sort'", "'/settings/space-notifications'", "field: 'autoDl'", "'/settings/space-storage'", "'/settings/space-appearance'"]) assert.ok(cs.includes(x), x)
assert.ok(!cs.includes("'INVITED'") && !cs.includes('requestOpen'), 'no invitations / archived rows')

// row 6: unread split
assert.ok(!showsInSegment('group', 'chats', 'Unread', false) && showsInSegment('group', 'groups', 'Unread', false) && showsInSegment('direct', 'chats', 'Unread', false))
assert.ok(home.includes("chats: allConversations.filter((c) => c.kind !== 'group' && live(c) && !isMuted(c.key)).length"))
assert.ok(home.includes("(s.key === 'chats' || s.key === 'groups' || s.key === 'communities') && !active && segUnread[s.key] > 0"))

// row 7: Create Group only in the ⋮ menu
assert.ok(!home.includes("lk('lk.gr.create')"), 'no Create Group button under the list')
assert.ok(tabMenuItems('groups')!.includes('createGroup'))

for (const l of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(t7Strings.en)) assert.ok((t7Strings[l] as Record<string, string>)[k], `${l} ${k}`)

// rows 8, 10–19: Group Settings and Channels ⋮ / Channels Settings pages (built earlier today: owner-1223-spaces)
const gs = read('src/app/settings/groups.tsx')
for (const x of ["'/settings/group-experience'", "'/settings/group-privacy'", "space: 'groups'", "'/settings/group-media'", "'/settings/space-appearance'"]) assert.ok(gs.includes(x), x)
const ch = read('src/app/channels.tsx')
assert.ok(ch.includes("'/channel-new'") && ch.includes("'/settings/channels'") && !ch.includes('setCreating(true)'), 'Create Channel + Channels Settings only in ⋮')
const chs = read('src/app/settings/channels.tsx')
for (const x of ["'/settings/channel-experience'", "space: 'channels'", "field: 'autoDl'", "'/settings/channel-privacy'", "'/settings/channel-content'"]) assert.ok(chs.includes(x), x)
assert.ok(read('src/app/settings/channel-privacy.tsx').includes("'/settings/channel-blocked'") && read('src/app/settings/channel-who.tsx').includes("'EVERYONE', 'CONTACTS', 'NOBODY'"))

// row 9: no New Group on New Chat (nor in the Chats ⋮ menu)
assert.ok(!read('src/app/new-chat.tsx').includes("tr('menu.newGroup')"))
assert.ok(!home.slice(home.indexOf('function HomeMenu('), home.indexOf('return (', home.indexOf('function HomeMenu('))).includes("tr('menu.newGroup')"))

// row 20: followed channels' Status on the Status tab, automatically (now real channel statuses, rows 36–43)
assert.ok(read('src/features/status/StatusList.tsx').includes('<ChannelUpdates bare />')) // 29 Dec: under Recent updates
const cu = read('src/features/status/ChannelUpdates.tsx')
assert.ok(cu.includes('channelsApi.statusFeed') && cu.includes("pathname: '/channel-status'") && !cu.includes('Switch'))

// row 21: channel info
const one = read('src/app/channel/[id].tsx')
assert.ok(one.includes("pathname: '/channel-info'"))
const info = read('src/app/channel-info.tsx')
for (const x of ["t7('t7.ci.createdBy')", "t7('t7.ci.followers')", "t7('t7.ci.about')", '<ChannelBadge size={84}']) assert.ok(info.includes(x), x)
console.log('tester-1223-rows: rows 1–21 ok')
