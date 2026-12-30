import assert from 'node:assert'
import {
  headerLayout, headerFixedWidth, TITLE_EM, listTickFor, nextReactionActivity, reactionShown, reactionPreview, reactionNotice, quoteOf,
  groupMemberLine, shouldShowOffline, SOCKET_DOWN_MS, staleMisses, budgetLeft, RECHECK_DAILY_BUDGET, buildPeople, type ReactionActivity, type ReactionEvent
} from '../src/features/home/listModel'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// ---- 72: "ExiWave" never wraps in the home header
for (let w = 300; w <= 520; w += 4) {
  const l = headerLayout(w)
  if (w >= 320) assert.ok(w - headerFixedWidth(l) >= l.title * TITLE_EM, `title fits at ${w}dp`)
  assert.ok(l.button >= 32 && l.gap >= 3)
}
assert.strictEqual(headerLayout(360).showBusiness, false, '360 dp phones move Businesses into the menu')
// TC-301: with the Wave button gone, typical 393 dp phones have room for Businesses again.
assert.strictEqual(headerLayout(393).showBusiness, true)
assert.strictEqual(headerLayout(450).showBusiness, true, 'wide phones keep every icon')
assert.strictEqual(headerLayout(450).button, 40)
assert.ok(headerLayout(320).title < headerLayout(450).title, 'the title shrinks only on tight screens')
ok('the header fits "ExiWave" on one line from 320 to 520 dp (Businesses moves to ⋮ first)')

// ---- 45/46: ticks on MY last message in the list
assert.strictEqual(listTickFor({ fromMe: true, state: 'sent' }), 'sent')
assert.strictEqual(listTickFor({ fromMe: true, state: 'delivered' }), 'delivered')
assert.strictEqual(listTickFor({ fromMe: true, state: 'read' }), 'read')
assert.strictEqual(listTickFor({ fromMe: true, state: 'sending' }), 'sending')
assert.strictEqual(listTickFor({ fromMe: false, state: 'delivered' }), null, 'never on their messages')
assert.strictEqual(listTickFor({ fromMe: true, state: 'read', deleted: true }), null, 'never on a deleted message')
assert.strictEqual(listTickFor({ fromMe: true, state: 'sent', body: { kind: 'system' } }), null, 'never on a system line')
assert.strictEqual(listTickFor(null), null)
ok('single grey / double grey / double blue tick only on my own last message')

// ---- 91: reaction activity in the chat list
const ME = 'me', NEETHA = 'u-neetha'
function ev(o: Partial<ReactionEvent>): ReactionEvent {
  return { key: 'direct:u-neetha', from: ME, emoji: '👍', targetId: 'm1', targetFromMe: false, targetText: 'hello', at: '2026-11-16T10:00:00.000Z', ...o }
}
{
  let a: ReactionActivity | undefined
  a = nextReactionActivity(a, ev({}), ME)
  assert.deepStrictEqual(a && [a.from, a.emoji, a.targetText], [ME, '👍', 'hello'])
  a = nextReactionActivity(a, ev({ from: NEETHA, emoji: '❤️', targetId: 'm2', targetFromMe: true, targetText: '📷 Photo', at: '2026-11-16T10:05:00.000Z' }), ME)
  assert.strictEqual(a?.from, NEETHA)
  // An older event never replaces a newer one
  assert.strictEqual(nextReactionActivity(a, ev({ at: '2026-11-16T09:00:00.000Z' }), ME), a)
  // Someone else's reaction to someone else's message doesn't count (groups)
  assert.strictEqual(nextReactionActivity(a, ev({ from: 'u-x', targetFromMe: false, at: '2026-11-16T11:00:00.000Z' }), ME), a)
  // Taking back the SHOWN reaction clears the line; taking back another one keeps it
  assert.strictEqual(nextReactionActivity(a, ev({ from: ME, remove: true, targetId: 'm9' }), ME), a)
  assert.strictEqual(nextReactionActivity(a, ev({ from: NEETHA, remove: true, targetId: 'm2', targetFromMe: true }), ME), undefined)
}
{
  const a: ReactionActivity = { from: ME, emoji: '👍', targetId: 'm1', targetFromMe: false, targetText: 'hello', at: '2026-11-16T10:00:00.000Z' }
  assert.strictEqual(reactionShown(a, '2026-11-16T09:59:00.000Z'), true, 'newer than the last message → shown')
  assert.strictEqual(reactionShown(a, '2026-11-16T10:01:00.000Z'), false, 'a newer message replaces it')
  assert.strictEqual(reactionShown(undefined, null), false)
  const w = { you: 'You', youReacted: 'You reacted {emoji} to “{text}”', nameReacted: '{name} reacted {emoji} to “{text}”' }
  assert.strictEqual(reactionPreview(a, ME, () => 'x', w), 'You reacted 👍 to “hello”')
  assert.strictEqual(reactionPreview({ ...a, from: NEETHA, emoji: '❤️', targetText: '📷 Photo' }, ME, () => 'Neetha Rao', w), 'Neetha reacted ❤️ to “📷 Photo”')
  assert.strictEqual(reactionPreview({ ...a, from: NEETHA }, ME, () => '+91 98480 12345', w), '+91 98480 12345 reacted 👍 to “hello”', 'a number stays whole')
  assert.strictEqual(quoteOf('a  very\nlong message that goes on and on and on and on', 20), 'a very long message…')
}
ok('the list shows the latest reaction ("You reacted 👍 to “hello”") until a newer message; take-backs clear it')

