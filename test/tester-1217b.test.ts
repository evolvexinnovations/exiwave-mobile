import './setup'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { BOTTOM_TABS, bottomTabActive, mentionBadge } from '../src/features/home/homeTab'
import { mentionedChats } from '../src/features/home/mentionsModel'
import { localizeMentions } from '../src/features/chat/r1123Model'
import { nextZoomStep, MAX_ZOOM } from '../src/ui/cropMath'
import { CROP_PRESETS, presetAspect } from '../src/features/editor/editModel'
import { STATUS_FONTS, STATUS_ALIGNS, nextOf, statusFontStyle } from '../src/features/status/textLook'

// 17 Dec tester sheet, second round (TC18–TC43).
const src = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8')
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }

// TC18: the @ count is exact (no cap) and counts unread mentions like the chat's unread count.
assert.deepEqual([mentionBadge(5), mentionBadge(10), mentionBadge(23), mentionBadge(150)], ['5', '10', '23', '150'])
const m = (id: string, state: string) => ({ id, senderId: 'u2', fromMe: false, sentAt: new Date().toISOString(), state, body: { mentions: ['me'] } })
assert.equal(mentionedChats({ g: [m('1', 'delivered'), m('2', 'delivered'), m('3', 'read')] }, 'me', Date.now())[0].unread, 2)
assert.ok(src('app/(tabs)/index.tsx').includes('<Txt style={{ fontSize: 11, lineHeight: 14 }} weight="800" color="#fff">{mention}</Txt>'), 'count always shown')
ok('TC18 mention count')

// TC19–TC23: Home · Calls · Channels · Settings; Unknown chip beside Favorites; Channels left Status; Settings left ⋮.
assert.deepEqual(BOTTOM_TABS.map((t) => [t.key, t.route]), [['home', 'index'], ['calls', 'calls'], ['channels', 'updates'], ['settings', 'more']])
assert.ok(bottomTabActive('channels', 'updates', 'home') && bottomTabActive('settings', 'more', 'home') && !bottomTabActive('home', 'more', 'home'))
const home = src('app/(tabs)/index.tsx')
assert.ok(home.includes("(['All', 'Unread', 'Favorites'] as Filter[]).map((f) =>") && home.includes("label: t28h('t28.chip.unknown'), count: unreadUnknown")) // 28 Dec mockup: Unknown moved into Lists ▾
assert.ok(!home.includes("go('/more'"), 'Settings not in the ⋮ menu')
assert.ok(!src('features/status/StatusList.tsx').includes('<ChannelsUnderStatus />'))
assert.ok(src('app/(tabs)/updates.tsx').includes('<ChannelsScreen asTab />'))
// 21 Dec: the reference header — the back arrow only when Channels is opened as a page, never as the tab.
assert.ok(src('app/channels.tsx').includes('{!asTab && <Pressable onPress={() => router.back()}'))
const layout = src('app/(tabs)/_layout.tsx')
assert.ok(layout.includes('<Tabs.Screen name="updates" />') && layout.includes('<Tabs.Screen name="more" />'))
ok('TC19–23 bottom bar, Unknown chip, Channels tab, Settings tab')

// TC24: each reader sees their own name for the mentioned person.
const names: Record<string, string> = { s: 'Swetha' }
assert.equal(localizeMentions('hi @Swetha Exi!', ['Swetha Exi'], ['s'], (id) => names[id]), 'hi @Swetha!')
assert.equal(localizeMentions('@Swetha Exix', ['Swetha Exi'], ['s'], (id) => names[id]), '@Swetha Exix', 'word boundary')
assert.equal(localizeMentions('@A and @A B', ['A', 'A B'], ['x', 'y'], (id) => id.toUpperCase()), '@X and @Y', 'longest label first')
assert.equal(localizeMentions('@Raj', ['Raj'], ['r'], () => ''), '@Raj', 'no name → keep the label')
assert.ok(src('app/chat/[id].tsx').includes('<FormattedText text={mentionText ?? msg.body.text}'))
ok('TC24 mentions under the reader’s own contact name')

