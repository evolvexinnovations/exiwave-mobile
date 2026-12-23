// 3 Dec (owner): swiping Chats → Status → Groups → Circle moves only the content under the top tabs;
// the brand bar, the Chats | Status | Groups | Circle pill and the bottom navigation stay still.
import assert from 'node:assert'
import { readFileSync } from 'node:fs'

const layout = readFileSync('src/app/(tabs)/_layout.tsx', 'utf8')
const home = readFileSync('src/app/(tabs)/index.tsx', 'utf8')

assert.ok(!/pageSlideX/.test(layout), 'the tabs layout (bottom bar) must not move with the swipe')
assert.ok(!/translateX/.test(layout), 'no horizontal offset on the whole page')

const pillAt = home.indexOf('{!fixed && !searching && segmentPill}')
const slideAt = home.indexOf('<Animated.View style={{ flex: 1, transform: [{ translateX: dragX }] }} {...pan.panHandlers}>')
assert.ok(pillAt > 0, 'the top tabs are drawn outside the lists')
assert.ok(slideAt > pillAt, 'the sliding area comes after (under) the fixed top tabs')
const header = home.slice(home.indexOf('  const header = ('), home.indexOf('  const emptyList'))
assert.ok(!header.includes('chooseSegment('), 'the pill is no longer part of the scrolling list header')
assert.ok(home.includes("<View style={{ flex: 1, overflow: 'hidden' }}>"), 'content sliding out is clipped, not drawn over the top tabs')
console.log('home-swipe-1203: 1 group passed')
