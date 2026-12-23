import './setup'
import assert from 'node:assert'
import {
  MUTE_OPTIONS, DEFAULT_MUTE_OPTION, muteHours, mutedUntilFor, isMutedValue,
  pushConversationKey, shouldSilencePush,
  communityOfGroup, isCommunityManagedRefusal,
  decodeBase64Utf8, parseGroupEvent, membershipKind, toMembershipEntry, membershipText, addEntries, mergeByTime,
  createCommunityBody, canCreateCommunity, type MembershipEntry
} from '../src/features/groups/groupModel'
import { qgroupStrings, type QGroupKey } from '../src/core/i18n/extra/qa1109Group'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64')
const NOW = Date.parse('2026-11-09T10:00:00Z')

// ---- 38/39/40: one row of three options, exactly one selected, 8 hours pre-selected
assert.deepStrictEqual(MUTE_OPTIONS.map((o) => o.id), ['8h', '1w', 'always'])
assert.strictEqual(DEFAULT_MUTE_OPTION, '8h')
assert.strictEqual(muteHours('8h'), 8); assert.strictEqual(muteHours('1w'), 168); assert.strictEqual(muteHours('always'), 'always')
ok('mute offers 8 hours · 1 week · Always (in that order) with 8 hours pre-selected')

// ---- 41: the stored value mutes for exactly the chosen time (same encoding the server keeps)
assert.strictEqual(mutedUntilFor('8h', NOW), NOW + 8 * 3_600_000)
assert.strictEqual(mutedUntilFor('1w', NOW), NOW + 7 * 24 * 3_600_000)
assert.strictEqual(mutedUntilFor('always', NOW), -1)
assert.ok(isMutedValue(mutedUntilFor('8h', NOW), NOW + 7 * 3_600_000))
assert.ok(!isMutedValue(mutedUntilFor('8h', NOW), NOW + 8 * 3_600_000 + 1))
assert.ok(isMutedValue(-1, NOW + 1e12)); assert.ok(!isMutedValue(undefined, NOW)); assert.ok(!isMutedValue(0, NOW)); assert.ok(!isMutedValue(null, NOW))
ok('a mute lasts exactly 8 hours / 1 week, "Always" never ends, and an expired mute no longer silences')

assert.strictEqual(pushConversationKey({ type: 'message.new', conversationType: 'GROUP', groupId: 'AB-1', senderId: 'u1' }), 'group:ab-1')
assert.strictEqual(pushConversationKey({ type: 'message.new', conversationType: 'DIRECT', groupId: '', senderId: 'U2' }), 'direct:u2')
assert.strictEqual(pushConversationKey({ type: 'call.incoming', senderId: 'u2' }), null)
const muted = { 'group:ab-1': NOW + 1000, 'direct:u3': -1, 'direct:u4': NOW - 1 }
assert.ok(shouldSilencePush({ type: 'message.new', conversationType: 'GROUP', groupId: 'ab-1' }, muted, NOW))
assert.ok(shouldSilencePush({ type: 'message.new', conversationType: 'DIRECT', senderId: 'u3' }, muted, NOW))
assert.ok(!shouldSilencePush({ type: 'message.new', conversationType: 'DIRECT', senderId: 'u4' }, muted, NOW))
assert.ok(!shouldSilencePush({ type: 'call.incoming', conversationType: 'GROUP', groupId: 'ab-1' }, muted, NOW))
ok('a message push for a muted chat is silenced (calls and expired mutes are not)')

// ---- 64: exiting a community chat leaves the community, not the announcement group
const communities = [{ id: 'c1', name: 'Hostel', announcementGroupId: 'G-ANN' }, { id: 'c2', name: 'Old', announcementGroupId: null }]
assert.strictEqual(communityOfGroup(communities, 'g-ann')?.id, 'c1')
assert.strictEqual(communityOfGroup(communities, 'g-other'), null)
assert.strictEqual(communityOfGroup(null, 'g-ann'), null)
assert.ok(isCommunityManagedRefusal('Leave the community to stop getting its announcements. You can mute them instead.'))
assert.ok(!isCommunityManagedRefusal('You are not a member.'))
ok('a community\'s announcement chat is recognised so "Exit" leaves the community')

// ---- 44: create a community with no sector and no verification
assert.deepStrictEqual(createCommunityBody('  Hostel  ', 'FRIENDS', null), { name: 'Hostel', kind: 'FRIENDS' })
assert.deepStrictEqual(createCommunityBody('Jobs hub', 'INTEREST', 'JOBS'), { name: 'Jobs hub', kind: 'INTEREST', sector: 'JOBS' })
assert.ok(canCreateCommunity('A')); assert.ok(!canCreateCommunity('   '))
assert.strictEqual(createCommunityBody('x'.repeat(150), 'OTHER', null).name.length, 100)
ok('a community can be created with just a name (sector optional, never sent when not chosen)')

