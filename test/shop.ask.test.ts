import assert from 'node:assert'
import { askedItemOf, businessKindOf, shopChips } from '../src/features/business/businessKinds'

let passed = 0
const ok = (n: string) => { passed++; console.log('  ✓', n) }

// "Ask about this" exactly as messageStore.sendAsk builds it (ShopAndAskIT sends the same shape to the server).
const id = '0c1d2e3f-0000-4000-8000-000000000001'
const ask = { kind: 'bask', text: 'Is this available in red?', sentAt: '', to: 'b', bask: { id, item: { id, name: 'Kanchi Silk Saree', price: '2499.00', currency: 'INR', imageUrl: 'https://api.exiwave.org/api/v1/public/catalog/images/x', availability: 'AVAILABLE' } } } as any

assert.deepStrictEqual(askedItemOf(ask), { id, name: 'Kanchi Silk Saree', price: '2499.00', currency: 'INR', imageUrl: 'https://api.exiwave.org/api/v1/public/catalog/images/x', availability: 'AVAILABLE' })
assert.strictEqual(businessKindOf(ask), null, 'my own question is not a business menu (its text still shows)')
ok('an asked product is read back for the bubble, and the question text stays plain text')

assert.strictEqual(askedItemOf({ kind: 'bask', text: 'x', sentAt: '', bask: { id: 'bad id!' } } as any), null)
assert.strictEqual(askedItemOf({ kind: 'bask', text: 'x', sentAt: '' } as any), null)
assert.strictEqual(askedItemOf({ text: 'hello', sentAt: '' } as any), null)
assert.deepStrictEqual(askedItemOf({ kind: 'bask', text: 'x', sentAt: '', bask: { id } } as any), { id, name: '' }, 'no product details = nothing drawn, text only')
const long = askedItemOf({ kind: 'bask', text: '', sentAt: '', bask: { id, item: { id, name: 'n'.repeat(500), price: 9 as any } } } as any)!
assert.strictEqual(long.name.length, 120)
assert.strictEqual(long.price, undefined, 'odd values from another device are dropped, not shown')
ok('malformed or hostile asked-product bodies are refused or trimmed')

assert.deepStrictEqual(shopChips([{ name: 'Silk', count: 3 }, { name: 'Cotton', count: 2 }, { name: '', count: 4 }, { name: 'Silk', count: 1 }], 'All'),
  [{ key: '', label: 'All' }, { key: 'Silk', label: 'Silk · 3' }, { key: 'Cotton', label: 'Cotton · 2' }])
assert.deepStrictEqual(shopChips(undefined, 'All'), [{ key: '', label: 'All' }])
assert.strictEqual(shopChips(Array.from({ length: 50 }, (_, i) => ({ name: 'c' + i, count: 1 })), 'All').length, 30)
ok('category chips: All first, named categories with counts, no duplicates, capped')

console.log(`shop.ask: ${passed} passed`)
