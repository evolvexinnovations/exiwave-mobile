import './setup'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { adminInviteIdOf, adminInviteMessage, adminInviteLink, daysLeft } from '../src/features/channels/adminInvite'

// 30 Dec (owner): "transfer ownership button should be added in channel info … invite as admin and make it as an admin".
const ID = '0b6f2c1e-8f1a-4c2b-9d3e-1a2b3c4d5e6f'
const msg = adminInviteMessage('Accept this invitation to be an admin for my ExiWave channel, Hiring', ID)
assert.equal(adminInviteIdOf({ text: msg }), ID, 'the chat message carries the invite')
assert.equal(adminInviteIdOf({ text: 'https://web.exiwave.org/#/channel-admin-invite/not-a-uuid' }), null)
assert.equal(adminInviteIdOf({ text: 'https://evil.example/#/channel-admin-invite/' + ID }), null, 'only web.exiwave.org links')
assert.equal(adminInviteIdOf({ text: msg, transferId: 'x' }), null)
assert.equal(adminInviteLink(ID), `https://web.exiwave.org/#/channel-admin-invite/${ID}`)
const now = Date.parse('2026-12-30T12:00:00Z')
assert.equal(daysLeft('2027-01-06T12:00:00Z', now), 7)
assert.equal(daysLeft('2026-12-30T11:00:00Z', now), 0)

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const ch = read('src/app/channel/[id].tsx'), info = read('src/app/channel-info.tsx'), chat = read('src/app/chat/[id].tsx'), push = read('src/core/push/push.ts')
assert.ok(ch.includes('channelsApi.inviteAdmin(channelId, found.id)') && ch.includes("sendDirect(found.id, adminInviteMessage(ca('ca30.chatLine'"), 'Add admin sends an invite + a chat message')
assert.ok(!ch.includes('channelsApi.addAdmin(channelId, found.id)'), 'no longer made admin straight away')
assert.ok(info.includes("c.myRole === 'OWNER' && <>{divider}{row('swap-horizontal-outline', ca30('ca30.transfer')"), 'Transfer ownership in Channel info (owner)')
assert.ok(info.includes("row('shield-half-outline', ca30('ca30.admins')"), 'Admins row in Channel info')
assert.ok(chat.includes('<ChannelAdminInviteCard inviteId={adminInviteIdOf(msg.body)!}'), 'chat shows the invite card')
assert.ok(push.includes("case 'channel.admin-invite'") && push.includes("pathname: '/channel-admin-invite'"), 'the notification opens the invite')
const screen = read('src/app/channel-admin-invite.tsx')
assert.ok(screen.includes("ca('ca30.accept')") && screen.includes("ca('ca30.viewChannel')") && screen.includes('daysLeft(inv.expiresAt)'), 'invite screen like the mockup')
console.log('ok channel admin invite + transfer ownership (16 checks)')
