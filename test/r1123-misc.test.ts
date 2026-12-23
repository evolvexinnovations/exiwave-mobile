import './setup'
import assert from 'node:assert'
import { bannerLines, isToday, nameFromLabel, pronounFor, msUntilNextMidnight, dayKey, fill } from '../src/features/reminders/birthdayModel'
import { ringIssue, remindersIn } from '../src/features/reminders/ringReadiness'
import { exiReminderAlarmId, shouldRing } from '../src/features/reminders/ringingModel'
import { parseCallCommand } from '../src/features/exi/voiceCall'
import {
  queueFromHandoff, queueParam, itemsFromParam, isEmbedBlocked, afterError, stepItem, clampVolume, stepVolume, seekFromTap, clampSeek,
  clock, parsePlayerMsg, ytPlaying, commandJs, youtubeEmbedHtml, spotifyEmbedHtml, staysInside, EMBED_ORIGIN
} from '../src/features/exi/media/mediaModel'
import { MORE_MENU, REMOVED_FROM_MORE } from '../src/features/moreMenu/moreMenu'
import { r23MStrings } from '../src/core/i18n/extra/r1123Misc'
import { STRINGS as strings } from '../src/core/i18n/strings'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// ---- 42: birthday banner
const neetha = { id: 'd1', label: "Neetha's birthday", relation: null, month: 11, day: 17, year: null }
const at = (y: number, mo: number, d: number, h = 0, mi = 0, s = 0) => new Date(y, mo - 1, d, h, mi, s)
assert.deepStrictEqual(bannerLines([neetha], at(2026, 11, 17, 0, 0, 0)), [{ id: 'd1', kind: 'birthday', name: 'Neetha', pronoun: 'their' }])
assert.strictEqual(bannerLines([neetha], at(2026, 11, 17, 23, 59, 59)).length, 1)
assert.strictEqual(bannerLines([neetha], at(2026, 11, 16, 23, 59, 59)).length, 0)
assert.strictEqual(bannerLines([neetha], at(2026, 11, 18, 0, 0, 0)).length, 0)
ok('banner shows from 00:00 to 23:59 on the day only')
assert.strictEqual(nameFromLabel("Neetha's birthday"), 'Neetha')
assert.strictEqual(nameFromLabel('Neetha’s Birthday 🎂'), 'Neetha')
assert.strictEqual(nameFromLabel('Neetha birthday'), 'Neetha')
assert.strictEqual(nameFromLabel('Birthday of Neetha'), 'Neetha')
assert.strictEqual(nameFromLabel('Birthday - Ravi Kumar'), 'Ravi Kumar')
assert.strictEqual(nameFromLabel("my sister's bday"), 'sister')
assert.strictEqual(nameFromLabel('నీత పుట్టినరోజు'), 'నీత')
assert.strictEqual(nameFromLabel('Neetha'), 'Neetha')
ok('the name is taken from the saved label')
assert.strictEqual(pronounFor({ label: "Neetha's birthday", relation: 'sister' }), 'her')
assert.strictEqual(pronounFor({ label: "Ravi's birthday", relation: 'brother' }), 'his')
assert.strictEqual(pronounFor({ label: "Amma's birthday" }), 'her')
assert.strictEqual(pronounFor({ label: "Neetha's birthday" }), 'their')
const en = r23MStrings.en
assert.strictEqual(fill(en['r23m.bday.her'], { name: 'Neetha' }), 'Today Neetha is celebrating her birthday.')
ok('"Today Neetha is celebrating her birthday." (her / his from the relation, else "their")')
const anniv = { id: 'd2', label: 'Wedding anniversary', month: 11, day: 17 }
const lines = bannerLines([anniv, neetha], at(2026, 11, 17, 9))
assert.deepStrictEqual(lines.map((l) => l.kind), ['birthday', 'other'])
ok('birthdays first, other dates as "Today: <label>"')
const leap = { id: 'd3', label: "Ravi's birthday", month: 2, day: 29 }
assert.strictEqual(isToday(leap, at(2027, 2, 28)), true)
assert.strictEqual(isToday(leap, at(2028, 2, 28)), false)
assert.strictEqual(isToday(leap, at(2028, 2, 29)), true)
assert.deepStrictEqual(bannerLines(null, at(2026, 1, 1)), [])
ok('29 Feb birthdays show on 28 Feb in other years; no dates → no banner')
assert.strictEqual(msUntilNextMidnight(at(2026, 11, 16, 23, 59, 0)), 61_000)
assert.strictEqual(dayKey(at(2026, 11, 17, 0, 0, 1)), '2026-11-17')
assert.ok(msUntilNextMidnight(at(2026, 12, 31, 23, 59, 59)) >= 1000)
ok('re-checks at midnight while the app is open')

