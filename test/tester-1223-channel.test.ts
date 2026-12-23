import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { viewsLabel } from '../src/features/channels/channelStatusModel'
import { t7Strings } from '../src/core/i18n/extra/tester1223'

// 23 Dec tester rows 22–43 + owner mockup (Channels list, channel screen, Channel Info, channel Status).
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
const list = read('src/app/channels.tsx'), one = read('src/app/channel/[id].tsx'), info = read('src/app/channel-info.tsx')

// 22–23: Create Channel below the list → the creation screen
assert.ok(list.includes("{/* 23 Dec (tester row 22): Create Channel right below the list (also in ⋮). */}") && list.includes("router.push('/channel-new' as never)"))
assert.ok(fs.existsSync(path.join(__dirname, '..', 'src/app/channel-new.tsx')))
// 24–30: Channel Info with banner, photo, About, Media/Links/Files, Followers, Created On / By, Verification
for (const x of ["channelsApi.bannerImage(id!)", "t7('t7.ci.about')", "t7('t7.ci.media')", "t7('t7.ci.followers')", "t7('t7.ci.createdOn')", "t7('t7.ci.createdBy')", "t7('t7.ci.verification')", "aspect={crop?.kind === 'banner' ? 3 : 1}"]) assert.ok(info.includes(x), x)
assert.ok(one.includes('onPress={openInfo}'), 'tapping the channel header opens Channel Info')
assert.ok(read('src/app/channel-about.tsx').includes("t7('t7.ab.title')"))
const media = read('src/app/channel-media.tsx')
assert.ok(media.includes("(['media', 'links', 'files'] as const)") && media.includes('channelsApi.shared(id!)'))
// 31–35: ⋮ menu order and items
const menu = one.slice(one.indexOf('<Modal visible={menu}'), one.indexOf('</Modal>', one.indexOf('<Modal visible={menu}')))
const order = ["t7('t7.ci.info')", "'t7.cs.mute'", "t7('t7.cs.share')", "t7('t7.cs.copy')", "sp('sp.ch.block')"].map((k) => menu.indexOf(k))
assert.ok(order.every((i) => i > 0) && order.every((v, i) => i === 0 || v > order[i - 1]!), 'Channel Info, Mute, Share, Copy Link, … Block')
assert.ok(one.includes("t7('t7.cs.firstUpdate')"), 'empty channel: Share your first update')
// 36–43: channel Status
for (const x of ["'t7.tab.status'", "t7('t7.st.post')", "channel={{ id: c.id, name: c.name }}", "t7('t7.st.viewStatus')", "t7('t7.st.viewers', { n: sheet.viewCount ?? 0 })", "channelsApi.deleteStatus(id!, s.id)"]) assert.ok(info.includes(x), x)
const compose = read('src/features/status/ComposeStatus.tsx')
assert.ok(compose.includes('postChannelMedia(channel.id, kind') && compose.includes('postChannelText(channel.id, text, bg)') && compose.includes("filter((x) => !channel || x.m !== 'voice')"))
const viewer = read('src/app/channel-status.tsx')
assert.ok(viewer.includes('channelsApi.viewStatus(id!, cur.id)') && viewer.includes('|| isAdmin ||') && viewer.includes("'/channel-status-viewers'"))
assert.ok(read('src/app/channel-status-viewers.tsx').includes("t7('t7.st.viewedBy'"))
assert.equal(viewsLabel(2346, '1 view', '{n} views'), '2,346 views')
assert.equal(viewsLabel(1, '1 view', '{n} views'), '1 view')
assert.ok(read('src/core/push/push.ts').includes("case 'channel.status':"))

for (const l of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(t7Strings.en)) {
  const v = (t7Strings[l] as Record<string, string>)[k]!
  assert.ok(v, `${l} ${k}`)
  for (const ph of (t7Strings.en as Record<string, string>)[k]!.match(/\{\w+\}/g) ?? []) assert.ok(v.includes(ph), `${l} ${k} ${ph}`)
}
console.log('tester-1223-channel: rows 22–43 ok')
