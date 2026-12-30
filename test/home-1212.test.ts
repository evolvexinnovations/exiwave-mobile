import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'

// 13 Dec (owner): "that UI is not good - change the homepage to the previous UI". The 12 Dec top bar (icon tabs,
// icon chips + sliders, month / view / search row) is removed; the home screen is back to the 12 Dec morning version.
const home = fs.readFileSync(path.join(__dirname, '..', 'src/app/(tabs)/index.tsx'), 'utf8')
assert.ok(!home.includes('features/home/HomeTopBar') && !home.includes('<SegmentTabs') && !home.includes('<ListToolbar'))
// 14 Dec (owner): Mentions / Unknown moved out of the chips (bottom bar), 17 Dec: Mentions now a badge beside each chat.
assert.ok(home.includes("[...(['All', 'Unread', 'Favorites', 'Unknown'] as Filter[])"), 'chips: All / Unread / Favorites + lists')
console.log('  ✓ home screen is the previous version')