// ---- 41: Hey Exi reminder rings like a call
assert.strictEqual(parseCallCommand('Remind me to call Neetha at 4:00 PM'), null)
assert.strictEqual(parseCallCommand('Hey Exi remind me to call Neetha at 4 p.m.'), null)
ok('"Remind me to call Neetha at 4 PM" goes to Exi as a reminder, not a call now')
const rec = { id: 'r1', label: 'Call Neetha', dueAt: '2026-11-23T10:30:00Z', at: '2026-11-23T16:00:00+05:30', state: 'SCHEDULED', kind: 'REMINDER' }
const agentResult = { status: 'DONE', action: 'agent', actions: [{ tool: 'create_reminder', ok: true, record: rec }, { tool: 'final_answer', ok: true }], data: {} }
assert.deepStrictEqual(remindersIn(agentResult).map((r) => r.id), ['r1'])
const legacy = { status: 'DONE', action: 'reminder.create', actions: [], data: { reminderId: 'r2', dueAt: '2026-11-23T10:30:00Z', label: 'Call Neetha' } }
assert.deepStrictEqual(remindersIn(legacy).map((r) => r.id), ['r2'])
assert.deepStrictEqual(remindersIn({ status: 'DONE', action: 'agent', actions: [{ tool: 'create_reminder', ok: false, record: rec }] }), [])
assert.deepStrictEqual(remindersIn(null), [])
ok('reminders made by Exi (new and older server shapes) are found for the ringing alarm')
assert.ok(shouldRing(rec, Date.parse('2026-11-23T10:00:00Z')))
assert.strictEqual(exiReminderAlarmId('r1'), 'exi:r1')
ok('the 4 PM reminder is scheduled as a ringing alarm')
const fine = { android: true, available: true, notifications: true, exact: true, fullScreen: true }
assert.strictEqual(ringIssue(fine), null)
assert.strictEqual(ringIssue({ ...fine, available: false }), 'old')
assert.strictEqual(ringIssue({ ...fine, notifications: false, exact: false }), 'notifications')
assert.strictEqual(ringIssue({ ...fine, exact: false }), 'exact')
assert.strictEqual(ringIssue({ ...fine, fullScreen: false }), 'fullScreen')
assert.strictEqual(ringIssue({ ...fine, android: false, available: false }), null)
ok('missing exact-alarm / full-screen / notification permission is reported with the right fix')

// ---- 60 / 61: in-chat YouTube / Spotify
const ytData = { query: 'orange movie songs', videoId: 'AAAAAAAAAA1', title: 'Rooba Rooba', channel: 'Aditya Music', url: 'https://m.youtube.com/watch?v=AAAAAAAAAA1',
  videos: [{ videoId: 'AAAAAAAAAA1', title: 'Rooba Rooba', channel: 'Aditya Music' }, { videoId: 'BBBBBBBBBB2', title: 'Hello Rammante', channel: 'Aditya Music' }, { videoId: 'bad id"><', title: 'x' }, { videoId: 'CCCCCCCCCC3', title: '', channel: '' }] }
