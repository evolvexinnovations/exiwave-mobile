import './setup'
import assert from 'node:assert'
import { SEGMENT_ORDER, segmentAfterSwipe, isHorizontalSwipe, swipeOutcome, dragOffset } from '../src/features/home/homeTabs'
import { mergeServerGroups, mergeOneGroup, groupNameFrom, memberGroups, unknownGroupIds, parseDirectory, type GroupDirectory } from '../src/features/home/groupDirectoryModel'
import { listTypingText } from '../src/features/home/listTyping'
import { connectivityBanner, isOffline } from '../src/ui/offline'
import { networkRegained, frameNeedsCatchUp, pushTypeOf, isRemoteMessagePush } from '../src/core/realtime/catchUpModel'
import { applyReceiptItems, receiptItemOf, forwardState, keepPending, PENDING_RECEIPT_MS, type ReceiptItem } from '../src/core/realtime/receiptApply'
import { pickSenderName } from '../src/core/push/senderNameModel'
import { qListStrings } from '../src/core/i18n/extra/qa1109List'
import type { ChatMessage } from '../src/features/chat/messageStore'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// ---- 28: tab order, 26/27/29: swipe between tabs
// 22 Dec (owner): Chats · Groups · Circles · Status.
assert.deepStrictEqual([...SEGMENT_ORDER], ['chats', 'groups', 'communities', 'status'])
ok('top tabs are Chats, Groups, Circles, Status')
assert.strictEqual(segmentAfterSwipe('chats', -1), 'groups')
assert.strictEqual(segmentAfterSwipe('groups', -1), 'communities')
assert.strictEqual(segmentAfterSwipe('communities', 1), 'groups')
assert.strictEqual(segmentAfterSwipe('chats', 1), null)
assert.strictEqual(segmentAfterSwipe('status', -1), null)
ok('swiping left goes to the next tab, right to the previous one, and stops at both ends')
assert.ok(isHorizontalSwipe(40, 5))
assert.ok(!isHorizontalSwipe(40, 30)) // diagonal / vertical scroll stays a scroll
assert.ok(!isHorizontalSwipe(8, 0))   // a tap's jitter is not a swipe
assert.strictEqual(swipeOutcome(-120, 0.1, 400), -1)
assert.strictEqual(swipeOutcome(80, 0.1, 400), 0)
assert.strictEqual(swipeOutcome(45, 0.9, 400), 1) // quick flick
assert.strictEqual(dragOffset(-100, 'chats'), -100)
assert.strictEqual(dragOffset(100, 'chats'), 20) // resistance at the first tab
ok('only a clearly sideways move switches tabs (far enough or a flick); vertical scrolling is untouched')

// ---- 18/21, 19/22: group names and groups survive offline / cold start
const t0 = 1000
let dir: GroupDirectory = mergeServerGroups({}, [{ id: 'g1', name: 'Family', createdAt: '2026-01-01' }, { id: 'g2', name: 'Office' }], true, t0)
assert.strictEqual(groupNameFrom('g1', undefined, dir, 'Group'), 'Family') // offline: no live list
assert.strictEqual(groupNameFrom('g9', undefined, dir, 'Group'), 'Group')
assert.strictEqual(groupNameFrom('g1', [{ id: 'g1', name: 'Family ❤️' }], dir, 'Group'), 'Family ❤️')
ok('group names come from the saved copy when the network list is missing')
const saved = JSON.stringify(dir)
const back = parseDirectory(saved)
assert.strictEqual(back.g2.name, 'Office')
assert.deepStrictEqual(parseDirectory('{oops'), {})
assert.deepStrictEqual(parseDirectory(JSON.stringify({ g: { name: 3 } })), {})
ok('the directory survives a restart (saved/loaded) and junk on disk is ignored')
assert.deepStrictEqual(memberGroups(dir, undefined).map((g) => g.id).sort(), ['g1', 'g2'])
ok('groups without messages stay listed when the fetch failed (offline)')
const same = mergeServerGroups(dir, [{ id: 'g1', name: 'Family', createdAt: '2026-01-01' }, { id: 'g2', name: 'Office' }], true, t0 + 5)
assert.strictEqual(same, dir)
ok('an unchanged server list causes no write or re-render')
dir = mergeServerGroups(dir, [{ id: 'g1', name: 'Family' }], true, t0 + 10)
assert.strictEqual(dir.g2.member, false)
assert.strictEqual(groupNameFrom('g2', undefined, dir, 'Group'), 'Office') // the old chat keeps its name
assert.deepStrictEqual(memberGroups(dir, undefined).map((g) => g.id), ['g1'])
const partial = mergeServerGroups(dir, Array.from({ length: 100 }, (_, i) => ({ id: `p${i}`, name: `P${i}` })), false, t0 + 20)
assert.strictEqual(partial.g1.member, true) // a full page may not be the whole list: nothing is marked left
ok('a group you left keeps its name; a partial list never removes anything')
dir = mergeServerGroups(dir, [{ id: 'g1', name: '' }], false, t0 + 30)
assert.strictEqual(dir.g1.name, 'Family')
dir = mergeOneGroup(dir, { id: 'g3', name: 'Cricket' }, t0 + 40)
assert.strictEqual(dir.g3.name, 'Cricket')
assert.deepStrictEqual(unknownGroupIds(['g1', 'g3', 'g7', 'g7'], undefined, dir), ['g7'])
ok('a blank name never wipes a known one; single-group lookups fill unknown names')

