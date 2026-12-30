import './setup'
import assert from 'node:assert'
import { parseReadSelf, applyReadElsewhere, READ_SELF } from '../src/core/realtime/readSelf'
import { phonebookPayload, phonebookFingerprint, MAX_SHARED_NAMES, PHONEBOOK_TYPE } from '../src/features/contacts/phonebookShareModel'
import type { ChatMessage } from '../src/features/chat/messageStore'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// ---- rows 85–90: reading on the web clears the phone's unread count
assert.strictEqual(READ_SELF, 'read-self')
assert.deepStrictEqual(parseReadSelf('{"items":[{"envelopeId":"e1"},{"envelopeId":"e2"}]}'), ['e1', 'e2'])
assert.deepStrictEqual(parseReadSelf('{"items":[{"envelopeId":5},{},null,{"envelopeId":""}]}'), [])
assert.deepStrictEqual(parseReadSelf('not json'), [])
assert.deepStrictEqual(parseReadSelf(null), [])
assert.deepStrictEqual(parseReadSelf('{"items":"x"}'), [])
ok('read-self payloads are parsed defensively')

const msg = (id: string, over: Partial<ChatMessage>): ChatMessage => ({ id, envelopeId: 'env-' + id, conversationKey: 'd:u1', fromMe: false, senderId: 'u1', body: { text: id, sentAt: '' }, sentAt: '', state: 'delivered', ...over }) as ChatMessage
const bc = { 'd:u1': [msg('a', {}), msg('b', {}), msg('c', { fromMe: true, state: 'sent' })], 'd:u2': [msg('x', { conversationKey: 'd:u2' })] }
const r = applyReadElsewhere(bc, ['env-a', 'env-c', 'env-zz'])
assert.strictEqual(r.matched, 1)
assert.strictEqual(r.next['d:u1'][0].state, 'read')
assert.strictEqual(r.next['d:u1'][1].state, 'delivered')
assert.strictEqual(r.next['d:u1'][2].state, 'sent', 'my own message is never changed')
assert.strictEqual(r.next['d:u2'], bc['d:u2'], 'untouched chats keep their identity (not re-saved)')
assert.strictEqual(applyReadElsewhere(bc, []).next, bc)
assert.strictEqual(applyReadElsewhere(r.next, ['env-a']).matched, 0, 'already read: nothing to do')
ok('messages read elsewhere turn read here; other chats untouched')

// ---- rows 13 / 33–37: saved names shared with my ExiWave Web
const id1 = '11111111-1111-1111-1111-111111111111', id2 = '22222222-2222-2222-2222-222222222222'
assert.strictEqual(PHONEBOOK_TYPE, 'phonebook')
assert.deepStrictEqual(phonebookPayload({ [id2]: '  Sita Devi ', [id1]: 'Ravi', bad: 'x', [id1.replace(/1/g, '3')]: '   ' }), { [id1]: 'Ravi', [id2]: 'Sita Devi' })
assert.strictEqual(phonebookPayload({ [id1]: 'x'.repeat(200) })[id1].length, 80)
const many: Record<string, string> = {}
for (let i = 0; i < MAX_SHARED_NAMES + 50; i++) many[`${String(i).padStart(8, '0')}-0000-0000-0000-000000000000`] = 'N' + i
assert.strictEqual(Object.keys(phonebookPayload(many)).length, MAX_SHARED_NAMES)
ok('only userId → saved name, trimmed and capped')
const p = phonebookPayload({ [id1]: 'Ravi' })
assert.strictEqual(phonebookFingerprint(p, ['w1', 'w2']), phonebookFingerprint(p, ['w2', 'w1']))
assert.notStrictEqual(phonebookFingerprint(p, ['w1']), phonebookFingerprint(p, ['w1', 'w3']), 'a newly linked web gets the names')
assert.notStrictEqual(phonebookFingerprint(p, ['w1']), phonebookFingerprint(phonebookPayload({ [id1]: 'Ravi K' }), ['w1']))
ok('sent again only when the names or my devices change')

console.log(`r1116-sync: ${n} groups passed`)