const yq = queueFromHandoff('youtube.handoff', ytData)!
assert.strictEqual(yq.kind, 'youtube')
assert.deepStrictEqual(yq.items.map((i) => i.id), ['AAAAAAAAAA1', 'BBBBBBBBBB2', 'CCCCCCCCCC3'])
assert.strictEqual(yq.items[2].title, 'orange movie songs')
assert.deepStrictEqual(itemsFromParam('youtube', queueParam(yq)), yq.items)
assert.deepStrictEqual(itemsFromParam('youtube', '[{"id":"../../x"}]'), [])
assert.deepStrictEqual(itemsFromParam('youtube', 'not json'), [])
assert.strictEqual(queueFromHandoff('youtube.handoff', { query: 'x', url: 'https://m.youtube.com/results?search_query=x' })!.items.length, 0)
assert.strictEqual(queueFromHandoff('reminder.create', ytData), null)
ok('YouTube results become the play list (first plays, the rest are related songs); junk ids dropped')
const sq = queueFromHandoff('spotify.handoff', { query: 'orange songs', trackId: '3n3Ppam7vgaVa1iaRUc9Lp', title: 'Rooba Rooba', artist: 'Harris Jayaraj', uri: 'spotify:track:3n3Ppam7vgaVa1iaRUc9Lp', url: 'https://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp',
  tracks: [{ trackId: '3n3Ppam7vgaVa1iaRUc9Lp', title: 'Rooba Rooba', artist: 'Harris Jayaraj' }, { trackId: '4uLU6hMCjMI75M1A2tKUQC', title: 'Chilipiga', artist: 'Harris' }] })!
