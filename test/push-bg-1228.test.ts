import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'

// 28 Dec (owner): "push notifications are not working properly for messages or any kind of activities" (mobile).
// The socket stayed open in the background, so the server thought the phone was online and sent no real push.
const read = (p: string) => readFileSync(p, 'utf8')
const ws = read('src/core/realtime/ws.ts'), call = read('src/core/calls/callStore.ts'), vc = read('src/features/voicechat/voiceChatStore.ts')

assert.ok(/export const BACKGROUND_PAUSE_MS = 5000/.test(ws), 'socket closes 5 s after leaving the screen')
assert.ok(ws.includes("} else if (s === 'background') {") && ws.includes('this.schedulePause()'), 'background → pause scheduled')
assert.ok(ws.includes('this.paused = true') && ws.includes('void this.client.deactivate()'), 'pause closes the socket')
assert.ok(ws.includes("if (this.paused) { this.paused = false; if (this.client && !this.client.connected) this.client.activate() }"), 'back on screen → reconnect')
assert.ok(ws.includes('if (!regained || !this.client || this.paused) return'), 'network change does not reopen a paused socket')
assert.ok(ws.includes('if (this.busy()) { this.schedulePause(); return }'), 'never during a call')
assert.ok(call.includes("realtime.setKeepAlive('call', () => useCallStore.getState().phase !== 'idle')"), 'calls keep it open')
assert.ok(vc.includes("realtime.setKeepAlive('voicechat', () => useVoiceChat.getState().phase !== 'idle')"), 'voice chats keep it open')
console.log('push-bg-1228: ok')

// 28 Dec (phone log: "Couldn't get channel for the notifications - trigger is 'null'. Fallback to
// 'expo_notifications_fallback_notification_channel'"): every banner the app raised itself went to the silent fallback.
const notifier = read('src/features/chat/notifier.ts'), like = read('src/features/status/likeNotice.ts'), parts = read('src/features/notifications/NotifParts.tsx')
assert.ok(notifier.includes("return Platform.OS === 'android' && channelId ? { channelId } : null"), 'immediate() puts the channel in the trigger')
assert.equal((notifier.match(/trigger: immediate\(/g) ?? []).length, 3, 'chat, reaction and tray banners use it')
assert.ok(!/trigger: null/.test(notifier + like + parts + vc), 'no immediate notification without a channel on Android')
assert.ok(like.includes("trigger: Platform.OS === 'android' ? { channelId: 'default' } : null"), 'status likes on the general channel')
console.log('push-channel-1228: ok')