// ---- 47: "typing…" in the chat list
const w = { typing: 'typing', recording: 'recording audio', nameTyping: '{name} is typing', nameRecording: '{name} is recording audio', peopleTyping: '{n} people are typing' }
const now = 50_000
const names: Record<string, string> = { u1: 'Bala Krishna', u2: 'Ravi', u3: '+91 98480 12345' }
assert.deepStrictEqual(listTypingText({ u1: { kind: 'typing', until: now + 3000 } }, false, (id) => names[id], now, w), { text: 'typing', kind: 'typing' })
assert.strictEqual(listTypingText({ u1: { kind: 'recording', until: now + 3000 } }, false, (id) => names[id], now, w)?.text, 'recording audio')
assert.strictEqual(listTypingText({ u1: { kind: 'typing', until: now - 1 } }, false, (id) => names[id], now, w), null)
assert.strictEqual(listTypingText(undefined, false, (id) => names[id], now, w), null)
assert.strictEqual(listTypingText({ u1: { kind: 'typing', until: now + 1 } }, true, (id) => names[id], now, w)?.text, 'Bala is typing')
assert.strictEqual(listTypingText({ u3: { kind: 'typing', until: now + 1 } }, true, (id) => names[id], now, w)?.text, '+91 98480 12345 is typing')
assert.strictEqual(listTypingText({ u9: { kind: 'typing', until: now + 1 } }, true, () => '', now, w)?.text, 'typing')
assert.strictEqual(listTypingText({ u1: { kind: 'typing', until: now + 1 }, u2: { kind: 'recording', until: now + 1 } }, true, (id) => names[id], now, w)?.text, '2 people are typing')
ok('the row shows typing / recording (with who, in groups) only while it is live')

// ---- 25: back online
assert.strictEqual(connectivityBanner(false, true), 'offline')
assert.strictEqual(connectivityBanner(true, false), 'back')
assert.strictEqual(connectivityBanner(false, false), 'none')
assert.ok(!isOffline({ isConnected: true, isInternetReachable: false })) // the 2 Nov rule still holds
ok('offline → online shows "Back online"; starting online shows nothing')

// ---- 23/24: automatic catch-up
assert.ok(networkRegained(false, true))
assert.ok(!networkRegained(null, true) && !networkRegained(true, true) && !networkRegained(false, null))
assert.ok(frameNeedsCatchUp('realtime.connected') && frameNeedsCatchUp('realtime.network-restored') && frameNeedsCatchUp('message.receipt'))
assert.ok(!frameNeedsCatchUp('typing') && !frameNeedsCatchUp('call.signal'))
assert.strictEqual(pushTypeOf({ type: 'message.new' }), 'message.new')
assert.strictEqual(pushTypeOf({ data: { dataString: JSON.stringify({ type: 'message.new', senderId: 'x' }) } }), 'message.new')
assert.strictEqual(pushTypeOf({ data: { body: '{"type":"call.incoming"}' } }), 'call.incoming')
assert.strictEqual(pushTypeOf({ data: { dataString: 'nope' } }), null)
assert.ok(isRemoteMessagePush({ type: 'push' }, { type: 'message.new' }))
assert.ok(!isRemoteMessagePush(null, { type: 'message.new' })) // the app's own notification: no loop
assert.ok(!isRemoteMessagePush({ type: 'push' }, { type: 'call.incoming' }))
ok('missed messages are pulled on reconnect, network back, and a remote message push (never on our own notifications)')

// ---- 54/62: ticks
const mine = (id: string, envelopeId: string | null, state: ChatMessage['state'], key = 'direct:b'): ChatMessage =>
  ({ id, envelopeId, conversationKey: key, fromMe: true, senderId: 'a', body: { sentAt: '2026-11-09T10:00:00Z' }, sentAt: '2026-11-09T10:00:00Z', state })
