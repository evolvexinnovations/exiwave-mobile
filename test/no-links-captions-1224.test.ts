import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'

// 24 Dec (owner): "remove create call link and captions in both mobile and web".
const read = (p: string) => readFileSync(p, 'utf8')
const home = read('src/app/(tabs)/index.tsx'), links = read('src/app/call-links.tsx'), ev = read('src/features/chat/round8Ui.tsx'), call = read('src/features/calls/CallOverlay.tsx')

assert.ok(!home.includes("go('/call-links' as Href)"), 'no Create call link in the Home ⋮ menu')
assert.ok(!links.includes('function CreateLink(') && !links.includes("label={par('par.cl.create')}"), 'call-links screen has no create')
assert.ok(!ev.includes("accessibilityLabel={r8('r8.ev.addCallLink')}"), 'events have no "Add call link" switch')
assert.ok(!call.includes('useCallCaptions') && !call.includes('CaptionsBand') && !call.includes("label={cx('cx.captions')}"), 'no captions in calls')
assert.ok(!call.includes('<CaptionsHost>'), '1:1 calls no longer run captions')
console.log('no-links-captions-1224: ok')
