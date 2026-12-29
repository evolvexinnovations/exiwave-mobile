import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ownedChannels } from '../src/features/status/statusFilterModel'
import { groupAlbums, albumCaption } from '../src/features/chat/albumModel'
const read = (p: string) => readFileSync(p, 'utf8')

// Row 47: About presets + custom
const strings = read('src/core/i18n/extra/tester1229.ts')
for (const p of ["Hey, I\\'m available!", 'Away for a while', 'Do not disturb', 'Be back soon', 'On a break', 'Offline, will reply later', 'Busy right now', 'At home', 'Traveling', 'Feel free to message!']) assert.ok(strings.includes(p), `preset ${p}`)
assert.ok(read('src/app/settings/profile.tsx').includes('<AboutPicker value={about} onChange={setAbout} />'), 'About uses the dropdown')
assert.ok(read('src/features/profile/AboutPicker.tsx').includes("t9('ab.custom')"), 'Custom status option')
console.log('ok row 47')

// Rows 48–49: compact menu under the ⋮, Export chat in one-to-one chats
const chat = read('src/app/chat/[id].tsx')
assert.ok(chat.includes('btn.measureInWindow'), 'menu measured under the ⋮')
assert.ok(chat.includes('maxHeight: Math.round(menuWinH * 0.5)'), 'never more than half the screen')
assert.ok(chat.includes("...(!isGroup && !business ? [{ icon: 'share-outline' as const, label: par('par.export')"), 'Export chat in the menu')
const menuBlock = chat.slice(chat.indexOf('const menuItems:'), chat.indexOf('const peerKeyId'))
const order = ["par('par.searchInChat')", "tr('chat.menu.restrict')", "tr('chat.menu.challenge')", "wt('wallpaper.menu')", "r8(privacyOn ? 'r8.acp.menuOn'", "r8('r8.rem.list')", "label: par('par.export')", "tr('chat.menu.clear'), onPress: menuClear", "tr('chat.menu.block')"].map((k) => menuBlock.indexOf(k))
assert.ok(order.every((i) => i > 0) && order.every((v, i, a) => i === 0 || a[i - 1] < v), 'menu order as the tester listed')
console.log('ok rows 48-49')

// Rows 50–51: My channels with Add status; Recent updates filters
const owned = ownedChannels([
  { id: 'a', myRole: 'OWNER', closedAt: null, lastPostAt: '2026-12-01' },
  { id: 'b', myRole: null, closedAt: null },
  { id: 'c', myRole: 'ADMIN', closedAt: null, lastPostAt: '2026-12-20' },
  { id: 'd', myRole: 'OWNER', closedAt: '2026-12-02' }
] as never[]) as { id: string }[]
assert.deepEqual(owned.map((c) => c.id), ['c', 'a'])
const sl = read('src/features/status/StatusList.tsx')
assert.ok(sl.includes("t9('st.myChannels')") && sl.includes("setChannelCompose({ id: c.id, name: c.name })"), 'Add status per owned channel')
assert.ok(sl.includes("(['all', 'contacts', 'channels'] as StatusFilter[])"), 'All / Contacts / Channels')
console.log('ok rows 50-51')

// Rows 52–53: voice call screen, themed
const co = read('src/features/calls/CallOverlay.tsx')
assert.ok(co.includes('function VoiceCallScreen('), 'voice call screen')
for (const k of ["key: 'mute'", "key: 'react'", "key: 'video'", "key: 'speaker'", "key: 'share'", "key: 'message'"]) assert.ok(co.includes(k), k)
assert.ok(co.includes("const light = !th.dark") && co.includes("t9('vc.e2eCall')"), 'follows the theme, shows encryption')
assert.ok(read('src/core/calls/callStore.ts').includes('async switchToVideo()'), 'voice → video')
console.log('ok rows 52-53')

// Row 54: unanswered call card with Record + Call again
const ui = read('src/features/chat/r1116Ui.tsx')
assert.ok(ui.includes("t9(video ? 'mc.recVideo' : 'mc.recVoice')") && ui.includes("t9('mc.callAgain')"), 'call card actions')
assert.ok(chat.includes('onRecord={isGroup || business || isSelf ? undefined'), 'chat wires recording')
console.log('ok row 54')

// Row 55: virtualised sticker grid
assert.ok(chat.includes('const PackCell = memo(') && chat.includes("key={`pack-${p.key}`}"), 'sticker pack grid virtualised')
console.log('ok row 55')

// Row 56: album viewer pages
const viewer = read('src/app/viewer.tsx')
assert.ok(viewer.includes('function GalleryPager(') && viewer.includes('pagingEnabled'), 'album swipes')
assert.ok(read('src/app/media/album.tsx').includes("ids: ids ?? ''"), 'album passes its items')
console.log('ok row 56')

// Row 57: the captioned first photo joins the album
const t0 = Date.parse('2026-12-29T10:00:00Z')
const ph = (id: string, s: number, text?: string) => ({ id, senderId: 'me', fromMe: true, sentAt: new Date(t0 + s * 1000).toISOString(), body: { transferId: 't' + id, mimeType: 'image/jpeg', ...(text ? { text } : {}) } })
const al = groupAlbums([ph('1', 0, 'Trip!'), ph('2', 1), ph('3', 2)])
assert.deepEqual([...al.byHead.values()][0], ['1', '2', '3'])
assert.equal(albumCaption([ph('1', 0, 'Trip!'), ph('2', 1)]), 'Trip!')
// a captioned photo in the middle still starts a new album (it's the first of its own send)
const al2 = groupAlbums([ph('1', 0), ph('2', 1), ph('3', 2, 'x'), ph('4', 3)])
assert.equal(al2.byHead.size, 2)
console.log('ok row 57')
