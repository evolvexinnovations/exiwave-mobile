import './setup'
import assert from 'node:assert'
import { toE164 } from '../src/shared/phone'
import { sameName, cleanName, splitName, findPhoneDuplicate, planPhoneWrite, outcomeLines, phoneSyncFailed, type SaveOutcome, type PhoneBookContact } from '../src/features/contacts/phoneSyncModel'
import { savedNameOf, isUnknownNumber, contactTitle, isOwnNumber, commonGroupsLine, MUTE_CHOICES } from '../src/features/contacts/contactInfoModel'
import { channelSpec, sanitizeNotify, callAlert, isCustomNotify, DEFAULT_NOTIFY, MSG_TONES, VIBRATES, TONE_FILE } from '../src/features/contacts/contactNotifyModel'
import { buildPickerRows, toContactCard } from '../src/features/contacts/pickerModel'
import { rConStrings } from '../src/core/i18n/extra/r1123Contacts'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }
const IN = (raw: string) => toE164(raw, '91')

// ---- 121–125: phone contacts sync — duplicates by normalised number, names kept consistent
assert.strictEqual(IN('098480 12345'), '+919848012345')
assert.strictEqual(IN('+91 98480-12345'), '+919848012345')
assert.strictEqual(IN('9848012345'), '+919848012345')
ok('a number in any format normalises to the same E.164')

const book: PhoneBookContact[] = [
  { id: 'a', name: 'Swetha', numbers: ['098480 12345'] },
  { id: 'b', name: 'Ravi Kumar', numbers: ['+91 99887 76655', '040 2345 6789'] },
  { id: 'c', name: 'Swetha Sirikonda', numbers: ['+919848012345'] }
]
assert.strictEqual(findPhoneDuplicate(book, '+919988776655', IN)?.id, 'b')
assert.strictEqual(findPhoneDuplicate(book, '+919000000000', IN), null)
assert.strictEqual(findPhoneDuplicate(book, '+919848012345', IN, 'swetha  sirikonda')?.id, 'c')
assert.strictEqual(findPhoneDuplicate(book, '+919848012345', IN, 'Someone else')?.id, 'a')
ok('122/123: an existing phone contact is found by its normalised number (same-name entry preferred)')

assert.deepStrictEqual(planPhoneWrite(book, 'New Person', '+919000000000', IN), { action: 'add' })
assert.deepStrictEqual(planPhoneWrite(book, 'ravi kumar', '+919988776655', IN), { action: 'none', id: 'b' })
assert.deepStrictEqual(planPhoneWrite(book, 'Ravi K', '+919988776655', IN), { action: 'update', id: 'b', from: 'Ravi Kumar' })
assert.deepStrictEqual(planPhoneWrite([], 'X', '+919000000000', IN), { action: 'add' })
ok('123: same number → rename (or nothing), never a duplicate; new number → add')

assert.strictEqual(sameName(' Swetha   Sirikonda ', 'swetha sirikonda'), true)
assert.strictEqual(sameName('', ''), false)
assert.strictEqual(cleanName('  Swetha\n Sirikonda  '), 'Swetha Sirikonda')
assert.strictEqual(cleanName('x'.repeat(200)).length, 80)
assert.deepStrictEqual(splitName('Swetha Sirikonda'), { firstName: 'Swetha', lastName: 'Sirikonda' })
assert.deepStrictEqual(splitName('Neetha'), { firstName: 'Neetha' })
assert.deepStrictEqual(splitName('A B C'), { firstName: 'A', lastName: 'B C' })
ok('125: names are cleaned and split the same way on both sides')

