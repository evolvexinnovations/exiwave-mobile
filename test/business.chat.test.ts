import assert from 'node:assert'
import { businessKindOf, businessPreview, exiwavePhoto, photoAspect, optionsOf, priceText, safeLink, titleOf, tokenOf } from '../src/features/business/businessKinds'

let passed = 0
const ok = (n: string) => { passed++; console.log('  ✓', n) }

// Bodies exactly as the ExiWave Connect runtime sends them (see BusinessChatIT / ConversationEngine).
const menu = { kind: 'bmenu', text: 'How can we help?\n\n1. Men\n2. Talk to our team\n\nReply with a number.', sentAt: '2026-10-29T10:00:00Z',
  bmenu: { title: 'How can we help?', items: [{ id: 'men', label: "Men's collection" }, { id: 'help', label: 'Talk to our team', description: 'A person replies' }], token: 't_abc' } } as any
const buttons = { kind: 'bbuttons', text: 'Anything else?\n\n1. Main menu', sentAt: '', bbuttons: { text: 'Anything else?', buttons: [{ id: '__menu', label: 'Main menu' }], token: 't_1' } } as any
const products = { kind: 'bproducts', text: '…', sentAt: '', bproducts: { title: "Men's collection", token: 't_2',
  items: [{ id: '0c1d2e3f-0000-4000-8000-000000000001', name: 'Linen Shirt', price: '1499.00', currency: 'INR', availability: 'AVAILABLE' }, { id: 'bad id!', name: 'x' }] } } as any
const card = { kind: 'bcard', text: 'Linen Shirt — INR 1499.00', sentAt: '', bcard: { id: 'p1', name: 'Linen Shirt', price: '1499.00', currency: 'INR', url: 'https://shop.example/p/1' } } as any

assert.strictEqual(businessKindOf(menu), 'bmenu')
assert.strictEqual(businessKindOf(buttons), 'bbuttons')
assert.strictEqual(businessKindOf(products), 'bproducts')
assert.strictEqual(businessKindOf(card), 'bcard')
assert.strictEqual(businessKindOf({ kind: 'bmenu', bmenu: { title: 'x', items: [], token: 't' } } as any), null)
assert.strictEqual(businessKindOf({ kind: 'bselect', text: 'Men', bselect: { id: 'men' } } as any), null) // my own tap renders as text
assert.strictEqual(businessKindOf({ text: 'hi' } as any), null); ok('businessKindOf validates')

assert.deepStrictEqual(optionsOf(menu).map((o) => o.id), ['men', 'help'])
assert.strictEqual(optionsOf(menu)[1].description, 'A person replies')
assert.deepStrictEqual(optionsOf(products).map((o) => o.label), ['Linen Shirt']) // malformed id dropped
assert.strictEqual(optionsOf(buttons)[0].id, '__menu'); ok('optionsOf')

assert.strictEqual(tokenOf(menu), 't_abc'); assert.strictEqual(tokenOf(card), undefined)
assert.strictEqual(titleOf(buttons), 'Anything else?'); ok('token / title')

assert.strictEqual(businessPreview(menu), '📋 How can we help?')
assert.strictEqual(businessPreview(products), "🛍️ Men's collection")
assert.strictEqual(businessPreview(card), '🛍️ Linen Shirt')
assert.strictEqual(businessPreview({ text: 'x' } as any), null); ok('previews')

assert.strictEqual(priceText({ price: '1499.00', currency: 'INR' }), '₹1,499.00')
assert.strictEqual(priceText({ price: '1899900.00', currency: 'INR' }), '₹18,99,900.00')
assert.strictEqual(priceText({ price: '1234567.5', currency: 'USD' }), '$1,234,567.5')
assert.strictEqual(priceText({ price: '500', currency: 'JPY' }), '¥500')
assert.strictEqual(priceText({ price: '12', currency: 'CHF' }), 'CHF 12')
assert.strictEqual(priceText({ price: 'abc', currency: 'INR' }), null)
assert.strictEqual(priceText({}), null); ok('priceText')

assert.strictEqual(safeLink('https://shop.example/p/1'), 'https://shop.example/p/1')
assert.strictEqual(safeLink('http://shop.example'), null)
assert.strictEqual(safeLink('javascript:alert(1)'), null)
assert.strictEqual(safeLink('intent://x#Intent;end'), null)
assert.strictEqual(safeLink(undefined), null); ok('safeLink allows https only')

// a menu whose options can't be tapped falls back to its text ("1. …"), so the customer is never left with nothing
assert.strictEqual(businessKindOf({ kind: 'bmenu', text: 'Pick:\n1. A', bmenu: { title: 'Pick', items: [{ id: 'bad id!', label: 'A' }], token: 't' } } as never), null)
assert.strictEqual(businessKindOf({ kind: 'bproducts', text: '1. Saree', bproducts: { title: 'x', items: [{ name: 'Saree' }], token: 't' } } as never), null)
assert.strictEqual(businessKindOf({ kind: 'bmenu', text: 'x', bmenu: { title: 'Pick', items: [{ id: 'bad id!', label: 'A' }, { id: 'ok-1', label: 'B' }], token: 't' } } as never), 'bmenu')
ok('untappable menus fall back to their text')

const V1 = 'https://api.exiwave.org/api/v1'
const ID = '24dfedfd-6a1c-4e86-ae96-caf4339f5669'
assert.strictEqual(exiwavePhoto(`${V1}/public/catalog/images/${ID}`, V1), `${V1}/public/catalog/images/${ID}`)
assert.strictEqual(exiwavePhoto(`${V1}/public/catalog/images/${ID}`, V1 + '/'), `${V1}/public/catalog/images/${ID}`)
assert.strictEqual(exiwavePhoto(`https://shop.example/images/${ID}`, V1), null)                     // business's own server: never fetched
assert.strictEqual(exiwavePhoto(`${V1}/public/catalog/images/${ID}?track=1`, V1), null)
assert.strictEqual(exiwavePhoto(`https://api.exiwave.org.evil.in/api/v1/public/catalog/images/${ID}`, V1), null)
assert.strictEqual(exiwavePhoto(undefined, V1), null); ok('only ExiWave-hosted product photos are loaded')

assert.strictEqual(photoAspect(800, 1200), 800 / 1200)          // a tall saree photo keeps its shape
assert.strictEqual(photoAspect(600, 2000), 1 / 1.6)             // very tall: capped in the chat (full screen shows all)
assert.strictEqual(photoAspect(3000, 1000), 2)
assert.strictEqual(photoAspect(0, 0), 1); assert.strictEqual(photoAspect(NaN, 10), 1); ok('product photos keep their shape')

console.log(`business chat: ${passed} groups passed`)
