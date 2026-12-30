import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { selfFirst, isMe } from '../src/features/contacts/selfRow'
import { searchMeansMe } from '../src/features/home/messageSearch'
import { r5Strings } from '../src/core/i18n/extra/r1205'
import { toggleKey, pinPlan, mutePlan, archivePlan, blockable } from '../src/features/home/chatSelectModel'
import { mentionedChats } from '../src/features/home/mentionsModel'
import { replyThumbOf } from '../src/features/chat/replyThumbModel'
import { isHorizontalSwipe, rowSwipeAction, answerSwipeAction } from '../src/ui/swipeModel'
import { channelsForStatus } from '../src/features/status/channelsUnderStatusModel'
import { scheduleOk, isScheduled, setStatusPublishAt, statusPublishAt } from '../src/features/status/statusSchedule'
import { ringsByAuthor, ringFor } from '../src/features/status/statusRingModel'
import { CHAT_THEMES, bubbleColors, themeById } from '../src/features/chat/chatThemes'
import { instagramOf, instagramCardOf } from '../src/features/chat/instagramCardModel'

// 6 Dec: the open items from the owner's lists.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
const S = r5Strings as Record<string, Record<string, string>>
const has = (keys: string[]) => { for (const l of ['en', 'te', 'ta', 'hi']) for (const k of keys) assert.ok(S[l][k], `${l} ${k}`) }

