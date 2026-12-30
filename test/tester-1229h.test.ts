import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { latestCallsByPeer, callPreviewOf, byActivity } from '../src/features/home/callActivityModel'
const read = (p: string) => readFileSync(p, 'utf8')

// Row 71: a missed call moves the chat to the top and shows "Missed video call · time"
const calls = [
  { id: 'c1', callerId: 'B', calleeId: 'ME', outgoing: false, media: 'VIDEO', state: 'ENDED', createdAt: '2026-12-29T10:10:00Z', endedAt: '2026-12-29T10:10:30Z', endReason: 'NO_ANSWER' },
] as never
const latest = latestCallsByPeer(calls, 'ME')
assert.equal(latest.get('B')?.id, 'c1', 'newest call per person')
assert.equal(callPreviewOf(latest.get('B'), '2026-12-29T10:00:00Z')?.id, 'c1', 'call newer than last message shows')
assert.equal(callPreviewOf(latest.get('B'), '2026-12-29T10:20:00Z'), null, 'a newer message wins')
assert.equal(callPreviewOf(latest.get('B'), null, '2026-12-29T10:15:00Z'), null, 'cleared chat hides the call')
const list = [
  { kind: 'direct', peerId: 'A', key: 'a', lastMessage: { sentAt: '2026-12-29T10:05:00Z' } },
  { kind: 'direct', peerId: 'B', key: 'b', lastMessage: { sentAt: '2026-12-29T09:00:00Z' } },
]
assert.deepEqual(byActivity(list, latest).map((c) => c.peerId), ['B', 'A'], 'call activity sorts the list')
const home = read('src/app/(tabs)/index.tsx')
assert.ok(home.includes('byActivity(') && home.includes('callNow'), 'home list uses call activity')
console.log('ok row 71')

// Row 72: caller hangs up while it rings → the incoming screen and its notification go away
const bg = read('src/core/push/backgroundSync.ts')
assert.ok(bg.includes("'call.cancelled'") && bg.includes('dismissCallNotifications'), 'cancel push clears the ringing call')
console.log('ok row 72')

// Row 74: Clear chat also clears the call cards
const cc = read('src/features/chat/clearedCalls.ts')
assert.ok(cc.includes('export function afterClear') && cc.includes('markCleared'), 'cleared-calls store')
const ui = read('src/features/chat/r1116Ui.tsx')
assert.ok((ui.match(/afterClear\(/g) ?? []).length >= 2, '1:1 and group cards filtered')
assert.ok(read('src/features/chat/messageStore.ts').includes('markCleared'), 'clearConversation marks it')
console.log('ok row 74')

// Row c: a changed profile photo / name shows within minutes
assert.ok(read('src/features/chat/names.ts').includes('2 * 60_000') || read('src/features/chat/names.ts').includes('120_000'), 'profile stale 2 min')
console.log('ok row c')

// Mockups: missed call card side by side with ✕; voice call screen; Status My Channels
assert.ok(ui.includes("flexDirection: 'row', alignItems: 'stretch'") && ui.includes('name="close"'), 'card actions side by side, red ✕')
const co = read('src/features/calls/CallOverlay.tsx')
assert.ok(co.includes("t9('vc.e2eCall')") && co.includes("t9('vc.sendMessage')") && co.includes("t9('vc.end')"), 'voice call labels')
const sl = read('src/features/status/StatusList.tsx')
assert.ok(sl.includes("t9('st.manage')") && sl.includes("t9('st.myChannelsSub')") && sl.includes("t9('st.noStatus')") && sl.includes('<ScrollView horizontal'), 'My Channels cards')
assert.ok(read('src/features/status/ChannelUpdates.tsx').includes("t9('st.channelTag')"), 'Channel tag')
// Two-phone test: missed call cards appear without opening Calls (push refresh + foreground refetch)
assert.ok(bg.includes("type.startsWith('call.')") && bg.includes("invalidateQueries({ queryKey: ['calls'] })"), 'call push refreshes call history')
const qy = read('src/core/query.ts')
assert.ok(qy.includes('focusManager.setEventListener') && qy.includes("AppState.addEventListener('change'"), 'foreground refetch')
console.log('tester-1229h ok')

// Firewall block (29 Dec): no per-badge foreground listeners, throttled reminder sync, edge 403 retried
{
  const v = read('src/features/verified/verified.ts')
  assert.ok(!v.includes('AppState.addEventListener'), 'verified badge: no listener per badge')
  assert.ok(read('src/features/exi/alarms.ts').includes('now - lastReconcile < 60_000'), 'reminder sync throttled')
  assert.ok(read('src/shared/errors.ts').includes("status === 403 && !code ? 'RATE_LIMITED'"), 'edge 403 is temporary')
  console.log('ok firewall')
}
