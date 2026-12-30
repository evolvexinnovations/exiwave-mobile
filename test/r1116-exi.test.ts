import assert from 'node:assert'
import { parseCallCommand, matchCallContacts, nameScore, planCall, callTarget, telUrl, type CallCandidate } from '../src/features/exi/voiceCall'
import { exiReminderAlarmId, exiReminderLink, messageReminderLink, shouldRing, parseScheduleResult } from '../src/features/reminders/ringingModel'
import { ListenSession } from '../src/features/exi/listenSession'
import { levelToBars, parseWakeLink } from '../src/features/exi/panelModel'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// ---- 101: "Hey Exi, call Neetha"
const p = (s: string) => parseCallCommand(s)
assert.deepStrictEqual(p('Hey Exi, call Neetha'), { name: 'Neetha', via: 'phone', media: 'AUDIO' })
assert.deepStrictEqual(p('sexy call Neetha'), { name: 'Neetha', via: 'phone', media: 'AUDIO' })
assert.deepStrictEqual(p('call Neetha please'), { name: 'Neetha', via: 'phone', media: 'AUDIO' })
assert.deepStrictEqual(p('can you call Ravi Kumar'), { name: 'Ravi Kumar', via: 'phone', media: 'AUDIO' })
assert.deepStrictEqual(p('dial Mom'), { name: 'Mom', via: 'phone', media: 'AUDIO' })
assert.deepStrictEqual(p('call to Neetha.'), { name: 'Neetha', via: 'phone', media: 'AUDIO' })
ok('"call / dial / ring <name>" (after "Hey Exi", with please / can you) → phone dialer')
assert.deepStrictEqual(p('ExiWave call Neetha'), { name: 'Neetha', via: 'exiwave', media: 'AUDIO' })
assert.deepStrictEqual(p('call Neetha on ExiWave'), { name: 'Neetha', via: 'exiwave', media: 'AUDIO' })
assert.deepStrictEqual(p('video call Neetha'), { name: 'Neetha', via: 'exiwave', media: 'VIDEO' })
assert.deepStrictEqual(p('hey exi video call to Ravi'), { name: 'Ravi', via: 'exiwave', media: 'VIDEO' })
assert.deepStrictEqual(p('call Neetha on video'), { name: 'Neetha', via: 'exiwave', media: 'VIDEO' })
assert.deepStrictEqual(p('call Neetha on phone'), { name: 'Neetha', via: 'phone', media: 'AUDIO' })
ok('"ExiWave call" / "on ExiWave" / "video call" → ExiWave call (voice / video)')
assert.deepStrictEqual(p('Neetha ko call karo'), { name: 'Neetha', via: 'phone', media: 'AUDIO' })
assert.deepStrictEqual(p('Neetha ki call cheyyi'), { name: 'Neetha', via: 'phone', media: 'AUDIO' })
assert.deepStrictEqual(p('नीता को कॉल करो'), { name: 'नीता', via: 'phone', media: 'AUDIO' })
assert.deepStrictEqual(p('నీత కి కాల్ చెయ్యి'), { name: 'నీత', via: 'phone', media: 'AUDIO' })
ok('Hindi / Telugu word order ("Neetha ko call karo", "నీత కి కాల్ చెయ్యి")')
for (const s of ['remind me to call Mom at 6', 'call me back tomorrow', 'what is the weather', 'call', 'call me', 'who called me today', 'call Mom tomorrow at 5pm', ''])
  assert.strictEqual(p(s), null, s)
ok('not calls: reminders about calling, "call me back", questions, bare "call"')

const book: CallCandidate[] = [
  { name: 'Neetha', phone: '+91 98480 12345' },
  { name: 'Neetha', userId: 'u-neetha' },
  { name: 'Ravi Kumar', phone: '+919000000001', userId: 'u-ravi' },
  { name: 'Ravi Teja', phone: '+919000000002' },
  { name: 'Mom', phone: '+919000000003' },
  { name: 'Neelima', phone: '+919000000004' }
]
{
  const m = matchCallContacts('Neetha', book)
  assert.strictEqual(m.length, 1)
  assert.strictEqual(m[0].phone, '+919848012345')
  assert.strictEqual(m[0].userId, 'u-neetha')
  ok('the same person from the address book and ExiWave merges into one match with number + userId')
  assert.strictEqual(matchCallContacts('Neeta', book)[0]?.name, 'Neetha')
  assert.strictEqual(matchCallContacts('neetha', book)[0]?.name, 'Neetha')
  assert.ok(nameScore('Nita', 'Neetha') > 0)
  assert.strictEqual(nameScore('Neelima', 'Neetha'), 0)
  ok('recogniser spellings match ("Neeta", "Nita" → Neetha) but different names do not (Neelima)')
  const r = matchCallContacts('Ravi', book)
  assert.deepStrictEqual(r.map((x) => x.name).sort(), ['Ravi Kumar', 'Ravi Teja'])
  assert.strictEqual(planCall({ name: 'Ravi', via: 'phone', media: 'AUDIO' }, r).kind, 'choose')
  ok('several matches ("Ravi") → choose between Ravi Kumar and Ravi Teja')
  assert.strictEqual(matchCallContacts('Ravi Teja', book).length, 1)
  assert.strictEqual(matchCallContacts('Teja Ravi', book)[0]?.name, 'Ravi Teja')
  assert.deepStrictEqual(matchCallContacts('Suresh', book), [])
  assert.strictEqual(planCall({ name: 'Suresh', via: 'phone', media: 'AUDIO' }, []).kind, 'notFound')
  ok('full name → one match; nobody → notFound')
  const twoNumbers = matchCallContacts('Neetha', [...book, { name: 'Neetha', phone: '+919111111111' }])
  assert.strictEqual(twoNumbers.length, 2)
  ok('same name with two different numbers → asks which one')
}
{
  const neetha = matchCallContacts('Neetha', book)[0]
  const phone = planCall({ name: 'Neetha', via: 'phone', media: 'AUDIO' }, [neetha])
  assert.ok(phone.kind === 'call' && phone.via === 'phone')
  const vid = planCall({ name: 'Neetha', via: 'exiwave', media: 'VIDEO' }, [neetha])
  assert.ok(vid.kind === 'call' && vid.via === 'exiwave' && vid.media === 'VIDEO')
  const mom = matchCallContacts('Mom', book)[0]
  const exiMom = callTarget({ via: 'exiwave', media: 'AUDIO' }, mom)
  assert.ok(exiMom.kind === 'call' && exiMom.via === 'phone' && exiMom.fellBackToPhone)
  const onlyExi = callTarget({ via: 'phone', media: 'AUDIO' }, { name: 'X', userId: 'u', score: 100 })
  assert.ok(onlyExi.kind === 'call' && onlyExi.via === 'exiwave')
  assert.strictEqual(callTarget({ via: 'phone', media: 'AUDIO' }, { name: 'X', score: 100 }).kind, 'noNumber')
  assert.strictEqual(telUrl('+91 98480-12345'), 'tel:+919848012345')
  assert.strictEqual(telUrl('ab'), null)
  ok('one match → dialer with her number; ExiWave/video when asked; not on ExiWave → phone; no number → says so')
}