// ---- 90: reaction notification text
{
  const w = { withText: '{name} reacted {emoji} to your message: “{text}”', noText: '{name} reacted {emoji} to your message' }
  assert.strictEqual(reactionNotice('Neetha', '👍', 'hello', w), 'Neetha reacted 👍 to your message: “hello”')
  assert.strictEqual(reactionNotice('Neetha', '👍', null, w), 'Neetha reacted 👍 to your message', 'previews off: no message text')
}
ok('reaction notification: "User A reacted 👍 to your message: “…”" (no text when previews are off)')

// ---- 86: group member names
{
  const line = groupMemberLine([
    { userId: ME, profileName: 'Me' },
    { userId: 'a', saved: 'Ravi', profileName: 'R' },
    { userId: 'b', phone: '+919848012345', profileName: 'Kiran' },
    { userId: 'c', profileName: 'Zoya' },
    { userId: 'd', saved: 'Anil' }
  ], ME, 'You')
  assert.strictEqual(line, 'Anil, Ravi, +919848012345, ~Zoya, You')
  assert.strictEqual(groupMemberLine([], ME, 'You'), '')
}
ok('group subtitle: saved names first (A–Z), then numbers / ~profile names, "You" last')

// ---- 3: the offline strip
{
  const up = { started: true, connected: true, downSince: null }
  const down = (since: number) => ({ started: true, connected: false, downSince: since })
  assert.strictEqual(shouldShowOffline({ isConnected: false }, up, 0), true, 'no network at all')
  assert.strictEqual(shouldShowOffline({ isConnected: true, isInternetReachable: false }, up, 0), false, 'internet check fails but ExiWave is connected')
  assert.strictEqual(shouldShowOffline({ isConnected: true, isInternetReachable: false }, down(1000), 1000 + SOCKET_DOWN_MS - 1), false, 'not yet')
  assert.strictEqual(shouldShowOffline({ isConnected: true, isInternetReachable: false }, down(1000), 1000 + SOCKET_DOWN_MS), true, 'Wi-Fi without internet')
  assert.strictEqual(shouldShowOffline({ isConnected: true, isInternetReachable: true }, down(0), 99_999), false, 'server down is not "offline"')
  assert.strictEqual(shouldShowOffline({ isConnected: true, isInternetReachable: null }, down(0), 99_999), false, 'unknown never flashes')
  assert.strictEqual(shouldShowOffline({ isConnected: true, isInternetReachable: false }, { started: false, connected: false, downSince: null }, 99_999), false, 'signed out: only Android decides')
}
ok('offline strip: no network, or Wi-Fi without internet once ExiWave’s connection is down too')

// ---- 75: stale "not on ExiWave" re-checked
{
  const now = 10_000_000
  const checked = { d1: now - 1000, d2: now - 7 * 3600_000, d3: now - 9 * 3600_000, d4: now - 9 * 3600_000 }
  const hits = { d4: 'u4' }
  assert.deepStrictEqual(staleMisses(checked, hits, now, 6 * 3600_000, 10), ['d3', 'd2'], 'oldest misses first, hits never')
  assert.deepStrictEqual(staleMisses(checked, hits, now, 6 * 3600_000, 1), ['d3'], 'within budget')
  assert.deepStrictEqual(staleMisses(checked, hits, now, 500, 0), [])
  assert.strictEqual(budgetLeft(null, '2026-11-16'), RECHECK_DAILY_BUDGET)
  assert.strictEqual(budgetLeft({ day: '2026-11-16', count: 2000 }, '2026-11-16'), RECHECK_DAILY_BUDGET - 2000)
  assert.strictEqual(budgetLeft({ day: '2026-11-15', count: 9999 }, '2026-11-16'), RECHECK_DAILY_BUDGET, 'a new day resets the budget')
}
ok('numbers once "not on ExiWave" are asked again (oldest first, within a daily budget)')

// ---- 79: New Chat lists every phone contact
{
  const r = buildPeople({
    entries: [
      { e164: '+919000000001', name: 'Bala', digest: 'h1' },
      { e164: '+919000000002', name: 'Anu', digest: 'h2' },
      { e164: '+919000000003', name: '', digest: 'h3' },
      { e164: '+919000000004', name: 'Me myself', digest: 'h4' },
      { e164: '+919000000005', name: 'Bala office', digest: 'h5' }
    ],
    hits: { h1: 'u1', h4: ME, h5: 'u1' },
    contacts: [{ userId: 'u1', name: 'Bala' }, { userId: 'u9', name: 'Zed (by username)' }],
    saved: [{ name: 'Card guy', phone: '+919000000077' }, { name: 'Anu again', phone: '+919000000002' }, { name: 'Joined', phone: '+919000000088', userId: 'u8' }],
    myId: ME
  })
  assert.deepStrictEqual(r.on.map((p) => [p.userId, p.name, p.isContact]), [['u1', 'Bala', true], ['u8', 'Joined', false], ['u9', 'Zed (by username)', true]])
  assert.deepStrictEqual(r.invite.map((p) => [p.name, p.phone]), [['+919000000003', '+919000000003'], ['Anu', '+919000000002'], ['Card guy', '+919000000077']])
  assert.ok(!r.on.some((p) => p.userId === ME), 'never yourself')
  assert.ok(r.invite.find((p) => p.name === 'Card guy')?.saved, 'saved-in-ExiWave numbers are marked')
}
ok('New Chat: everyone on ExiWave with Message, every other phone contact with Invite, one row each')

console.log(`\n${n} checks passed`)
