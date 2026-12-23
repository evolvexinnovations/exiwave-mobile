import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { prunePhonebookNames, contactsToForget } from '../src/features/contacts/phonebookPrune'
import { firstUnread, shouldJumpToUnread } from '../src/features/chat/unreadJump'
import { inviteLink, inviteMessage, pngBase64 } from '../src/features/invite/inviteModel'
import { o4Strings } from '../src/core/i18n/extra/owner1204'

// Owner's requests, 4 Dec: invite with a QR code, deleted phone contacts lose their name, chats open at the first
// unread message, app updates on 32-bit phones (+ a build that doesn't run out of memory), sign-up by country.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

// ── 2. a contact deleted from the phone: name dropped, ExiWave copy removed, the chat shows the number ──
{
  const prev = { u1: 'Ravi Kumar', u2: 'Neetha', u3: 'Caller Lookup' }
  // u1 still matched; u2 deleted from the phone; u3 came from a one-off look-up and is still in the book
  const r = prunePhonebookNames(prev, { u1: 'Ravi K' }, ['Ravi K', 'Caller Lookup', 'Mom'], 3)
  assert.deepStrictEqual(r.names, { u1: 'Ravi K', u3: 'Caller Lookup' })
  assert.deepStrictEqual(r.forgotten, [{ userId: 'u2', name: 'Neetha' }])
  ok('deleted phone contact loses its saved name; renamed and still-saved ones stay')

  // A read that comes back empty while many names were known = a failed read, never "everyone was deleted"
  const many = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`u${i}`, `P${i}`]))
  assert.deepStrictEqual(prunePhonebookNames(many, {}, [], 0).forgotten, [])
  // …but an address book that is really down to its last contact still prunes
  assert.strictEqual(prunePhonebookNames({ a: 'A', b: 'B' }, {}, ['A'], 1).forgotten.length, 1)
  // case / spacing don't make a different name
  assert.deepStrictEqual(prunePhonebookNames({ a: 'Ravi  Kumar' }, {}, ['ravi kumar'], 1).forgotten, [])
  ok('an empty or failed read never wipes every name; spacing/case ignored')

  const contacts = [{ userId: 'u2', alias: 'neetha' }, { userId: 'u4', alias: 'Boss (work)' }, { userId: 'u5', alias: null }]
  const forgotten = [{ userId: 'u2', name: 'Neetha' }, { userId: 'u4', name: 'Suresh' }, { userId: 'u5', name: 'Old' }, { userId: 'u6', name: 'Not a contact' }]
  assert.deepStrictEqual(contactsToForget(forgotten, contacts, {}), ['u2', 'u5'])
  assert.deepStrictEqual(contactsToForget(forgotten, contacts, { u2: 'Neetha' }), ['u5'])
  ok('only ExiWave contacts that were the phone\'s copy are removed; names changed in ExiWave are kept')

  const pb = read('src/features/contacts/phonebook.ts')
  assert.ok(pb.includes('prunePhonebookNames(') && pb.includes('contactsToForget(') && pb.includes('contactsApi.remove('))
  assert.ok(/MIN_INTERVAL = 2 \* 60 \* 1000/.test(pb), 'the book is re-read on every return to the app (≥ 2 min apart)')
  assert.ok(!pb.includes('names: { ...usePhonebook.getState().names, ...names }'), 'names are no longer only ever added')
  ok('sync prunes names and contacts, and re-reads the book each time the app comes back')
}

// ── 3. open at the first unread message ──
{
  const list = [{ id: 'm9' }, { id: 'm8' }, { id: 'm7' }, { id: 'm6' }, { id: 'm5' }, { id: 'm4' }, { id: 'm3' }, { id: 'm2' }, { id: 'm1' }] // newest first
  assert.deepStrictEqual(firstUnread(list, new Set(['m9', 'm8', 'm7'])), { id: 'm7', index: 2 })
  assert.deepStrictEqual(firstUnread(list, new Set(['m9', 'm3', 'm2'])), { id: 'm2', index: 7 })
  assert.strictEqual(firstUnread(list, new Set()), null)
  assert.strictEqual(shouldJumpToUnread({ index: 2 }, false), false, 'already on screen: no jump')
  assert.strictEqual(shouldJumpToUnread({ index: 7 }, false), true)
  assert.strictEqual(shouldJumpToUnread({ index: 7 }, true), false, 'a ?msg= jump (starred, search, notification) wins')
  const chat = read('src/app/chat/[id].tsx')
  assert.ok(chat.includes('firstUnread(listData, unreadAtOpen)') && chat.includes("o4('o4.unread.many'"), 'divider + jump wired in')
  assert.ok(chat.includes('stayAtLatest.current = false'), 'the list is not snapped back to the latest message after jumping')
  ok('oldest unread found in the inverted list; jump only when needed; divider shown')
}

// ── 1. invite a friend with a QR code ──
{
  assert.strictEqual(inviteLink('https://exiwave.org/'), 'https://exiwave.org')
  assert.strictEqual(inviteLink('javascript:alert(1)'), 'https://exiwave.org')
  assert.strictEqual(inviteLink(''), 'https://exiwave.org')
  assert.strictEqual(inviteMessage('Join me: {url}', 'https://exiwave.org'), 'Join me: https://exiwave.org')
  const png = 'iVBORw0KGgo' + 'A'.repeat(200)
  assert.strictEqual(pngBase64('data:image/png;base64,' + png), png)
  assert.strictEqual(pngBase64(png), png)
  assert.strictEqual(pngBase64('not an image <script>'), null)
  assert.strictEqual(pngBase64(null), null)
  const screen = read('src/app/invite.tsx')
  assert.ok(screen.includes('<QrCode value={link}') && screen.includes('toDataURL') && screen.includes('Sharing.shareAsync'), 'QR shown and sent as a picture')
  assert.ok(screen.includes('shareLink()'), 'falls back to sharing the link')
  assert.ok(read('src/app/(tabs)/index.tsx').includes("go('/invite' as Href)") && read('src/features/settings/SettingsSections.tsx').includes("router.push('/invite' as never)"), 'reachable from the ⋮ menu and Settings')
  ok('invite link, message and QR picture; menu + Settings entries')
}

// ── 4. app update on more phones: 32-bit ABI back in the APK; native build capped so it doesn't run out of memory ──
{
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { addNativeBuildLimits } = require('../plugins/withNativeBuildLimits.js') as { addNativeBuildLimits: (g: string) => string }
  const g = addNativeBuildLimits('apply plugin: "com.android.application"\n')
  assert.ok(g.includes('-DCMAKE_JOB_POOLS:STRING=compile=2;link=1') && g.includes('CMAKE_JOB_POOL_COMPILE'))
  assert.strictEqual(addNativeBuildLimits(g), g, 'added once')
  assert.ok(read('app.config.ts').includes("'./plugins/withNativeBuildLimits.js'"))
  ok('native compile capped at 2 jobs')
}

// ── strings complete in every language, placeholders kept ──
{
  const en = o4Strings.en
  for (const lang of ['te', 'ta', 'hi'] as const) {
    for (const k of Object.keys(en) as (keyof typeof en)[]) {
      const v = o4Strings[lang][k]
      assert.ok(v && v.trim(), `${lang} ${k}`)
      for (const ph of en[k].match(/\{\w+\}/g) ?? []) assert.ok(v.includes(ph), `${lang} ${k} keeps ${ph}`)
    }
  }
  ok('owner-1204 strings in te / ta / hi with their placeholders')
}

console.log(`owner-1204: ${n} checks passed`)