const base: SaveOutcome = { exi: 'contact', exiExisted: false, phone: 'added', userId: 'u1', e164: '+919848012345', name: 'Swetha' }
assert.deepStrictEqual(outcomeLines(base), ['rcon.out.exiSaved', 'rcon.out.phoneAdded'])
assert.deepStrictEqual(outcomeLines({ ...base, exiExisted: true, phone: 'updated' }), ['rcon.out.exiUpdated', 'rcon.out.phoneUpdated'])
assert.deepStrictEqual(outcomeLines({ ...base, phone: 'unchanged' }), ['rcon.out.exiSaved', 'rcon.out.phoneSame'])
assert.deepStrictEqual(outcomeLines({ ...base, exi: 'local', userId: null, phone: 'denied' }), ['rcon.out.exiLocal', 'rcon.out.phoneDenied'])
assert.deepStrictEqual(outcomeLines({ ...base, phone: null }), ['rcon.out.exiSaved'])
assert.deepStrictEqual(outcomeLines({ ...base, exi: 'failed', phone: 'failed' }), ['rcon.out.exiFailed', 'rcon.out.phoneFailed'])
assert.strictEqual(phoneSyncFailed('denied'), true)
assert.strictEqual(phoneSyncFailed('failed'), true)
assert.strictEqual(phoneSyncFailed('added'), false)
assert.strictEqual(phoneSyncFailed(null), false)
ok('124: permission denied → ExiWave save reported + a clear "phone sync failed" line')

// ---- 77–79: unknown number → "Add to Contacts"; saved name shown everywhere
assert.strictEqual(isUnknownNumber({}), true)
assert.strictEqual(isUnknownNumber({ alias: '  ' }), true)
assert.strictEqual(isUnknownNumber({ alias: null, phonebook: null, saved: null }), true)
assert.strictEqual(isUnknownNumber({ phonebook: 'Neetha' }), false)
assert.strictEqual(isUnknownNumber({ saved: 'Neetha' }), false)
assert.strictEqual(savedNameOf({ alias: 'Swetha S', phonebook: 'Swetha', saved: 'S' }), 'Swetha S')
assert.strictEqual(contactTitle({}, '+919848012345', 'ExiWave user'), '+919848012345')
assert.strictEqual(contactTitle({}, null, 'ExiWave user'), 'ExiWave user')
assert.strictEqual(contactTitle({ phonebook: 'Swetha Sirikonda' }, '+919848012345', 'x'), 'Swetha Sirikonda')
ok('77/78: no saved name → unknown (Add to Contacts); a saved name wins over the number')

// ---- 24: own number in search → you, not Invite
assert.strictEqual(isOwnNumber('98480 12345', '+919848012345', IN), true)
assert.strictEqual(isOwnNumber('+919848012345', '+919848012345', IN), true)
assert.strictEqual(isOwnNumber('98480', '+919848012345', IN), false)
assert.strictEqual(isOwnNumber('9848012346', '+919848012345', IN), false)
assert.strictEqual(isOwnNumber('9848012345', null, IN), false)
ok('24: your own registered number is recognised in any format (exact match only)')

// ---- 72: common groups line
const more = (k: number) => `and ${k} more`
assert.strictEqual(commonGroupsLine([{ id: 'g', name: 'Evolve X Innovations' }], 'No common groups', more), 'Evolve X Innovations')
assert.strictEqual(commonGroupsLine([], 'No common groups', more), 'No common groups')
assert.strictEqual(commonGroupsLine(null, 'No common groups', more), 'No common groups')
assert.strictEqual(commonGroupsLine([{ id: '1', name: 'A' }, { id: '2', name: 'B' }, { id: '3', name: 'C' }, { id: '4', name: 'D' }], 'none', more), 'A, B and 2 more')
assert.deepStrictEqual(MUTE_CHOICES, [8, 168, 'always'])
ok('72: "Evolve X Innovations" or "No common groups"')

// ---- 50: per-contact notifications → channel resolver
const ids = { direct: 'messages-v2', group: 'groups-v2' }
const d = channelSpec(null, 'direct', ids)
assert.strictEqual(d.id, 'messages-v2'); assert.strictEqual(d.custom, false); assert.strictEqual(d.sound, 'personal.wav')
assert.strictEqual(channelSpec(DEFAULT_NOTIFY, 'group', ids).id, 'groups-v2')
const soft = channelSpec({ tone: 'soft', ringtone: 'default', vibrate: 'off' }, 'direct', ids)
assert.deepStrictEqual(soft, { id: 'exi-c-soft-off-v1', sound: 'received.wav', enableVibrate: false, vibrationPattern: null, custom: true })
const silent = channelSpec({ tone: 'none', ringtone: 'default', vibrate: 'long' }, 'direct', ids)
assert.strictEqual(silent.sound, null); assert.deepStrictEqual(silent.vibrationPattern, [0, 600, 200, 600])
assert.strictEqual(channelSpec({ tone: 'default', ringtone: 'default', vibrate: 'short' }, 'group', ids).id, 'exi-c-group-short-v1')
assert.strictEqual(channelSpec({ tone: 'default', ringtone: 'silent', vibrate: 'default' }, 'direct', ids).id, 'messages-v2')
const channelIds = new Set<string>()
for (const tone of MSG_TONES) for (const vib of VIBRATES) { const s = channelSpec({ tone, ringtone: 'default', vibrate: vib }, 'direct', ids); if (s.custom) channelIds.add(s.id) }
assert.ok(channelIds.size <= 24)
for (const f of Object.values(TONE_FILE)) assert.match(f, /\.wav$/)
ok('50: each tone × vibration combination maps to one stable Android channel; default → normal channel')