// TC25/TC26: only real crashes are reported at the next launch; privacy saves are guarded.
assert.ok(src('core/crash.tsx').includes("if (fatal) void saveCrash(e, 'fatal')"))
const ch = src('app/privacy/[channel].tsx')
assert.ok(ch.includes('async function guarded(') && ch.includes("e.kind === 'CONFLICT'"))
assert.ok(src('features/privacy/privacyRows.tsx').includes('{!!r.value &&'))
ok('TC25/26 crash report only for real crashes; privacy changes never throw unhandled')

// TC31/TC35: pinch + − / + zoom.
assert.equal(nextZoomStep(1, 1), 1.5); assert.equal(nextZoomStep(1, -1), 1); assert.equal(nextZoomStep(MAX_ZOOM, 1), MAX_ZOOM); assert.equal(nextZoomStep(2.3, -1), 2)
const crop = src('ui/PhotoCropper.tsx')
assert.ok(crop.includes("if (now.n !== prev.n) return") && crop.includes("accessibilityLabel={u('ui.zoomIn')}"))
ok('TC31/35 photo framing: pinch without jumps, − / + buttons')

// TC32–TC34, TC36: Show / Change; cover at 3:1; dashboard.
const ui = src('features/communities/CommunityUi.tsx')
assert.ok(ui.includes("cm(kind === 'cover' ? 'cm.showCover' : 'cm.showPhoto')") && ui.includes('<ImagePreview uri={preview?.uri ?? null}'))
assert.ok(ui.includes('aspectRatio: COVER_ASPECT') && ui.includes('export function CircleDashboardCard'))
const circles = src('app/(tabs)/circles.tsx')
// (later on 17 Dec, the owner's Circle UI: banner + white cards + round "+", on Home → Circle too)
assert.ok(circles.includes('<CircleListCard circle={item}') && circles.includes('<CreateCircleFab') && circles.includes('<CirclesBanner />'))
// 21 Dec (owner's reference): the Home Circle tab creates from "Create circle" under the list (no round +).
assert.ok(src('app/(tabs)/index.tsx').includes('<CircleListCard circle={item}') && src('app/(tabs)/index.tsx').includes('<CirclesEmpty')) // 23 Dec mockup: tiles live in the empty state
ok('TC32–34, 36 circle photos and dashboard')

// TC37: Original first, no Free.
assert.deepEqual(CROP_PRESETS, ['original', 'square', '4:5', '3:4', '9:16', '16:9'])
assert.equal(presetAspect('original', 400, 300), 4 / 3)
ok('TC37 crop shapes')

// TC38–TC41: simple status photo editor; TC40 photo failure message + fallbacks.
const ed = src('features/editor/MediaEditor.tsx')
assert.ok(ed.includes("const SIMPLE_ORDER = ['music', 'crop', 'sticker', 'text', 'draw']") && ed.includes("const simple = purpose === 'status' && !isVideo"))
assert.ok(src('features/status/ComposeStatus.tsx').includes("'red.photoFailed' : 'red.videoFailed'"))
assert.ok(src('features/editor/editorExport.ts').includes("imageRenderSpec(media.uri, doc.edit, 'standard')"))
assert.ok(readFileSync(new URL('../modules/exi-media/android/src/main/java/com/evolvex/exiwave/media/ImageRenderer.kt', import.meta.url), 'utf8').includes('catch (e: OutOfMemoryError)'))
ok('TC38–41 status photo editor')

// TC42/TC43: full-screen text status with font / colour / alignment.
assert.equal(nextOf(STATUS_FONTS, 'bold'), 'serif'); assert.equal(nextOf(STATUS_ALIGNS, 'right'), 'center')
assert.equal(statusFontStyle(undefined).fontWeight, '800')
const cs = src('features/status/ComposeStatus.tsx')
assert.ok(cs.includes("postTextStatus(text, bg, undefined, who, { font, align })") && cs.includes("accessibilityLabel={sx('sx.text.align')}"))
assert.ok(src('app/status/view.tsx').includes("textAlign: body?.align ?? 'center'"))
ok('TC42/43 text status')
console.log(`tester-1217b: ${n} groups passed`)
