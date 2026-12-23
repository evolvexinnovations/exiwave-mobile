import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { FONT_SCALE, MAX_PHONE_FONT_SCALE } from '../src/features/chat/mediaPrefs'

// 22 Dec (owner): Settings → Font size "Small" must make text small everywhere (chats, status, circles…).
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
assert.ok(FONT_SCALE.small < FONT_SCALE.medium && FONT_SCALE.medium === 1 && FONT_SCALE.large > 1)
assert.ok(FONT_SCALE.small <= 0.85, 'small is clearly smaller')
assert.ok(MAX_PHONE_FONT_SCALE > 1 && MAX_PHONE_FONT_SCALE <= 1.3)
const c = read('src/ui/components.tsx')
const txt = c.slice(c.indexOf('export function Txt('), c.indexOf('export function lineFactor'))
assert.ok(txt.includes('FONT_SCALE[useMediaPrefs((st) => st.fontSize)]') && txt.includes('t.font[size] * scale'), 'every Txt follows the setting')
assert.ok(txt.includes('own.fontSize * scale') && txt.includes('style, scaled]'), 'sizes set in style follow it too')
assert.ok(txt.includes('maxFontSizeMultiplier={MAX_PHONE_FONT_SCALE}'))
assert.ok(c.includes('fontSize: Math.round(t.font.md * fieldScale)'), 'text boxes too')
assert.ok(read('src/features/chat/parityUi.tsx').includes('FONT_SCALE[useMediaPrefs((st) => st.fontSize)]'), 'message text still')
console.log('owner-1222-font: ok')