// ---- 106: reminders ring like a call
assert.strictEqual(exiReminderAlarmId('r1'), 'exi:r1')
assert.strictEqual(exiReminderLink('a b'), 'exiwave://lists?tab=reminders&reminder=a%20b')
assert.strictEqual(messageReminderLink('group:g1', 'm1'), 'exiwave://chat/g1?kind=group&msg=m1')
assert.strictEqual(messageReminderLink('direct:u1', 'm2'), 'exiwave://chat/u1?kind=direct&msg=m2')
assert.strictEqual(messageReminderLink('bad', 'm'), null)
{
  const now = Date.parse('2026-11-16T10:00:00Z')
  assert.ok(shouldRing({ state: 'SCHEDULED', dueAt: '2026-11-16T12:00:00Z' }, now))
  assert.strictEqual(shouldRing({ state: 'SCHEDULED', dueAt: '2026-11-16T09:00:00Z' }, now), null)
  assert.strictEqual(shouldRing({ state: 'CANCELLED', dueAt: '2026-11-16T12:00:00Z' }, now), null)
  assert.strictEqual(shouldRing({ state: 'SCHEDULED', at: '2026-11-16T17:30:00+05:30', dueAt: 'x' }, now)?.toISOString(), '2026-11-16T12:00:00.000Z')
  assert.strictEqual(parseScheduleResult('exact'), 'exact')
  assert.strictEqual(parseScheduleResult(undefined), 'failed')
}
ok('reminder alarm ids, "Open in ExiWave" links, only future scheduled reminders ring')

// ---- 37: listening fix still holds (pause after "Hey Exi" doesn't end the turn)
{
  const s = new ListenSession(0)
  s.started()
  s.result('hey exi', false, undefined, 500)
  for (let t = 600; t <= 3000; t += 200) assert.strictEqual(s.tick(t).kind, 'none')
  s.result('hey exi call Neetha', false, undefined, 3200)
  let a = s.tick(3400)
  for (let t = 3400; a.kind === 'none' && t < 8000; t += 200) a = s.tick(t)
  assert.strictEqual(a.kind, 'stop')
  const d = s.end(6000)
  assert.ok(d.kind === 'deliver' && /call Neetha/.test(d.text))
}
ok('row 37: 2.5 s pause after "Hey Exi" keeps listening; "call Neetha" is delivered')

// ---- 88/89: waveform follows the voice
{
  const quiet = levelToBars(-2, 0, 5)
  const loud = levelToBars(9, 0, 5)
  assert.strictEqual(quiet.length, 5)
  assert.ok(quiet.every((b) => b >= 0.08 && b <= 1))
  assert.ok(loud.reduce((x, y) => x + y) > quiet.reduce((x, y) => x + y) * 2)
  assert.notDeepStrictEqual(levelToBars(5, 0, 5), levelToBars(5, 3, 5))
}
ok('panel waveform: bars grow with voice level and move over time')

assert.deepStrictEqual(parseWakeLink('exiwave://exi?listen=1&wake=1&native=1&t=123'), { wake: true, native: true, t: 123 })
assert.deepStrictEqual(parseWakeLink('/exi?listen=1'), { wake: false, native: false, t: 0 })
assert.strictEqual(parseWakeLink('exiwave://exi'), null)
assert.strictEqual(parseWakeLink('exiwave://chat/abc?listen=1'), null)
assert.strictEqual(parseWakeLink('exiwave://lists?tab=reminders'), null)
ok('the "Hey Exi" wake link is recognised (and nothing else is)')

console.log(`\n${n} checks passed`)