// ── Contacts: my own number is "Me (You)" ─────────────────────────────────────────────────────────────
{
  const rows = [{ userId: 'a', name: 'Amma' }, { userId: 'ME', name: 'Gowthami' }, { userId: 'b', name: 'Bala' }]
  assert.deepStrictEqual(selfFirst(rows, 'me', (r) => ({ ...r, name: 'Me (You)' })).map((r) => r.name), ['Me (You)', 'Amma', 'Bala'])
  assert.deepStrictEqual(selfFirst(rows, null, (r) => r).map((r) => r.name), ['Amma', 'Gowthami', 'Bala'])
  assert.ok(isMe('ME', 'me') && !isMe('a', 'me') && !isMe(null, 'me'))
  ok('my own number shows first as “Me (You)” (never Invite)')
  const fc = read('src/app/find-contacts.tsx')
  assert.match(fc, /if \(!isMe\(item\.userId, useAuthStore\.getState\(\)\.userId\)\) \{\s*try \{ await contactsApi\.add/)
  assert.match(read('src/features/contacts/ExiContactPicker.tsx'), /selfFirst\(rows\.on\.filter\(f\)/)
  ok('opening “Me (You)” goes to Message yourself — never “add to contacts”')
  has(['r5.me.label', 'r5.me.sub'])
}

// ── Search "you" / "me" finds my own chat, first ───────────────────────────────────────────────────────
{
  const words = ['you', 'me', 'Me (You)', 'Message yourself', 'Gowthami']
  for (const q of ['you', 'YO', 'me', ' Me ', 'message', 'yours', 'gowth']) assert.ok(searchMeansMe(q, words), q)
  for (const q of ['y', 'bala', 'xyz', '']) assert.ok(!searchMeansMe(q, words), q)
  ok('“you”, “me”, “message yourself”, my name → me; one letter or others → not')
  assert.match(read('src/features/chat/search.ts'), /if \(myId && searchMeansMe\(q, \['you', 'me'[\s\S]{0,300}results\.push\(\{ kind: 'on', userId: myId, name: r5Now\('r5\.me\.label'\)/)
  assert.match(read('src/app/(tabs)/index.tsx'), /if \(q\) return \[\.\.\.list\]\.sort\(/)
  ok('the search shows my own chat first, even before I ever messaged myself')
}

// ── Add to contacts → success screen ───────────────────────────────────────────────────────────────────
{
  const save = read('src/app/contact/save.tsx')
  assert.match(save, /if \(o\.exi === 'failed'\) showSaveOutcome\(o, \{ extra \}\)\s*else setSaved\(/)
  assert.match(save, /if \(saved\) \{\s*return \(\s*<Screen/)
  const v = read('src/features/contacts/SavedContactView.tsx')
  for (const k of ["r5('r5.saved.title')", 'outcomeLines(o)', "startCall(o.userId!, 'AUDIO')", "rConNow('rcon.out.openSettings')"]) assert.ok(v.includes(k), k)
  has(['r5.saved.title', 'r5.saved.audio', 'r5.saved.video'])
  ok('saving a contact ends on a success screen: tick, name, number, where it was saved, Message / Audio / Video, Done')
}

// ── Select several chats ──────────────────────────────────────────────────────────────────────────────
{
  assert.deepStrictEqual(toggleKey(['a'], 'b'), ['a', 'b'])
  assert.deepStrictEqual(toggleKey(['a', 'b'], 'a'), ['b'])
  assert.deepStrictEqual(pinPlan(['a', 'b'], ['a'], 3), { action: 'pin', keys: ['b'], overLimit: false })
  assert.deepStrictEqual(pinPlan(['a', 'b'], ['a', 'b'], 3), { action: 'unpin', keys: ['a', 'b'], overLimit: false })
  assert.deepStrictEqual(pinPlan(['c', 'd'], ['a', 'b'], 3), { action: 'pin', keys: ['c'], overLimit: true })
  ok('Pin pins the unpinned ones up to the limit (says so when over); all pinned → Unpin')
  assert.strictEqual(mutePlan(['a', 'b'], (k) => k === 'a'), 'mute')
  assert.strictEqual(mutePlan(['a'], () => true), 'unmute')
  assert.strictEqual(archivePlan(['a', 'b'], ['a']), 'archive')
  assert.strictEqual(archivePlan(['a'], ['a']), 'unarchive')
  ok('Mute / Archive act on all; when all already are, they undo')
  assert.deepStrictEqual(blockable(['direct:u1', 'group:g', 'direct:ME'], 'me'), ['u1'])
  ok('Block only people (never groups or myself)')
  const home = read('src/app/(tabs)/index.tsx')
  // 21 Dec: rows now come wrapped (with Pinned / Recent Chats / Groups headers) as it.conv.
  assert.match(home, /onPress=\{pressRow\(it\.conv, \(\) => openConv\(it\.conv\)\)\} onLongPress=\{longPressRow\(it\.conv\)\} selected=\{selectedChats\.includes\(it\.conv\.key\)\}/)
  assert.match(home, /if \(selecting\) setSelectedChats\(\(sel\) => toggleKey\(sel, c\.key\)\); else open\(\)/)
  assert.match(home, /BackHandler\.addEventListener\('hardwareBackPress', \(\) => \{ setSelectedChats\(\[\]\); return true \}\)/)
  const bar = read('src/features/home/ChatSelectBar.tsx')
  for (const k of ['pinPlan(selected', 'mutePlan(selected', 'archivePlan(selected', 'leaveGroup(k.slice(6))', 'contactsApi.block(id)', "r5('r5.sel.moreOne')"]) assert.ok(bar.includes(k), k)
  has(['r5.sel.count', 'r5.sel.more', 'r5.sel.deleteTitle', 'r5.sel.deleteGroups', 'r5.sel.someFailed', 'r5.sel.block', 'r5.sel.moreOne'])
  ok('long-press selects, tap adds / removes, Back clears; bar: Pin · Mute · Archive · Delete · ⋮')
}

// ── Mentions filter ────────────────────────────────────────────────────────────────────────────────────
{
  const NOW = Date.parse('2026-12-06T08:00:00Z'), ago = (h: number) => new Date(NOW - h * 3600_000).toISOString()
  const by = {
    'group:g1': [{ fromMe: false, sentAt: ago(1), state: 'delivered', body: { mentions: ['ME'] } }, { fromMe: false, sentAt: ago(2), state: 'read', body: { mentions: ['me'] } }],
    'group:g2': [{ fromMe: false, sentAt: ago(5), state: 'read', body: { mentionAll: true } }],
    'group:g3': [{ fromMe: true, sentAt: ago(1), state: 'read', body: { mentions: ['me'] } }, { fromMe: false, sentAt: ago(1), state: 'read', body: { mentions: ['other'] } }],
    'group:g4': [{ fromMe: false, sentAt: ago(24 * 40), state: 'delivered', body: { mentions: ['me'] } }],
    'group:g5': [{ fromMe: false, sentAt: ago(1), state: 'delivered', deleted: true, body: { mentions: ['me'] } }],
  }
  assert.deepStrictEqual(mentionedChats(by, 'me', NOW), [{ key: 'group:g1', lastAt: NOW - 3600_000, unread: 1 }, { key: 'group:g2', lastAt: NOW - 5 * 3600_000, unread: 0 }])
  assert.deepStrictEqual(mentionedChats(by, null, NOW), [])
  ok('Mentions = chats where others @mentioned me or @everyone (30 days), unread count; not my own, not deleted')
  const home = read('src/app/(tabs)/index.tsx')
  assert.match(home, /if \(!q && filter === 'Mentions' && !mentionKeys\.has\(c\.key\)\) return false/)
  // 14 Dec (owner): Mentions / Unknown moved from the chips to the bottom bar.
  // 17 Dec (TC19): Unknown is back as a chip beside Favorites.
  // 28 Dec (owner's mockup): Unknown lives in the Lists ▾ menu.
  assert.ok(home.includes("(['All', 'Unread', 'Favorites'] as Filter[]).map((f) =>") && home.includes("label: t28h('t28.chip.unknown'), count: unreadUnknown"))
  assert.ok(read('src/features/home/homeTab.ts').includes("tab === 'mentions' ? 'Mentions'"))
  has(['r5.mentions'])
  ok('the “@ Mentions” chip filters the list and shows the unread count')
}

// ── Reply thumbnails ──────────────────────────────────────────────────────────────────────────────────
{
  assert.deepStrictEqual(replyThumbOf({ body: { transferId: 't', mimeType: 'image/jpeg' } }), { kind: 'media', video: false })
  assert.deepStrictEqual(replyThumbOf({ body: { transferId: 't', mimeType: 'video/mp4' } }), { kind: 'media', video: true })
  assert.deepStrictEqual(replyThumbOf({ body: { transferId: 't', mimeType: 'image/jpeg', viewOnce: true } }), { kind: 'icon', icon: 'image' })
  assert.deepStrictEqual(replyThumbOf({ body: { transferId: 't', mimeType: 'audio/mp4' } }), { kind: 'icon', icon: 'mic' })
  assert.deepStrictEqual(replyThumbOf({ body: { transferId: 't', mimeType: 'application/pdf' } }), { kind: 'icon', icon: 'document' })
  assert.deepStrictEqual(replyThumbOf({ body: { location: {} } }), { kind: 'icon', icon: 'location' })
  assert.strictEqual(replyThumbOf({ body: {} }), null)
  assert.strictEqual(replyThumbOf(undefined), null)
  ok('photo / video → its thumbnail; view-once → only an icon; voice, file, location → icons; text → none')
  assert.match(read('src/app/chat/[id].tsx'), /replyThumb\?\.kind === 'media' && replyTarget && <MediaThumb msg=\{replyTarget\} size=\{42\}/)
  ok('the reply quote in the bubble shows it')
}

// ── Disappearing-messages timer ───────────────────────────────────────────────────────────────────────
{
  const dm = read('src/app/chat/disappearing.tsx')
  assert.match(dm, /\{s === current \? ` \$\{r5\('r5\.dm\.current'\)\}` : ''\}/)
  assert.match(dm, /<Button title=\{r5\('r5\.dm\.cancel'\)\}[^\n]*onPress=\{\(\) => router\.back\(\)\} \/>/)
  assert.match(dm, /disabled=\{!id \|\| !changed\}/)
  assert.match(read('src/features/chat/r1123Ui.tsx'), /\{!!onPress && <Txt size="xs" weight="800" color=\{t\.colors\.primary\}[^\n]*r5\('r5\.dm\.change'\)/)
  has(['r5.dm.current', 'r5.dm.cancel', 'r5.dm.change'])
  ok('timer: “(Current)” on the one in use, Cancel · Update (Update only when changed), “Change timer” on the lines')
}

// ── Swipes ────────────────────────────────────────────────────────────────────────────────────────────
{
  assert.ok(isHorizontalSwipe(40, 10) && !isHorizontalSwipe(40, 30) && !isHorizontalSwipe(10, 0))
  assert.deepStrictEqual([rowSwipeAction(100), rowSwipeAction(-100), rowSwipeAction(50), rowSwipeAction(-79)], ['right', 'left', null, null])
  assert.deepStrictEqual([answerSwipeAction(-120), answerSwipeAction(120), answerSwipeAction(-40)], ['answer', 'decline', null])
  ok('only a clearly sideways drag swipes a row (lists still scroll); short drags do nothing')
  const calls = read('src/app/(tabs)/calls.tsx')
  assert.match(calls, /<SwipeRow disabled=\{selecting\} onRight=\{\(\) => startCall\(peer, item\.media\)\}[^\n]*\n\s*onLeft=\{\(\) => deleteIds\(ids\)\} leftIcon="trash">/)
  assert.match(calls, /<SwipeRow disabled=\{selecting \|\| g\.active\} onRight=\{\(\) => startGroupCall\(g\.groupId, g\.media\)\}/)
  assert.match(calls, /function deleteIds\(ids: string\[\]\) \{[\s\S]{0,200}Alert\.alert\(/)
  ok('Calls: swipe right calls back, left deletes (asks first); not while selecting or on a live group call')
  const ov = read('src/features/calls/CallOverlay.tsx')
  // 15 Dec (TC3): the slide handle was removed — one Decline + one Accept only.
  assert.ok(!ov.includes('<SwipeToAnswer'))
  assert.match(ov, /label=\{tr\('call\.accept'\)\} onPress=\{acceptIncoming\}/)
  has(['r5.call.swipeHint'])
  ok('incoming call: slide up to answer, down to decline (buttons still there)')
}

// ── Channels under Status ─────────────────────────────────────────────────────────────────────────────
{
  const C = (id: string, o: Partial<{ myRole: 'OWNER' | 'ADMIN' | null; following: boolean; lastPostAt: string | null; closedAt: string | null }>) =>
    ({ id, name: id, description: '', verified: false, followers: 1, myRole: null, following: true, muted: false, lastPostAt: null, createdAt: '2026-11-01T00:00:00Z', ...o })
  const list = [C('old', { lastPostAt: '2026-12-01T00:00:00Z' }), C('new', { lastPostAt: '2026-12-05T00:00:00Z' }), C('mine', { myRole: 'OWNER', following: false, lastPostAt: '2026-11-20T00:00:00Z' }),
    C('notFollowed', { following: false }), C('closedFollowed', { closedAt: '2026-12-02T00:00:00Z' }), C('closedMine', { myRole: 'ADMIN', closedAt: '2026-12-02T00:00:00Z' })]
  assert.deepStrictEqual(channelsForStatus(list).map((c) => c.id), ['mine', 'closedMine', 'new', 'old'])
  ok('Channels under Status: mine first (with admin tools), then followed by newest post; closed ones only for their admins')
  // 17 Dec (TC20): Channels left the Status tab (own bottom tab now).
  assert.doesNotMatch(read('src/features/status/StatusList.tsx'), /<ChannelsUnderStatus \/>/)
  const cu = read('src/features/status/ChannelsUnderStatus.tsx')
  assert.match(cu, /\{!!c\.myRole && !c\.closedAt && \(/)
  assert.match(cu, /params: \{ id: c\.id, compose: '1' \}/)
  assert.match(read('src/app/channel/[id].tsx'), /autoFocus=\{compose === '1'\}/)
  has(['r5.ch.title', 'r5.ch.explore', 'r5.ch.empty', 'r5.ch.admin', 'r5.ch.noPosts', 'r5.ch.newUpdate'])
  ok('“New update” on my channels opens the channel with the update box ready')
}

// ── Scheduled status ──────────────────────────────────────────────────────────────────────────────────
{
  const NOW = Date.parse('2026-12-06T08:00:00Z')
  assert.ok(scheduleOk(new Date(NOW + 2 * 3600_000), NOW))
  assert.ok(!scheduleOk(new Date(NOW + 10_000), NOW))
  assert.ok(!scheduleOk(new Date(NOW + 8 * 86400_000), NOW))
  assert.ok(isScheduled('2026-12-06T10:00:00Z', NOW) && !isScheduled('2026-12-06T07:00:00Z', NOW))
  setStatusPublishAt(new Date(NOW + 3600_000)); assert.strictEqual(statusPublishAt(), '2026-12-06T09:00:00.000Z')
  setStatusPublishAt(null); assert.strictEqual(statusPublishAt(), undefined)
  ok('a time 1 minute to 7 days ahead; nothing set = post now')
  const model = read('src/features/status/model.ts')
  assert.strictEqual(model.split('publishAt: statusPublishAt()').length - 1, 3)
  const cs = read('src/features/status/ComposeStatus.tsx')
  assert.match(cs, /setStatusPublishAt\(at\)\s*try \{ await post\(\) \} finally \{ setStatusPublishAt\(null\) \}/)
  assert.match(read('src/features/status/StatusList.tsx'), /r5\('r5\.ss\.label', \{ when: formatWhen\(nextScheduled, locale\) \}\)/)
  has(['r5.ss.schedule', 'r5.ss.bad', 'r5.ss.done', 'r5.ss.label'])
  ok('⏰ next to Post schedules text, photo and video statuses; My status shows “Scheduled · time”')
}

// ── Status rings, chat themes, Instagram cards ────────────────────────────────────────────────────────
{
  const rings = ringsByAuthor([{ authorId: 'A', own: false, unseen: 2 }, { authorId: 'b', own: false, unseen: 0 }, { authorId: 'me', own: true, unseen: 0 }])
  assert.strictEqual(ringFor(rings, { kind: 'direct', peerId: 'a' }, 'me'), 'unseen')
  assert.strictEqual(ringFor(rings, { kind: 'direct', peerId: 'B' }, 'me'), 'seen')
  assert.strictEqual(ringFor(rings, { kind: 'direct', peerId: 'c' }, 'me'), null)
  assert.strictEqual(ringFor(rings, { kind: 'group', peerId: 'a' }, 'me'), null)
  assert.strictEqual(ringFor(rings, { kind: 'direct', peerId: 'me' }, 'me'), null)
  assert.strictEqual(ringFor(ringsByAuthor([{ authorId: 'ME', own: false, unseen: 1 }]), { kind: 'direct', peerId: 'me' }, 'Me'), null)
  const home = read('src/app/(tabs)/index.tsx')
  assert.match(home, /ring && !isLocked \? routerRing\.push\(\{ pathname: '\/status\/view', params: \{ author: conv\.peerId \} \}\)/)
  assert.match(home, /borderColor: ring === 'unseen' \? '#22C55E' : t\.colors\.textFaint/)
  ok('status rings: green until seen, grey after; tapping the photo opens their status (not on groups, me or locked chats)')

  assert.strictEqual(CHAT_THEMES.length, 12)
  assert.strictEqual(new Set(CHAT_THEMES.map((x) => x.id)).size, 12)
  const fb = ['#000', '#111'] as const
  assert.deepStrictEqual(bubbleColors({ 'direct:a': 'ocean' }, 'rose', 'direct:a', fb), themeById('ocean')!.bubble)
  assert.deepStrictEqual(bubbleColors({}, 'rose', 'direct:b', fb), themeById('rose')!.bubble)
  assert.deepStrictEqual(bubbleColors({ 'direct:a': 'gone' }, null, 'direct:a', fb), fb)
  assert.match(read('src/app/chat/[id].tsx'), /<LinearGradient colors=\{mineColors\}/)
  assert.match(read('src/app/wallpaper.tsx'), /CHAT_THEMES\.map\(\(th\) => \(/)
  ok('12 chat themes (wallpaper + my bubble colour), per chat or for all chats; unknown → app default')

  assert.deepStrictEqual(instagramOf('https://www.instagram.com/reel/C9abcDEF12/?igsh=x'), { kind: 'reel', id: 'C9abcDEF12', url: 'https://www.instagram.com/reel/C9abcDEF12/?igsh=x', embed: 'https://www.instagram.com/reel/C9abcDEF12/embed/' })
  assert.strictEqual(instagramOf('https://instagram.com/p/AbCdE12345')?.kind, 'post')
  assert.strictEqual(instagramOf('https://www.instagram.com/reels/AbCdE12345/')?.kind, 'reel')
  assert.strictEqual(instagramOf('https://evil.com/instagram.com/reel/AbCdE12345'), null)
  assert.strictEqual(instagramOf('https://www.instagram.com.evil.io/reel/AbCdE12345'), null)
  assert.strictEqual(instagramOf('https://www.instagram.com/someuser/'), null)
  assert.strictEqual(instagramOf('https://evil.io/go?u=https://www.instagram.com/reel/AbCdE12345/'), null)
  assert.strictEqual(instagramCardOf({ text: 'see https://www.instagram.com/reel/AbCdE12345/ !', transferId: 't' }), null)
  assert.strictEqual(instagramCardOf({ text: 'see https://www.instagram.com/reel/AbCdE12345/' })?.id, 'AbCdE12345')
  const ig = read('src/features/chat/InstagramCard.tsx')
  assert.match(ig, /instagram\\\.com\|cdninstagram\\\.com\|fbcdn\\\.net/)
  assert.match(ig, /if \(!ok && \/\^https\?:/)   // only web links go out to the browser; app/intent links from the page are dropped
  assert.match(read('src/app/chat/[id].tsx'), /!youtubeCardOf\(msg\.body\) && !instagramCardOf\(msg\.body\) && <LinkCard/)
  has(['r5.ring.view', 'r5.th.title', 'r5.th.default', 'r5.ig.reel', 'r5.ig.post', 'r5.ig.open'])
  ok('Instagram reel / post links → card that plays over the chat; only instagram.com (look-alikes refused); other pages open outside')
}
{
  // Scheduled status going live: the author's "now live" push opens Status; the frame refreshes it.
  assert.match(read('src/core/push/push.ts'), /case 'status\.new':\n\s*case 'status\.live':[^\n]*\n\s*router\.push\('\/status'\)/)
  assert.match(read('src/core/AppServices.tsx'), /type === 'status\.new' \|\| type === 'status\.like' \|\| type === 'status\.live'/)
  ok('scheduled status going live: "now live" push opens Status; contacts\' and author\'s lists refresh')
}
console.log(`\nowner-1206: ${n} checks passed`)
