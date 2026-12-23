import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { businessesOn } from '../src/features/appFeatures/appFeaturesModel'

// 13 Dec (owner): super admin switch "Businesses in the app", off for now - nothing about businesses shows,
// not even in the search bar.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

assert.strictEqual(businessesOn({ BUSINESSES: true, CALLS: true }), true)
assert.strictEqual(businessesOn({ BUSINESSES: false }), false)
assert.strictEqual(businessesOn({}), false)
assert.strictEqual(businessesOn(undefined), false)
assert.strictEqual(businessesOn(null), false)
ok('only an explicit "on" from the server shows businesses (loading / offline / older server = hidden)')

const home = read('src/app/(tabs)/index.tsx')
assert.ok(home.includes('{hl.showBusiness && bizOn && <GlassIconButton name="storefront-outline"'), 'home: shop icon only when on')
assert.ok(home.includes('enabled: bizOn && bizQ.length >= 2'), 'home search: the directory is not even asked when off')
assert.ok(home.includes('businesses={bizOn && bizQ.length >= 2'), 'home search: no business rows when off')
assert.ok(home.includes("onFindBusinesses={bizOn ? () => router.push('/businesses' as Href) : undefined}"), 'home search: no "Message a business" row when off')
assert.ok(home.includes("if (onFindBusinesses) rows.push({ kind: 'note', text: `${biz('biz.find')} →`"), 'search results: the note needs the action')
ok('home: shop icon, business results and "Message a business →" all hidden when off')

const nc = read('src/app/new-chat.tsx')
assert.ok(nc.includes("{bizOn && option('storefront'"), 'new chat: Message a business only when on')
ok('New chat: "Message a business" hidden when off')

const list = read('src/app/businesses.tsx')
assert.ok(list.includes("enabled: bizOn,") && list.includes("if (!bizOn) return ("), 'businesses screen gated')
assert.ok(list.includes("biz('biz.notYet')"), 'coming-soon message')
ok('Businesses screen (old links): "coming soon", nothing listed or searched')

const share = read('src/features/share/shareIntent.ts')
assert.ok(share.includes("if (s.target === 'connect' && businessesOnNow())"), 'ExiConnect share → normal share when off')
ok('"ExiConnect" share-sheet entry falls back to "Share to…" when off')

const strings = read('src/core/i18n/extra/business.ts')
assert.strictEqual((strings.match(/'biz\.notYet'/g) ?? []).length, 4, 'en/te/ta/hi')
assert.strictEqual((strings.match(/'biz\.notYetHint'/g) ?? []).length, 4, 'en/te/ta/hi')
ok('coming-soon strings in English, Telugu, Tamil and Hindi')

console.log(`bizswitch-1213: ${n} checks passed`)
