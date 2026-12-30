import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { selfPublished } from '../src/features/chat/keyStatus'
import { groupCallRow, groupRowsFor, groupCallCards, mergeNewestFirst, type GroupCallItem } from '../src/features/calls/groupCallHistory'
import { r5Strings } from '../src/core/i18n/extra/r1205'
import { retryDelayMs } from '../src/features/chat/mediaRetry'
import { inImageQueue, usableImage, photoRetryDelay, MAX_PARALLEL } from '../src/core/http/imageLoad'
import { youtubeVideoId } from '../src/features/security/youtubeLink'
import { rowKey, callIdsFor, toggleKey, type CallLogRow } from '../src/features/calls/groupCallHistory'
import { sortAlbums } from '../src/features/status/albumModel'
import { trayKeyOf } from '../src/features/chat/trayModel'
import { parseGroupEvent, toMembershipEntry, groupChangeOf, changeText } from '../src/features/groups/groupModel'
import { capMedia, MAX_MEDIA_PER_SEND } from '../src/features/chat/attachLimit'

// 5 Dec owner round: keys status, group call history, splash, …
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

// ── "Your keys on the server (this device): NOT published" ───────────────────────────────────────────────
{
  const list = [{ id: 'web', current: false, keyVersion: 3 }, { id: 'phone', current: true, keyVersion: 2 }]
  assert.strictEqual(selfPublished(list, 'phone'), true)
  assert.strictEqual(selfPublished([{ id: 'phone', current: true, keyVersion: 0 }], 'phone'), false)
  assert.strictEqual(selfPublished(null, 'phone'), null)
  assert.strictEqual(selfPublished([{ id: 'x', current: false, keyVersion: 1 }], 'phone'), null)
  // Falls back to the id when the server didn't mark "current".
  assert.strictEqual(selfPublished([{ id: 'phone', current: false, keyVersion: 1 }], 'phone'), true)
  ok('this device\'s key state comes from the device list (keyVersion), not the own-account bundle lookup')
  const verify = read('src/app/verify/[id].tsx')
  assert.ok(!/ours\.devices\.find\(\(d\) => d\.deviceId === myDeviceId\)/.test(verify), 'no longer looks for this device in a list that never has it')
  assert.ok(/selfPublished\(myList, myDeviceId\)/.test(verify))
  assert.ok(/ensureKeys\(myId, myDeviceId, \{ force: tick > 0 \}\)/.test(verify), 'Re-check publishes again')
  ok('verify screen: Re-check really republishes; a missing bundle is republished once on open')
  const svc = read('src/core/AppServices.tsx')
  assert.ok(/selfPublished\(list, keysDeviceId\) === false \? ensureKeys\(keysUserId, keysDeviceId, \{ force: true \}\)/.test(svc))
  ok('app start: if the server has no keys for this device, publish again')
}

