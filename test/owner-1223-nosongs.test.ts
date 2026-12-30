// Owner 23 Dec 2026: "lets just remove songs for now" — songs are switched off, not deleted.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { SONGS_ENABLED, visibleStatusTools, STATUS_TOOLS } from '../src/features/status/statusAddModel'

assert.equal(SONGS_ENABLED, false, 'songs are off')
assert.deepStrictEqual(visibleStatusTools(), ['text', 'layout', 'voice'], 'Add Status shows no Music tool (30 Dec: and no AI Images until it exists)')
assert.deepStrictEqual(visibleStatusTools(true, true), [...STATUS_TOOLS], 'turning the switches on brings Music (and AI) back')

const cs = readFileSync('src/features/status/ComposeStatus.tsx', 'utf8')
assert.ok(cs.includes('(channel ? [] : visibleStatusTools()).map((key) => {'), 'tool row uses the switch')
assert.ok(cs.includes('allowMusic={SONGS_ENABLED}'), 'editor Music button follows the switch')
assert.ok(cs.includes('{editorEngine() && SONGS_ENABLED && ('), 'voice status song button follows the switch')
assert.ok(!/\ballowMusic\s+onClose/.test(cs), 'no unconditional allowMusic left')

// Code kept for later: library, picker and editor support still exist.
for (const f of ['src/features/status/SongLibrary.tsx', 'src/features/status/SongPickerSheet.tsx', 'src/modules/music.ts']) readFileSync(f, 'utf8')
console.log('owner-1223-nosongs ok')