const item = (p: Parameters<typeof receiptItemOf>[0]) => receiptItemOf(p, 1)!
assert.deepStrictEqual(receiptItemOf({ envelopeId: 'e', state: 'QUEUED' }, 1), null)
assert.strictEqual(item({ envelopeId: 'e', state: 'PERSISTED' }).want, 'delivered')
let bc: Record<string, ChatMessage[]> = { 'direct:b': [mine('c1', 'e1', 'sent')] }
let r = applyReceiptItems(bc, [item({ envelopeId: 'e1', clientMessageId: 'c1', state: 'DELIVERED' })], () => 0)
assert.strictEqual(r.next['direct:b'][0].state, 'delivered')
r = applyReceiptItems(r.next, [item({ envelopeId: 'e1', state: 'READ' })], () => 0)
assert.strictEqual(r.next['direct:b'][0].state, 'read')
r = applyReceiptItems(r.next, [item({ envelopeId: 'e1', state: 'PERSISTED' })], () => 0)
assert.strictEqual(r.next['direct:b'][0].state, 'read')
ok('delivered → double grey, read → blue; a late "delivered" never undoes "read"')
bc = { 'direct:b': [mine('c2', null, 'sending')] }
r = applyReceiptItems(bc, [item({ envelopeId: 'e2', clientMessageId: 'c2', state: 'PERSISTED' })], () => 0)
assert.strictEqual(r.next['direct:b'][0].state, 'delivered')
assert.strictEqual(r.next['direct:b'][0].envelopeId, 'e2')
assert.strictEqual(r.unmatched.length, 0)
assert.strictEqual(forwardState('delivered', 'sent'), 'delivered') // the send response arriving later
assert.strictEqual(forwardState('sending', 'sent'), 'sent')
assert.strictEqual(forwardState('failed', 'sending'), 'sending')
ok('a receipt that beats the send response still lands (matched by message id) and survives the later "sent"')
r = applyReceiptItems({}, [item({ envelopeId: 'e3', clientMessageId: 'c3', state: 'DELIVERED' })], () => 0)
assert.strictEqual(r.unmatched.length, 1)
const later = applyReceiptItems({ 'direct:b': [mine('c3', null, 'sent')] }, r.unmatched, () => 0)
assert.strictEqual(later.next['direct:b'][0].state, 'delivered')
const old: ReceiptItem = { ...r.unmatched[0], receivedAt: 0 }
assert.strictEqual(keepPending([old], PENDING_RECEIPT_MS + 1).length, 0)
ok('receipts that arrive before the chat history has loaded are kept and applied afterwards')
const g = { 'group:g': [mine('c4', 'e4', 'sent', 'group:g')] }
r = applyReceiptItems(g, [item({ envelopeId: 'e4', recipientId: 'u1', state: 'READ' })], () => 2)
assert.strictEqual(r.next['group:g'][0].state, 'delivered')
r = applyReceiptItems(r.next, [item({ envelopeId: 'e4', recipientId: 'u2', state: 'READ' })], () => 2)
assert.strictEqual(r.next['group:g'][0].state, 'read')
assert.strictEqual(applyReceiptItems(bc, [], () => 0).next, bc)
ok('groups: blue only once every other member has read it')

// ---- 51: notification title
assert.strictEqual(pickSenderName({ alias: 'Amma', phonebook: 'Mom', phone: '+919848012345' }, 'ExiWave user'), 'Amma')
assert.strictEqual(pickSenderName({ alias: '', phonebook: 'Ravi Office', phone: '+919848012345' }, 'ExiWave user'), 'Ravi Office')
assert.strictEqual(pickSenderName({ addressBook: 'Sita', phone: '+919848012345' }, 'ExiWave user'), 'Sita')
assert.strictEqual(pickSenderName({ phone: '+919848012345' }, 'ExiWave user'), '+919848012345')
assert.strictEqual(pickSenderName({}, 'ExiWave user'), 'ExiWave user')
ok('notifications use your saved contact name before the phone number')

// ---- strings
for (const lang of ['te', 'ta', 'hi'] as const) {
  for (const k of Object.keys(qListStrings.en) as (keyof typeof qListStrings.en)[]) {
    assert.ok(qListStrings[lang][k] && qListStrings[lang][k] !== qListStrings.en[k], `${lang} ${k}`)
    for (const v of ['{name}', '{n}']) if (qListStrings.en[k].includes(v)) assert.ok(qListStrings[lang][k].includes(v), `${lang} ${k} ${v}`)
  }
}
ok('Telugu, Tamil and Hindi have every string, with the same placeholders')

console.log(`\nqa1109-list: ${n} checks passed`)