// ---- 65: membership system lines from the server's group-event envelopes
assert.strictEqual(decodeBase64Utf8(b64('{"a":"తెలుగు ✓ 😀"}')), '{"a":"తెలుగు ✓ 😀"}')
const payload = (event: string, actorId: string | null, subjectId: string | null) => b64(JSON.stringify({ groupId: 'G1', event, actorId, subjectId }))
assert.deepStrictEqual(parseGroupEvent(payload('group.member-joined', 'A', 'B')), { groupId: 'g1', event: 'group.member-joined', actorId: 'a', subjectId: 'b' })
assert.strictEqual(parseGroupEvent('not-json'), null); assert.strictEqual(parseGroupEvent(null), null)
assert.strictEqual(parseGroupEvent(b64('{"event":"x"}')), null)
assert.strictEqual(membershipKind('group.settings-updated'), null); assert.strictEqual(membershipKind('group.role-changed'), null)
assert.strictEqual(toMembershipEntry('e1', '2026-11-09T10:00:00Z', parseGroupEvent(payload('group.settings-updated', 'a', null))), null)
ok('group-event payloads are decoded; settings / role events are not membership lines')

const line = (event: string, a: string | null, s: string | null, me: string | null) =>
  membershipText(toMembershipEntry('e', '2026-11-09T10:00:00Z', parseGroupEvent(payload(event, a, s)))!, me).key
assert.strictEqual(line('group.member-joined', 'admin', 'x', 'me'), 'qgroup.ev.added')
assert.strictEqual(line('group.member-joined', 'me', 'x', 'me'), 'qgroup.ev.youAdded')
assert.strictEqual(line('group.member-joined', 'admin', 'me', 'me'), 'qgroup.ev.addedYou')
assert.strictEqual(line('group.member-joined', 'x', 'x', 'me'), 'qgroup.ev.joined')
assert.strictEqual(line('group.member-joined', 'me', 'me', 'me'), 'qgroup.ev.youJoined')
assert.strictEqual(line('group.member-removed', 'admin', 'x', 'me'), 'qgroup.ev.removed')
assert.strictEqual(line('group.member-removed', 'me', 'x', 'me'), 'qgroup.ev.youRemoved')
assert.strictEqual(line('group.member-removed', 'admin', 'me', 'me'), 'qgroup.ev.removedYou')
assert.strictEqual(line('group.member-removed', null, 'x', 'me'), 'qgroup.ev.wasRemoved')
assert.strictEqual(line('group.member-left', 'x', 'x', 'me'), 'qgroup.ev.left')
assert.strictEqual(line('group.member-left', 'me', 'me', 'me'), 'qgroup.ev.youLeft')
assert.strictEqual(line('group.member-left', 'admin', 'x', 'me'), 'qgroup.ev.removed') // community removal mirrored as "left"
ok('"Admin added X", "X joined", "X was removed", "X left" — worded from the viewer\'s side ("You…" / "…you")')

const e = (id: string, at: string): MembershipEntry => ({ id, groupId: 'g1', kind: 'joined', actorId: 'a', subjectId: 'b', at })
const list = addEntries([e('1', '2026-11-09T10:00:00Z')], [e('1', '2026-11-09T10:00:00Z'), e('0', '2026-11-09T09:00:00Z'), e('2', '2026-11-09T11:00:00Z')])
assert.deepStrictEqual(list.map((x) => x.id), ['0', '1', '2'])
assert.strictEqual(addEntries([], Array.from({ length: 250 }, (_, i) => e(String(i), new Date(NOW + i * 1000).toISOString())), 200).length, 200)
const merged = mergeByTime([{ id: 'm1', sentAt: '2026-11-09T09:30:00Z' }, { id: 'm2', sentAt: '2026-11-09T10:30:00Z' }], [{ id: 'l1', sentAt: '2026-11-09T10:00:00Z' }])
assert.deepStrictEqual(merged.map((x) => x.id), ['m1', 'l1', 'm2'])
ok('the same event delivered twice (socket + sync) shows once; lines sit between messages by time')

// ---- i18n: every key translated, placeholders kept
const keys = Object.keys(qgroupStrings.en) as QGroupKey[]
for (const lang of ['te', 'ta', 'hi'] as const) {
  for (const k of keys) {
    const v = qgroupStrings[lang][k]
    assert.ok(v && v.trim().length > 0, `${lang} ${k}`)
    for (const ph of qgroupStrings.en[k].match(/\{\w+\}/g) ?? []) assert.ok(v.includes(ph), `${lang} ${k} keeps ${ph}`)
    if (k !== 'qgroup.ok') assert.notStrictEqual(v, qgroupStrings.en[k], `${lang} ${k} is translated`)
  }
}
ok('every string is translated to Telugu, Tamil and Hindi with its {placeholders}')

console.log(`qa1109 group: ${n} checks passed`)