// ── Group calls in Calls and in the group ───────────────────────────────────────────────────────────────
{
  const me = 'me'
  const base: GroupCallItem = { id: 'c1', groupId: 'g1', groupName: 'Team', startedBy: 'bob', media: 'AUDIO', state: 'ENDED',
    createdAt: '2026-12-05T10:00:00Z', endedAt: '2026-12-05T10:05:00Z', joined: false, myDurationMs: 0, peakParticipants: 2 }
  const missed = groupCallRow(base, me)
  assert.strictEqual(missed.missed, true); assert.strictEqual(missed.outgoing, false)
  const joined = groupCallRow({ ...base, id: 'c2', joined: true, myDurationMs: 125_000 }, me)
  assert.strictEqual(joined.missed, false); assert.strictEqual(joined.durationMs, 125_000)
  const mine = groupCallRow({ ...base, id: 'c3', startedBy: me, joined: true }, me)
  assert.strictEqual(mine.outgoing, true); assert.strictEqual(mine.missed, false)
  const live = groupCallRow({ ...base, id: 'c4', state: 'ACTIVE', endedAt: null }, me)
  assert.strictEqual(live.active, true); assert.strictEqual(live.missed, false, 'an ongoing call is not missed')
  assert.strictEqual(groupCallRow({ ...base, media: 'VIDEO' }, me).media, 'VIDEO')
  ok('missed / joined / started by me / ongoing')

  const items: GroupCallItem[] = [
    { ...base, id: 'a', createdAt: '2026-12-05T12:00:00Z' },
    { ...base, id: 'b', createdAt: '2026-12-05T11:00:00Z', startedBy: me, joined: true },
    { ...base, id: 'c', createdAt: '2026-12-05T09:00:00Z', joined: true },
  ]
  assert.deepStrictEqual(groupRowsFor(items, 'all', me).map((r) => r.id), ['a', 'b', 'c'])
  assert.deepStrictEqual(groupRowsFor(items, 'missed', me).map((r) => r.id), ['a'])
  assert.deepStrictEqual(groupRowsFor(items, 'outgoing', me).map((r) => r.id), ['b'])
  assert.deepStrictEqual(groupRowsFor(undefined, 'all', me), [])
  ok('Calls tab filters (All / Missed / Outgoing) include group calls')

  const direct = [{ at: '2026-12-05T11:30:00Z', id: 'd1' }, { at: '2026-12-05T08:00:00Z', id: 'd2' }]
  const merged = mergeNewestFirst(direct, groupRowsFor(items, 'all', me))
  assert.deepStrictEqual(merged.map((r) => r.id), ['a', 'd1', 'b', 'c', 'd2'])
  ok('1:1 and group calls merge newest first')

  const cards = groupCallCards([...items, { ...base, id: 'live', state: 'ACTIVE', createdAt: '2026-12-05T13:00:00Z' }], me)
  assert.deepStrictEqual(cards.map((c) => c.id), ['c', 'b', 'a'], 'oldest first, ongoing call not a card')
  assert.deepStrictEqual(cards.map((c) => c.direction), ['incoming', 'outgoing', 'missed'])
  assert.ok(cards.every((c) => c.group === true))
  ok('group chat call cards: ended calls only, oldest first, marked as group')

  const chat = read('src/app/chat/[id].tsx')
  assert.ok(/useGroupCallCardMessages\(key, isGroup \? \(id \?\? null\) : null\)/.test(chat))
  assert.ok(/if \(isGroup\) startGroupCall\(id!, cc\.media\)/.test(chat), 'tapping a group call card calls the group')
  const calls = read('src/app/(tabs)/calls.tsx')
  assert.ok(/callsApi\.groupHistory\(100\)/.test(calls) && /mergeNewestFirst\(directRows, groupRowsFor\(groupQ\.data, filter, myId\)\)/.test(calls))
  assert.ok(/joinGroupCall\(g\.id, g\.groupId, g\.media\)/.test(calls), 'ongoing group call row joins it')
  const api = read('src/modules/calls.ts')
  assert.ok(api.includes("'/group-calls/history'") && api.includes('`/groups/${groupId}/calls`'))
  ok('wired: Calls tab, group chat cards, API paths')

  for (const lang of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(r5Strings.en) as (keyof typeof r5Strings.en)[]) assert.ok(r5Strings[lang][k]?.trim(), `${lang} ${k}`)
  ok('new strings in English, Telugu, Tamil and Hindi')
}

