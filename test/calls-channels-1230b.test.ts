import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
// 30 Dec (owner): "hide + icons in calls", "remove magnifying symbol on top", "following channels should not show again in find channels".
const calls = readFileSync(new URL('../src/app/(tabs)/calls.tsx', import.meta.url), 'utf8')
const ch = readFileSync(new URL('../src/app/channels.tsx', import.meta.url), 'utf8')
assert.ok(!calls.includes('<GlassIconButton name="add"'), 'no + in the Calls header')
assert.ok(calls.includes('const SHOW_NEW_CALL_BUTTON = false') && calls.includes('{SHOW_NEW_CALL_BUTTON && !selecting && ('), 'no New call button at the bottom')
assert.ok(!ch.includes('<Ionicons name="search" size={22}'), 'no search icon at the top of Channels')
assert.ok(ch.includes('<SearchPill value={q}'), 'the search box stays')
assert.ok(ch.includes('.filter((c) => !c.following && !mineIds.has(c.id))'), 'Find hides channels you follow or own')
console.log('ok calls + hidden, channels search icon gone, find hides followed (5 checks)')

// "also implement search option in calls"
import { matchesCallSearch } from '../src/features/calls/callSearch'
assert.ok(matchesCallSearch('', 'Anyone'))
assert.ok(matchesCallSearch('swe', 'Swetha'), 'by name, any case')
assert.ok(matchesCallSearch('2533', 'Gowthami', '+91 63025 33237'), 'by number digits')
assert.ok(!matchesCallSearch('25', 'Gowthami', '+916302533237'), 'two digits are too few to match a number')
assert.ok(!matchesCallSearch('ravi', 'Swetha', '+919999999999'))
assert.ok(calls.includes("placeholder={nc('nc.searchCalls')}") && calls.includes("title={nc('nc.noCalls')}"), 'search box and "No calls match" on Calls')
console.log('ok calls search (6 checks)')