assert.deepStrictEqual(sq.items.map((i) => i.id), ['3n3Ppam7vgaVa1iaRUc9Lp', '4uLU6hMCjMI75M1A2tKUQC'])
assert.strictEqual(sq.appUri, 'spotify:track:3n3Ppam7vgaVa1iaRUc9Lp')
assert.deepStrictEqual(queueFromHandoff('spotify.handoff', { query: 'x', url: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC' })!.items.map((i) => i.id), ['4uLU6hMCjMI75M1A2tKUQC'])
assert.strictEqual(queueFromHandoff('spotify.handoff', { query: 'x y', url: 'https://open.spotify.com/search/x%20y' })!.items.length, 0)
ok('Spotify tracks become the play list (skip = next track); search-only results have no embed')
assert.ok(isEmbedBlocked(150) && isEmbedBlocked(101) && isEmbedBlocked(153) && !isEmbedBlocked(5))
assert.strictEqual(afterError(0, 3, new Set([0])), 1)
assert.strictEqual(afterError(1, 3, new Set([0, 1])), 2)
assert.strictEqual(afterError(2, 3, new Set([0, 1, 2])), 'outside')
assert.strictEqual(afterError(0, 1, new Set([0])), 'outside')
ok('error 150/101 (embedding disabled) → next result; none left → open YouTube')
assert.strictEqual(stepItem(0, 3, 1), 1)
assert.strictEqual(stepItem(0, 3, -1), 2)
assert.strictEqual(stepItem(2, 3, 1, new Set([0])), 1)
assert.strictEqual(stepItem(0, 1, 1), null)
assert.strictEqual(clampVolume(140), 100)
assert.strictEqual(clampVolume(-3), 0)
assert.strictEqual(stepVolume(100, 10), 100)
assert.strictEqual(stepVolume(47, -10), 40)
assert.strictEqual(seekFromTap(50, 200, 240), 60)
assert.strictEqual(seekFromTap(500, 200, 240), 240)
assert.strictEqual(seekFromTap(10, 0, 240), 0)
assert.strictEqual(clampSeek(-5, 100), 0)
assert.strictEqual(clampSeek(500, 100), 99.5)
assert.strictEqual(clock(7), '0:07')
assert.strictEqual(clock(225), '3:45')
assert.strictEqual(clock(3723), '1:02:03')
ok('skip / previous, volume, seek-bar taps and times')
assert.deepStrictEqual(parsePlayerMsg('{"t":"error","code":150}'), { t: 'error', code: 150 })
assert.deepStrictEqual(parsePlayerMsg('{"t":"time","pos":12.5,"dur":200,"vol":180,"muted":false}'), { t: 'time', pos: 12.5, dur: 200, vol: 100, muted: false })
assert.deepStrictEqual(parsePlayerMsg('{"t":"time","pos":3,"dur":30,"paused":true}'), { t: 'time', pos: 3, dur: 30, paused: true })
assert.strictEqual(parsePlayerMsg('{"t":"evil"}'), null)
assert.strictEqual(parsePlayerMsg('<html>'), null)
assert.ok(ytPlaying(1) && ytPlaying(3) && !ytPlaying(2) && !ytPlaying(0))
assert.strictEqual(commandJs('youtube', { op: 'load', id: "x');alert(1)//" }), 'true;')
assert.ok(commandJs('youtube', { op: 'seek', sec: 42 }).includes('{"op":"seek","sec":42}'))
assert.ok(commandJs('youtube', { op: 'vol', v: 250 }).includes('"v":100'))
ok('player messages are validated; injected commands are clamped and ids re-checked')
const yh = youtubeEmbedHtml('AAAAAAAAAA1')
assert.ok(yh.includes('https://www.youtube.com/iframe_api') && yh.includes('"AAAAAAAAAA1"') && yh.includes(JSON.stringify(EMBED_ORIGIN)) && yh.includes('playsinline:1'))
assert.ok(!youtubeEmbedHtml('"><script>').includes('<script>"'))
const sh = spotifyEmbedHtml('3n3Ppam7vgaVa1iaRUc9Lp')
assert.ok(sh.includes('https://open.spotify.com/embed/iframe-api/v1') && sh.includes('spotify:track:3n3Ppam7vgaVa1iaRUc9Lp'))
assert.ok(!spotifyEmbedHtml('x";alert(1);//').includes('alert'))
ok('embed pages: YouTube IFrame API with an origin (no error 153), Spotify Embed iFrame API')
assert.strictEqual(staysInside(`${EMBED_ORIGIN}/`, true), true)
assert.strictEqual(staysInside('about:blank', true), true)
assert.strictEqual(staysInside('https://www.youtube.com/embed/AAAAAAAAAA1', false), true)
assert.strictEqual(staysInside('https://open.spotify.com/embed/track/x', false), true)
assert.strictEqual(staysInside('https://www.youtube.com/watch?v=AAAAAAAAAA1', true), false)
assert.strictEqual(staysInside('https://ads.example.com/', true), false)
ok('the player stays in the card; "watch on YouTube" / ads open outside')

// ---- 118–120: Settings tab menu
assert.deepStrictEqual(MORE_MENU.map((m) => m.label), ['privacy.title', 'more.notifications', 'more.lists', 'more.themes', 'more.memory', 'more.devices', 'more.allSettings'])
assert.strictEqual(strings.en['privacy.title'], 'Privacy & Contact Control')
assert.strictEqual(strings.en['more.lists'], 'Lists & Reminders')
assert.strictEqual(strings.en['more.memory'], '@exi Memory')
assert.strictEqual(strings.en['more.devices'], 'Devices & Sessions')
for (const r of REMOVED_FROM_MORE) assert.ok(!MORE_MENU.some((m) => m.route === r), r)
assert.strictEqual(new Set(MORE_MENU.map((m) => m.icon)).size, MORE_MENU.length)
ok('Settings menu: Privacy, Lists & Reminders, Themes, @exi Memory, Devices & Sessions, Settings — nothing else')

// ---- 76: Circle
for (const lang of ['en', 'te', 'ta', 'hi'] as const) {
  const s = strings[lang] as Record<string, string>
  assert.ok(!/communit|కమ్యూనిటీ|சமூக|समुदाय/i.test(`${s['notif.community']} ${s['push.ch.community']} ${s['circles.title']}`), lang)
}
assert.deepStrictEqual([r23MStrings.en['r23m.circle'], r23MStrings.te['r23m.circle'], r23MStrings.ta['r23m.circle'], r23MStrings.hi['r23m.circle']], ['Circle', 'సర్కిల్', 'வட்டம்', 'सर्कल'])
ok('"Communities" is called "Circle" in all four languages')

// ---- strings
const keys = Object.keys(r23MStrings.en)
for (const lang of ['te', 'ta', 'hi'] as const) {
  assert.deepStrictEqual(Object.keys(r23MStrings[lang]).sort(), [...keys].sort(), lang)
  for (const k of keys) {
    const v = (r23MStrings[lang] as Record<string, string>)[k]
    assert.ok(v && v.trim(), `${lang} ${k}`)
    if (!/YouTube|Spotify/.test(v) || lang === 'hi') assert.ok(k === 'r23m.circle' || v !== (r23MStrings.en as Record<string, string>)[k], `${lang} ${k} is not translated`)
    for (const ph of ['{name}', '{label}', '{n}']) if ((r23MStrings.en as Record<string, string>)[k].includes(ph)) assert.ok(v.includes(ph), `${lang} ${k} keeps ${ph}`)
  }
}
ok('every string is translated (te / ta / hi) and keeps its placeholders')

console.log(`\nr1123-misc: ${n} checks passed`)
