import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { seenByLine, lastOwnMessageId } from '../src/features/chat/receipts'

// 23 Dec (owner): "in group seen by name should be implemented in groups, circles".
const names: Record<string, string> = { a: 'Rahul Kumar', b: 'Priya Sharma', c: 'Arjun', d: 'Sneha' }
const nameOf = (id: string) => names[id] ?? id
const t = { seenBy: 'Seen by {names}', everyone: 'Seen by everyone', more: '+{n}' }
assert.equal(seenByLine(undefined, 'me', nameOf, 4, t), null)
assert.equal(seenByLine({ a: { state: 'delivered' } }, 'me', nameOf, 4, t), null, 'delivered is not seen')
assert.equal(seenByLine({ a: { state: 'read', at: '1' }, me: { state: 'read', at: '9' } }, 'me', nameOf, 4, t), 'Seen by Rahul')
assert.equal(seenByLine({ a: { state: 'read', at: '1' }, b: { state: 'read', at: '3' }, c: { state: 'read', at: '2' } }, 'me', nameOf, 4, t), 'Seen by Priya, Arjun +1', 'newest readers first')
assert.equal(seenByLine({ a: { state: 'read' }, b: { state: 'read' }, c: { state: 'read' }, d: { state: 'read' } }, 'me', nameOf, 4, t), 'Seen by everyone')
assert.equal(seenByLine({ a: { state: 'read' } }, 'me', nameOf, undefined, t), 'Seen by Rahul', 'member count unknown: names')
assert.equal(lastOwnMessageId([{ id: '1', fromMe: false, body: {} }, { id: '2', fromMe: true, deleted: true, body: {} }, { id: '3', fromMe: true, body: { kind: 'system' } }, { id: '4', fromMe: true, body: { kind: 'text' } }]), '4')
const chat = fs.readFileSync(path.join(__dirname, '..', 'src/app/chat/[id].tsx'), 'utf8')
assert.ok(chat.includes('isGroup && item.id === lastOwnId && !selectMode') && chat.includes('onPress={() => setInfoFor(item.id)}'), 'under my newest group message; tap = Message info')
console.log('owner-1223-seenby: ok')
