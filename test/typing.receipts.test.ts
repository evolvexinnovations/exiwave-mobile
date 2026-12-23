import assert from 'node:assert'
import { typingLabel } from '../src/features/chat/typingLabel'
import { mergeReceipt } from '../src/features/chat/receipts'

const W = { isTyping: 'is typing…', areTyping: 'are typing…', peopleTyping: 'people are typing…', isRecording: 'is recording a voice message…', and: 'and' }
const names: Record<string, string> = { a: 'Bala Krishna', b: 'Ravi', c: 'Sita' }
const nameOf = (id: string) => names[id] ?? id
const now = 1_000_000
let n = 0
const eq = (x: unknown, y: unknown) => { assert.deepStrictEqual(x, y); n++ }

eq(typingLabel({}, nameOf, now, W), null)
eq(typingLabel({ a: { kind: 'typing', until: now - 1 } }, nameOf, now, W), null)                     // expired
eq(typingLabel({ a: { kind: 'typing', until: now + 5000 } }, nameOf, now, W), 'Bala is typing…')     // first name only
eq(typingLabel({ a: { kind: 'typing', until: now + 1 }, b: { kind: 'typing', until: now + 1 } }, nameOf, now, W), 'Bala and Ravi are typing…')
eq(typingLabel({ a: { kind: 'typing', until: now + 1 }, b: { kind: 'typing', until: now + 1 }, c: { kind: 'recording', until: now + 1 } }, nameOf, now, W), '3 people are typing…')
eq(typingLabel({ b: { kind: 'recording', until: now + 1 } }, nameOf, now, W), 'Ravi is recording a voice message…')
eq(typingLabel({ a: { kind: 'typing', until: now + 1 } }, nameOf, now, W, true), 'is typing…')       // direct: no name
eq(typingLabel({ a: { kind: 'recording', until: now + 1 } }, nameOf, now, W, true), 'is recording a voice message…')

eq(mergeReceipt(undefined, 'a', 'delivered'), { a: { state: 'delivered' } })
const r = mergeReceipt({ a: { state: 'delivered' } }, 'a', 'read', '2026-10-28T10:00:00Z')
eq(r, { a: { state: 'read', at: '2026-10-28T10:00:00Z' } })
eq(mergeReceipt(r, 'a', 'delivered'), r)                                                              // never goes backwards
eq(mergeReceipt(r, 'a', 'read'), r)                                                                   // keeps known time
eq(Object.keys(mergeReceipt(r, 'b', 'delivered')).sort(), ['a', 'b'])
console.log(`typing+receipts: ${n} checks passed`)