assert.deepStrictEqual(sanitizeNotify({ tone: 'bogus', ringtone: 'exiwave', vibrate: 'long' }), { tone: 'default', ringtone: 'exiwave', vibrate: 'long' })
assert.deepStrictEqual(sanitizeNotify(null), DEFAULT_NOTIFY)
assert.strictEqual(isCustomNotify(DEFAULT_NOTIFY), false)
assert.strictEqual(isCustomNotify({ ...DEFAULT_NOTIFY, ringtone: 'silent' }), true)
// (TC-322: "Default" follows the app-wide ringtone; with "Phone ringtone" chosen it is the phone's own.)
assert.deepStrictEqual(callAlert(null, { tone: 'phone', vibrate: true }), { ring: 'default', vibrate: true })
assert.deepStrictEqual(callAlert({ tone: 'default', ringtone: 'exiwave', vibrate: 'default' }), { ring: 'bundled', vibrate: true })
assert.deepStrictEqual(callAlert({ tone: 'default', ringtone: 'silent', vibrate: 'off' }), { ring: 'none', vibrate: false })
ok('50: stored settings are validated; call ringtone resolves to default / ExiWave / silent')

// ---- 71: in-app contact picker lists everyone, ExiWave users first
const rows = buildPickerRows([
  { id: '1', name: 'Zara', numbers: ['98480 12345', '+919848012345'] },
  { id: '2', name: 'Anil', numbers: ['99887 76655'] },
  { id: '3', name: 'No Number', numbers: [] },
  { id: '4', name: '', numbers: ['040 2345 6789'] },
  { id: '5', name: 'Bala', numbers: ['91234 56789'], emails: [' b@x.in '] }
], IN, (e) => (e === '+919848012345' ? 'u-zara' : e === '+919123456789' ? 'u-bala' : null))
assert.deepStrictEqual(rows.on.map((r) => r.name), ['Bala', 'Zara'])
assert.deepStrictEqual(rows.others.map((r) => r.name), ['+914023456789', 'Anil'])
assert.deepStrictEqual(rows.on[1].phones, ['+919848012345'])
assert.strictEqual(rows.on[1].userId, 'u-zara')
assert.deepStrictEqual(toContactCard(rows.on[0], '+919123456789'), { name: 'Bala', phones: ['+919123456789'], emails: ['b@x.in'] })
assert.deepStrictEqual(toContactCard(rows.others[1]), { name: 'Anil', phones: ['+919988776655'] })
ok('71: all phone contacts with numbers (ExiWave and not), de-duplicated, ExiWave users first')

// ---- strings: every language complete and really translated, placeholders kept
const en = rConStrings.en
for (const lang of ['te', 'ta', 'hi'] as const) {
  const tr = rConStrings[lang]
  assert.deepStrictEqual(Object.keys(tr).sort(), Object.keys(en).sort(), `${lang} keys`)
  let same = 0
  for (const k of Object.keys(en) as (keyof typeof en)[]) {
    assert.ok(tr[k].trim().length > 0, `${lang} ${k} empty`)
    for (const ph of en[k].match(/\{\w+\}/g) ?? []) assert.ok(tr[k].includes(ph), `${lang} ${k} lost ${ph}`)
    if (tr[k] === en[k]) same++
  }
  assert.ok(same <= 2, `${lang}: ${same} strings left in English`)
}
ok('strings: te / ta / hi complete, translated, placeholders kept')

console.log(`\nr1123-contacts: ${n} checks passed`)