// ── Opening screen: no bare logo first ─────────────────────────────────────────────────────────────────
{
  const cfg = read('app.config.ts')
  assert.ok(/'expo-splash-screen', \{ image: '\.\/assets\/splash-blank\.png'/.test(cfg), 'system launch screen has no logo')
  assert.ok(!/splash-logo\.png/.test(cfg.split('expo-splash-screen')[1].split('\n')[0]))
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets/splash-blank.png')))
  const png = fs.readFileSync(path.join(__dirname, '..', 'assets/splash-blank.png'))
  assert.strictEqual(png.readUInt32BE(16), 1024); assert.strictEqual(png.readUInt8(25), 6, 'RGBA (transparent)')
  const root = read('src/app/_layout.tsx')
  assert.ok(/<BrandIntro /.test(root), 'the opening screen (logo, name, Made in India) is still shown')
  ok('opening: plain black system screen, then logo + name + Made in India')
}

// ── Photos that failed (offline / busy server) try again ───────────────────────────────────────────────
async function photos() {
  assert.deepStrictEqual([0, 1, 2, 3].map(retryDelayMs), [4000, 15000, 60000, null])
  assert.deepStrictEqual([0, 1, 2, 3].map(photoRetryDelay), [3000, 10000, 30000, null])
  const att = read('src/features/chat/attachments.ts')
  assert.ok(/useRetryWhileFailed\(error && !uri, attempt/.test(att), 'chat media retries')
  assert.ok(/onConnectivityRestored\(retry\)/.test(att), 'and again when the connection comes back')
  assert.ok(/\[transferId, fileName, localUri, forced, attempt\]/.test(att))
  ok('chat photos/videos/files: retry after 4 s, 15 s, 60 s and when back online')

  assert.strictEqual(usableImage(new Uint8Array(0)), false)
  assert.strictEqual(usableImage(new Uint8Array(10)), false)
  assert.strictEqual(usableImage(null), false)
  assert.strictEqual(usableImage(new Uint8Array(2048)), true)
  let running = 0, peak = 0
  const jobs = Array.from({ length: 12 }, (_, i) => inImageQueue(async () => {
    running++; peak = Math.max(peak, running)
    await new Promise((r) => setTimeout(r, 5 + (i % 3)))
    running--
    return i
  }))
  const done = await Promise.all(jobs)
  assert.deepStrictEqual(done, Array.from({ length: 12 }, (_, i) => i))
  assert.ok(peak <= MAX_PARALLEL && peak > 1, `at most ${MAX_PARALLEL} at once (peak ${peak})`)
  // A failing job frees its slot.
  await assert.rejects(inImageQueue(async () => { throw new Error('x') }))
  assert.strictEqual(await inImageQueue(async () => 'after'), 'after')
  ok('profile/group photos: at most 4 downloads at once, empty answers rejected, a failure frees its slot')
  const fresh = read('src/features/contacts/avatarFresh.ts'), av = read('src/hooks/useAvatar.ts')
  assert.ok(/if \(!usableImage\(res\.data\)\) throw/.test(fresh) && /retry\.fail\(\)/.test(fresh) && /retry\.attempt\]/.test(fresh))
  assert.strictEqual((av.match(/retry\.fail\(\)/g) ?? []).length, 3, 'user, group and community images')
  ok('avatars: retried instead of staying as initials')

  const store = read('src/features/chat/messageStore.ts')
  assert.ok(/if \(myId && !rkeys\) \{ scheduleKeyRetry\(\); return \}/.test(store), 'no keys readable now = leave messages on the server')
  const at = store.indexOf('if (myId && !rkeys)'), sync = store.indexOf('await messagingApi.sync(100)')
  assert.ok(at > 0 && at < sync, 'checked before anything is fetched or acknowledged')
  ok('texts: never acknowledged as unreadable while this phone\'s keys can\'t be read')
}

// ── Stickers ─────────────────────────────────────────────────────────────────────────────────────────────
{
  const chat = read('src/app/chat/[id].tsx')
  assert.ok(/style=\{\{ flexGrow: 0, flexShrink: 0 \}\}/.test(chat), 'the row of packs keeps its height')
  const pick = chat.slice(chat.indexOf('function StickerPicker('))
  assert.ok(/: p && \(\s*\/\/[^\n]*\n\s*<ScrollView style=\{\{ flex: 1 \}\} nestedScrollEnabled/.test(pick), 'a pack scrolls')
  assert.ok(!/: p && \(\s*<View style=\{\{ flexDirection: 'row', flexWrap: 'wrap'/.test(pick))
  ok('sticker packs scroll; choosing a pack no longer hides the row above')
}

// ── YouTube links play inside the app ───────────────────────────────────────────────────────────────────
{
  const id = 'dQw4w9WgXcQ'
  for (const u of [`https://www.youtube.com/watch?v=${id}`, `https://youtu.be/${id}?si=abc`, `youtube.com/watch?v=${id}&t=30`, `https://m.youtube.com/watch?v=${id}`,
    `https://www.youtube.com/shorts/${id}`, `https://music.youtube.com/watch?v=${id}`, `https://www.youtube.com/embed/${id}`, `https://www.youtube.com/live/${id}`])
    assert.strictEqual(youtubeVideoId(u), id, u)
  for (const u of ['https://www.youtube.com/@channel', 'https://www.youtube.com/playlist?list=PL1', 'https://youtube.com.evil.xyz/watch?v=' + id, 'https://example.com/watch?v=' + id,
    'https://www.youtube.com/watch?v=short', 'javascript:alert(1)', 'not a url', `https://youtu.be/${id}x`])
    assert.strictEqual(youtubeVideoId(u), null, u)
  const store = read('src/features/security/linkGuardStore.ts')
  assert.ok(/const videoId = youtubeVideoId\(target\)/.test(store) && /pathname: '\/player', params: \{ kind: 'youtube'/.test(store))
  for (const bad of ['fetch(', 'axios', 'core/http', '/api/']) assert.ok(!read('src/features/security/youtubeLink.ts').includes(bad))
  ok('YouTube video links (watch, youtu.be, shorts, music, embed, live) open the in-app player; look-alikes don\'t')
}

// ── Menus (owner mockups) ────────────────────────────────────────────────────────────────────────────────
{
  const chat = read('src/app/chat/[id].tsx')
  const menu = chat.slice(chat.indexOf('const menuItems:'), chat.indexOf('const peerKeyId'))
  for (const gone of ["'chat.menu.groupInfo'", "'chat.menu.media'", "'chat.menu.mute'", "'chat.menu.pin'", "'chat.menu.favorite'", "'chat.lockChat'",
    "label: `${tr('chat.disappearing')}", "'chat.menu.encryption'", "'par.reportGroup'", "'chat.menu.exitGroup'"]) // 12 Dec (owner): Block is back in ⋮
    assert.ok(!menu.includes(gone), 'not in ⋮ any more: ' + gone)
  for (const kept of ["par('par.searchInChat')", "tr('chat.menu.restrict')", "tr('chat.menu.challenge')", "wt('wallpaper.menu')", "'r8.acp.menuOn'", "r8('r8.rem.list')", "tr('chat.menu.clear')"])
    assert.ok(menu.includes(kept), 'still in ⋮: ' + kept)
  assert.ok(/\.\.\.\(isSelf \? \[\{ icon: 'star-outline' as const, label: par\('par\.starred'\)/.test(menu), 'your own notes keep Starred / Export (no Contact info)')
  ok('chat ⋮ menu: Search, Restrict, Challenge, Wallpaper, Advanced chat privacy, Reminders, Clear chat')

  const contact = read('src/app/contact/[id].tsx')
  // 12 Dec (owner): the Notifications / Mute / Pin / Favorites box was removed from Contact info.
  for (const k of ["rc('rcon.info.media')", "rc('rcon.info.lock')", "rc('rcon.info.disappearing')",
    "tr('chat.menu.encryption')", "par('par.starred')", "par('par.export')", "par('par.reportUser')"]) assert.ok(contact.includes(k), 'Contact info has ' + k)
  assert.ok(/borderWidth: 1\.5, borderColor: t\.colors\.primary \}\}>\s*<ToggleItem icon=\{locked/.test(contact), 'Lock / Disappearing / Encryption outlined together')
  const group = read('src/app/group/[id].tsx')
  for (const k of ["tr('chat.menu.media')", "q('qgroup.mute.row')", "r23('rc23.dm.row')", "r23('rc23.lock.row')", "tr('chat.menu.pin')", "tr('chat.menu.favorite')",
    "par('par.starred')", "par('par.export')", "par('par.reportGroup')", "tr('group.leave')"]) assert.ok(group.includes(k), 'Group info has ' + k)
  assert.ok(/togglePin\(chatKey\)/.test(group) && /toggleFavorite\(chatKey\)/.test(group))
  ok('everything taken out of ⋮ is in Contact info / Group info')

  const attach = chat.slice(chat.indexOf('function AttachSheet('), chat.indexOf('function AttachSheet(') + 2500)
  assert.ok(!attach.includes("'chat.attach.sticker'") && !attach.includes("'chat.attach.game'"))
  for (const k of ['gallery', 'camera', 'document', 'location', 'contact', 'poll']) assert.ok(attach.includes(`key: '${k}'`))
  ok('attachment sheet: no Stickers or Games')

  assert.ok(/onPress=\{\(\) => \{ void pickImage\(true\) \}\} onLongPress=\{\(\) => setVideoNoteOpen\(true\)\} delayLongPress=\{350\}/.test(chat))
  assert.ok(/<Ionicons name="camera-outline" size=\{23\}/.test(chat) && !/<Ionicons name="videocam-outline" size=\{23\} color=\{t\.colors\.textMuted\} \/>/.test(chat), 'composer button is a camera')
  ok('composer: camera button — tap = photo, hold = round video message')

  const sc = read('src/app/settings/security-center.tsx')
  assert.ok(!sc.includes("g('sc.more')") && !sc.includes("'sc.twoStep'"))
  assert.ok(/\{!!staff\.data && \(/.test(sc))
  ok('Security centre: "More protection" removed (staff keep the admin link)')
}

// ── 19:55 list ──────────────────────────────────────────────────────────────────────────────────────────
{
  // Call log: select and delete (one, several, a folded "Missed (3)" row, a group call).
  const rows: CallLogRow[] = [
    { kind: 'direct', ids: ['c1'], call: { id: 'c1' } },
    { kind: 'direct', ids: ['m1', 'm2', 'm3'], call: { id: 'm1' } },
    { kind: 'group', id: 'g1', groupId: 'grp', groupName: 'Team', media: 'AUDIO', at: '2026-12-05T10:00:00Z', outgoing: false, missed: true, active: false, durationMs: 0 },
  ]
  assert.deepStrictEqual(rows.map(rowKey), ['d:c1', 'd:m1', 'g:g1'])
  assert.deepStrictEqual(callIdsFor(rows, ['d:m1', 'g:g1']), ['m1', 'm2', 'm3', 'g1'])
  assert.deepStrictEqual(callIdsFor(rows, ['d:c1', 'd:c1']), ['c1'])
  assert.deepStrictEqual(callIdsFor(rows, []), [])
  assert.deepStrictEqual(toggleKey(toggleKey([], 'd:c1'), 'd:c1'), [])
  const calls = read('src/app/(tabs)/calls.tsx'), details = read('src/app/call/details.tsx'), api = read('src/modules/calls.ts')
  assert.ok(api.includes("'/calls/history/delete', { ids }") && api.includes("'/calls/history/clear'"))
  assert.ok(/onLongPress=\{\(\) => setSel\(\(k\) => toggleKey\(k, key\)\)\}/.test(calls) && /callsApi\.deleteFromLog\(ids\)/.test(calls) && /callsApi\.clearLog\(\)/.test(calls))
  assert.ok(/onPress=\{\(\) => \(selecting \? setSel\(\(k\) => toggleKey\(k, key\)\) : startCall/.test(calls), 'while selecting, the call button selects instead of calling')
  assert.ok(/callsApi\.deleteFromLog\(ids\)/.test(details) && /c\.state === 'ENDED' && \(/.test(details))
  ok('call log: long-press to select, Delete / Select all / Clear call log; Delete in call details')

  // Delete chat wording.
  const ui = read('src/core/i18n/extra/ui.ts'), strings = read('src/core/i18n/strings.ts')
  assert.ok(!/keeps their copy|other person keeps|other side keeps/i.test(ui + strings))
  assert.ok(ui.includes('"All messages in this chat will be deleted."') && strings.includes("'All messages in this chat will be deleted.'"))
  ok('delete / clear chat: "All messages in this chat will be deleted." (no "the other person keeps a copy")')

  // Add status: a photo that is on the phone opens.
  const cs = read('src/features/status/ComposeStatus.tsx')
  const pick = cs.slice(cs.indexOf('async function pickFromGrid'), cs.indexOf('function onMusic'))
  assert.ok(/if \(direct\) \{\s*if \(pickedFileMissing\(uri\)\)/.test(pick), 'file:// / content:// from the grid: no details lookup')
  assert.ok(pick.indexOf('getAssetInfoAsync') > pick.indexOf('} else {'), 'details are only asked for other kinds of address')
  ok('Add status: a photo on the phone is not reported as "no longer on your phone"')

  // Gallery albums inside the app.
  const al = sortAlbums([{ id: '1', title: 'Instagram', count: 40 }, { id: '2', title: 'Camera', count: 10 }, { id: '3', title: 'Empty', count: 0 }, { id: '4', title: 'Screenshots', count: 3 }, { id: '5', title: 'Big', count: 99 }])
  assert.deepStrictEqual(al.map((a) => a.title), ['Camera', 'Screenshots', 'Big', 'Instagram'])
  const smp = read('src/features/status/StatusMediaPicker.tsx')
  assert.ok(/\.\.\.\(q\.album \? \{ album: q\.album \} : \{\}\)/.test(smp) && /galleryQuery\(mode, filter, Date\.now\(\), shots, album\?\.id \?\? null\)/.test(smp) && /MediaLibrary\.getAlbumsAsync/.test(smp))
  const header = smp.slice(smp.indexOf("sx('sx.add.recents')}</Txt>") - 600, smp.indexOf("sx('sx.add.recents')}</Txt>") + 400)
  assert.ok(!header.includes('onPress={onBrowse}'), '"All photos" in the grid header no longer opens Google Photos')
  ok('gallery: albums chosen inside ExiWave (Recents ▾), not the Google Photos picker')

  // App icon number.
  assert.strictEqual(trayKeyOf({ type: 'message.new', senderId: 'u1', groupId: '' }), 'direct:u1')
  assert.strictEqual(trayKeyOf({ type: 'message.new', senderId: 'u1', groupId: 'g9' }), 'group:g9')
  assert.strictEqual(trayKeyOf({ type: 'call.missed', senderId: 'u1' }), null, 'missed calls stay')
  assert.strictEqual(trayKeyOf(undefined), null)
  const svc = read('src/core/AppServices.tsx'), notifier = read('src/features/chat/notifier.ts')
  assert.ok(/if \(s === 'active'\) \{ scheduleSync\(\); setTimeout\(tidyTray, 2500\) \}/.test(svc) && /setTimeout\(tidyTray, 6000\)/.test(svc))
  assert.ok(/if \(key && !\(unreadByKey\[key\] > 0\)\)/.test(notifier) && /setUnreadBadge\(total\)/.test(notifier))
  ok('app icon number: notifications for chats already read are cleared when the app opens')

  // Profile photos.
  const list = read('src/app/(tabs)/index.tsx'), contact = read('src/app/contact/[id].tsx'), group = read('src/app/group/[id].tsx'), root = read('src/app/_layout.tsx')
  assert.ok(/usePhotoUi\.getState\(\)\.openQuick\(/.test(list) && /usePhotoUi\.getState\(\)\.openFull\(\{ kind: 'direct'/.test(contact) && /usePhotoUi\.getState\(\)\.openFull\(\{ kind: 'group'/.test(group))
  assert.ok(/<ProfilePhotoHost \/>/.test(root))
  const pp = read('src/features/contacts/ProfilePhoto.tsx')
  for (const k of ["'r5.pp.message'", "'r5.pp.audio'", "'r5.pp.video'", "'r5.pp.info'"]) assert.ok(pp.includes(k))
  assert.ok(/onPress=\{changePhoto\}/.test(group), 'admins still change the group photo (camera button)')
  ok('profile photos open (chat list → quick card with Message/Audio/Video/Info; Contact/Group info → full screen with the name)')
}

let finished = false

// ── Group name / description / photo changes show in the group (5 Dec) ───────────────────────────────────────
{
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o), 'utf8').toString('base64')
  const G = 'AAAAAAAA-0000-0000-0000-000000000001', A = 'BBBBBBBB-0000-0000-0000-000000000002', ME = 'cccccccc-0000-0000-0000-000000000003'
  const p = parseGroupEvent(b64({ groupId: G, event: 'group.updated', actorId: A, subjectId: null, detail: { name: 'Best Frnds' } }))
  assert.deepStrictEqual(p?.detail, { name: 'Best Frnds' })
  const e = toMembershipEntry('env1', '2026-12-05T10:00:00Z', p)
  assert.ok(e && e.kind === 'changed' && e.change?.field === 'name')
  ok('a "group.updated" event with a new name becomes a chat line')
  // Old servers / "nothing changed" (no detail): no line, but still parsed (refresh signal).
  const bare = parseGroupEvent(b64({ groupId: G, event: 'group.updated', actorId: A }))
  assert.ok(bare && !bare.detail)
  assert.strictEqual(toMembershipEntry('env2', '2026-12-05T10:00:00Z', bare), null)
  assert.strictEqual(toMembershipEntry('env3', 'x', parseGroupEvent(b64({ groupId: G, event: 'group.updated', actorId: A, detail: { colour: 'red' } }))), null)
  ok('no detail / unknown detail → no line (old servers, same name saved again)')
  assert.deepStrictEqual(groupChangeOf({ description: '0' }), { field: 'description', removed: true })
  assert.deepStrictEqual(groupChangeOf({ photo: 'set' }), { field: 'photo', removed: false })
  assert.deepStrictEqual(groupChangeOf({ onlyAdminsPost: 'true' }), { field: 'onlyAdminsPost', on: true })
  assert.deepStrictEqual(groupChangeOf({ onlyAdminsInvite: 'false' }), { field: 'onlyAdminsInvite', on: false })
  assert.strictEqual(groupChangeOf({ name: '   ' }), null)
  ok('description / photo / who-can-send / who-can-add are read from the event')
  const long = parseGroupEvent(b64({ groupId: G, event: 'group.updated', actorId: A, detail: { name: 'x'.repeat(500), n: 5 } }))
  assert.strictEqual(long?.detail?.name.length, 120); assert.ok(!('n' in (long?.detail ?? {})))
  ok('detail is capped (120 chars) and non-text values are dropped')
  assert.deepStrictEqual(changeText({ field: 'name', value: 'X' }, A.toLowerCase(), ME), { key: 'r5.gev.name', value: 'X' })
  assert.deepStrictEqual(changeText({ field: 'name', value: 'X' }, ME, ME.toUpperCase()), { key: 'r5.gev.youName', value: 'X' })
  assert.strictEqual(changeText({ field: 'photo', removed: true }, ME, ME).key, 'r5.gev.youPhotoRemoved')
  assert.strictEqual(changeText({ field: 'onlyAdminsPost', on: false }, A.toLowerCase(), ME).key, 'r5.gev.allSend')
  ok('"Bala changed…" for others, "You changed…" for me')
  const keys = ['name', 'youName', 'desc', 'youDesc', 'descRemoved', 'youDescRemoved', 'photo', 'youPhoto', 'photoRemoved', 'youPhotoRemoved', 'adminsSend', 'youAdminsSend', 'allSend', 'youAllSend', 'adminsAdd', 'youAdminsAdd', 'allAdd', 'youAllAdd']
  for (const lang of ['en', 'te', 'ta', 'hi'] as const) for (const k of keys) {
    const v = (r5Strings as Record<string, Record<string, string>>)[lang]['r5.gev.' + k]
    assert.ok(v, lang + ' r5.gev.' + k)
    if (k.startsWith('you')) assert.ok(!v.includes('{actor}'), lang + ' ' + k); else assert.ok(v.includes('{actor}'), lang + ' ' + k)
    if (k === 'name' || k === 'youName') assert.ok(v.includes('{name}'), lang + ' ' + k)
  }
  ok('the change lines exist in English, Telugu, Tamil and Hindi')
  const ms = read('src/features/chat/messageStore.ts'), me = read('src/features/groups/membershipEvents.ts')
  assert.match(ms.slice(ms.indexOf('function onGroupEvent')), /^[\s\S]*?queryKey: \['groups'\][\s\S]*?\n}/)
  assert.match(me, /realtime\.on[\s\S]*queryKey: \['groups'\]/)
  ok('a group event refreshes the chat list too (new name / photo show there)')
  assert.match(read('src/features/groups/MembershipLine.tsx'), /changeText\(e\.change/)
  ok('the chat line is drawn from the change')
}

// ── 10 photos / videos / files per message (5 Dec) ───────────────────────────────────────────────────────────
{
  assert.strictEqual(MAX_MEDIA_PER_SEND, 10)
  const twelve = Array.from({ length: 12 }, (_, i) => i)
  assert.deepStrictEqual(capMedia(twelve), { kept: twelve.slice(0, 10), dropped: 2 })
  assert.deepStrictEqual(capMedia([1, 2]), { kept: [1, 2], dropped: 0 })
  ok('more than 10 picked → the first 10 are kept, the rest counted')
  const chat = read('src/app/chat/[id].tsx')
  assert.match(chat, /selectionLimit: MAX_MEDIA_PER_SEND/)
  assert.match(chat, /if \(dropped > 0\)[\s\S]{0,80}r5\('r5\.lim\.title'\)/)
  for (const lang of ['en', 'te', 'ta', 'hi'] as const) {
    const b = (r5Strings as Record<string, Record<string, string>>)[lang]['r5.lim.body']
    assert.ok(b && b.includes('{max}') && b.includes('{n}'), lang)
  }
  ok('the picker stops at 10 and says "Limit reached" when more were picked')
}

process.on('beforeExit', () => { if (!finished) { console.error('owner-1205: did not finish (a queued download never ran)'); process.exit(1) } })
void photos().then(() => { finished = true; console.log(`\nowner-1205: ${n} checks passed`) }).catch((e) => { console.error(e); process.exit(1) })
