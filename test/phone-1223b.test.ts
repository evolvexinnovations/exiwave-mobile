import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

// 23 Dec: Quiet hours / DND Save crashed every time (logcat on the phone: "addViewAt: cannot insert view … View
// already has a parent … LinearGradientView"). The gradient button's wrapper lost its shadow + elevation while
// loading and was flattened away; the move of the gradient then crashed. Now it never changes shape.
const c = read('src/ui/components.tsx')
const btn = c.slice(c.indexOf('export function Button('), c.indexOf('export function Field('))
assert.ok(btn.includes('<Pressable collapsable={false} onPress={isDisabled ? undefined : onPress}'), 'wrapper is never flattened')
assert.ok(!/elevation: isDisabled \? 0/.test(btn) && !/shadowOpacity: isDisabled \? 0/.test(btn), 'no shadow/elevation switching on loading')
assert.ok(read('src/app/privacy/quiet-hours.tsx').includes('variant="gradient" onPress={() => void save()} loading={saving}'), 'the Save that crashed uses this button')
// same pattern elsewhere: style switched on/off around a child
assert.ok(read('src/app/channels.tsx').includes('<Pressable key={k} collapsable={false}'))
assert.ok(read('src/app/(tabs)/_layout.tsx').includes('<View collapsable={false} style={[{ width: 52, height: 32'))

// 23 Dec (owner): Font size is under Settings → Themes, not under Chats & media → Media auto-download.
const ap = read('src/app/settings/appearance.tsx'), md = read('src/app/settings/media.tsx')
assert.ok(ap.includes("par('par.font.title')") && ap.includes('setFontSize(f.k)'))
assert.ok(!md.includes("par('par.font.title')") && !md.includes('setFontSize'))
assert.ok(read('src/core/i18n/strings.ts').includes("'more.themes.sub': 'ExiWave look · font size · chat wallpaper'"))
console.log('phone-1223b: ok')
