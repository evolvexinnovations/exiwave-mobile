import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import nacl from 'tweetnacl'
import { shouldOfferRestore, skippedMarker, restoreSkipKey } from '../src/features/backup/restoreOffer'
import { isUnknownChat } from '../src/features/home/unknownChats'
import { home1202Strings } from '../src/core/i18n/extra/home1202'
import { channel1202Strings } from '../src/core/i18n/extra/channel1202'
import { extractOtp } from '../src/features/auth/otpCode'
import { buildIdentity, identityFingerprint, identitySentKey } from '../src/features/devices/identityModel'
import { secretboxAsync, secretboxOpenAsync, setSecretboxNative, NATIVE_MIN_BYTES } from '../src/core/crypto/secretboxCore'
import { galleryToPicked } from '../src/features/chat/chatGalleryModel'
import { selfChatState } from '../src/features/chat/selfTicks'
import { searchMessages, selfSearchWords } from '../src/features/home/messageSearch'

let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

async function main() {
  // Restore offer: asked once per backup, not on every start.
  assert.equal(shouldOfferRestore(false, null, null), false)
  assert.equal(shouldOfferRestore(true, '2026-12-01T10:00:00Z', null), true)
  assert.equal(shouldOfferRestore(true, '2026-12-01T10:00:00Z', skippedMarker('2026-12-01T10:00:00Z')), false)
  assert.equal(shouldOfferRestore(true, '2026-12-02T10:00:00Z', skippedMarker('2026-12-01T10:00:00Z')), true, 'a newer backup is offered again')
  assert.equal(shouldOfferRestore(true, null, skippedMarker(null)), false)
  assert.ok(restoreSkipKey('u1') !== restoreSkipKey('u2'))
  ok('restore: Skip is remembered per backup; a newer backup is offered once')

  // Unknown chip.
  const names: Record<string, string> = { a: 'Asha', b: '  ' }
  const saved = (id: string) => names[id]
  assert.equal(isUnknownChat({ kind: 'direct', peerId: 'a' } as never, 'me', saved), false)
  assert.equal(isUnknownChat({ kind: 'direct', peerId: 'b' } as never, 'me', saved), true, 'blank name = unknown')
  assert.equal(isUnknownChat({ kind: 'direct', peerId: 'z' } as never, 'me', saved), true)
  assert.equal(isUnknownChat({ kind: 'direct', peerId: 'me' } as never, 'me', saved), false, 'Message yourself')
  assert.equal(isUnknownChat({ kind: 'group', peerId: 'g' } as never, 'me', saved), false)
  const home = read('src/app/(tabs)/index.tsx')
  assert.ok(home.includes("['All', 'Unread', 'Favorites', 'Mentions', 'Unknown']") && home.includes("filter === 'Unknown' && !isUnknownChat("))
  ok('Unknown chip: unsaved one-to-one numbers only (groups, circles and self excluded)')

  // Home tab instead of "Chats" twice; no Settings tab.
  const tabs = read('src/app/(tabs)/_layout.tsx')
  const tabList = tabs.slice(tabs.indexOf('const TABS'), tabs.indexOf('] as const'))
  assert.ok(tabList.includes("labelKey: 'h12.home'") && !tabList.includes("'tab.chats'") && !tabList.includes("name: 'more'"))
  assert.ok(tabs.includes('<Tabs.Screen name="more" options={{ href: null }} />'))
  ok('bottom bar: Home, Calls, +, Games, Exi (no "Chats" twice, no Settings)')

  // New list: groups and unsaved numbers have a name to show.
  assert.ok(home.includes("c.kind === 'group' ? tr('group.default')") && home.includes("h12('h12.unknown')"))
  ok('New list: groups (and unknown numbers) are listed')

  for (const [label, all] of [['home', home1202Strings], ['channel', channel1202Strings]] as const) {
    const en = Object.keys(all.en)
    for (const lang of ['te', 'ta', 'hi'] as const) for (const k of en) assert.ok((all[lang] as Record<string, string>)[k]?.trim(), `${label} ${lang} ${k}`)
  }
  ok('new strings in English, Telugu, Tamil and Hindi')

  // 11 Dec (owner): deleting a channel removes it for everyone; nobody (owner or admin) can reopen it.
  const ch = read('src/app/channel/[id].tsx')
  assert.ok(!ch.includes('channelsApi.reopen(') && !ch.includes("c12('c12.reopen')"), 'no Reopen button anywhere')
  assert.ok(ch.includes("qc.removeQueries({ queryKey: ['channel', id] })") && ch.includes('router.back()'), 'leaves the deleted channel and drops it from lists')
  assert.ok(read('src/core/i18n/extra/channel1202.ts').includes('This can’t be undone.'))
  ok('channels: delete removes the channel for everyone, no Reopen')

  // Automatic OTP.
  assert.equal(extractOtp('Your ExiWave code is 482913. Don’t share it.'), '482913')
  assert.equal(extractOtp('<#> 123456 is your verification code FA+9qCX9VSu'), '123456')
  assert.equal(extractOtp('Order 99887766 shipped. OTP: 135 790'), '135790', 'spaced code next to "OTP", not the order number')
  assert.equal(extractOtp('Call 1800-123-4567 for help, code 246810'), '246810')
  assert.equal(extractOtp('మీ ExiWave కోడ్ 112233'), '112233')
  assert.equal(extractOtp('no digits here'), null)
  assert.equal(extractOtp('1234567 only seven'), null)
  assert.equal(extractOtp(null), null)
  assert.equal(extractOtp('code 9876', 4), '9876')
  const otp = read('src/app/onboarding/otp.tsx')
  assert.ok(otp.includes('autoComplete="sms-otp"') && otp.includes('textContentType="oneTimeCode"') && otp.includes('waitForSmsCode(LENGTH)') && otp.includes('stopWaitingForSmsCode()'))
  assert.ok(read('src/app/settings/change-number.tsx').includes('waitForSmsCode(codeLen)'))
  const kt = 'modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/'
  const sms = read(kt + 'SmsConsent.kt')
  assert.ok(sms.includes('startSmsUserConsent(null)') && sms.includes('SmsRetriever.SEND_PERMISSION') && sms.includes('"com.google.android.gms"'))
  assert.ok(read('modules/exi-calls/android/build.gradle').includes('play-services-auth-api-phone'))
  ok('OTP: code read from the SMS after the person allows it (sign-in and change number); keyboard autofill hint too')

  // Device identity (instead of IMEI).
  const id = buildIdentity({ hardwareId: 'a1b2\u0000c3', model: 'V2207', manufacturer: 'vivo', os: 'Android', osVersion: '14', appVersion: '1.1.0' })
  assert.deepEqual(id, { hardwareId: 'a1b2c3', model: 'V2207', manufacturer: 'vivo', osVersion: 'Android 14', appVersion: '1.1.0' })
  assert.equal(buildIdentity({ model: 'x'.repeat(100) }).model?.length, 64)
  assert.equal(buildIdentity({ hardwareId: '   ' }).hardwareId, null)
  assert.notEqual(identityFingerprint(id), identityFingerprint({ ...id, appVersion: '1.2.0' }))
  assert.ok(identitySentKey('d1') !== identitySentKey('d2'))
  const svc = read('src/core/AppServices.tsx')
  assert.ok(svc.includes('reportDeviceIdentity(keysDeviceId)'))
  assert.ok(svc.includes("import './crypto/secretboxFast'"), 'native secretbox wired at start')
  assert.ok(read('src/features/devices/identity.ts').includes("apiPut('/devices/me/identity', id)"))
  ok('sign-in notes this phone: Android ID / model / maker / OS / app version (sent again only when it changes)')

  // Media encryption off the JS thread — same bytes as tweetnacl.
  const key = nacl.randomBytes(32), nonce = nacl.randomBytes(24)
  const big = nacl.randomBytes(NATIVE_MIN_BYTES + 5), small = nacl.randomBytes(100)
  let calls = 0
  setSecretboxNative(() => ({}))
  assert.deepEqual(await secretboxAsync(big, nonce, key), nacl.secretbox(big, nonce, key), 'no native: tweetnacl')
  setSecretboxNative(() => ({ seal: async (m, no, k) => { calls++; return nacl.secretbox(m, no, k) }, open: async (b, no, k) => { calls++; return nacl.secretbox.open(b, no, k) } }))
  const sealed = await secretboxAsync(big, nonce, key)
  assert.deepEqual(sealed, nacl.secretbox(big, nonce, key))
  assert.deepEqual(await secretboxOpenAsync(sealed, nonce, key), big)
  assert.equal(calls, 2, 'large media goes native')
  await secretboxAsync(small, nonce, key); assert.equal(calls, 2, 'small data stays in JS')
  const bad = sealed.slice(); bad[bad.length - 1] ^= 1
  assert.equal(await secretboxOpenAsync(bad, nonce, key), null, 'tampered = refused')
  setSecretboxNative(() => ({ seal: async () => { throw new Error('boom') }, open: async () => new Uint8Array(3) }))
  assert.deepEqual(await secretboxAsync(big, nonce, key), nacl.secretbox(big, nonce, key), 'native error → tweetnacl')
  assert.deepEqual(await secretboxOpenAsync(sealed, nonce, key), big, 'odd native answer → tweetnacl')
  assert.equal(await secretboxOpenAsync(sealed, nonce.slice(0, 10), key), null)
  setSecretboxNative(() => ({}))
  assert.ok(read('src/features/chat/messageStore.ts').includes('await sealMediaAsync(input.bytes)'))
  assert.ok(read('src/features/chat/attachments.ts').includes('await openMediaBytesAsync(raw'))
  const sm = read('src/features/status/model.ts')
  assert.ok(sm.includes('await sealMediaAsync(draft.bytes)') && sm.includes('await openMediaAsync(') && sm.includes('return secretboxAsync(plain, chunkNonce(') && sm.includes('await secretboxOpenAsync(sealed, chunkNonce('))
  const mod = read(kt + 'ExiCallsModule.kt')
  assert.ok(mod.includes('AsyncFunction("secretboxSeal")') && mod.includes('AsyncFunction("secretboxOpen")') && mod.includes('SmsConsent.register('))
  assert.ok(read(kt + 'NaclSecretbox.kt').includes('fun seal(') )
  ok('videos/photos: sealed and opened natively off the screen thread (tweetnacl-identical; falls back safely)')

  // Camera records 2 Mbit/s → no re-encode before sending; Gallery stays inside ExiWave.
  assert.ok(read('src/features/camera/InAppCamera.tsx').includes("videoBitrate={kind === 'video' ? CAMERA_VIDEO_BITRATE : undefined}"))
  const chat = read('src/app/chat/[id].tsx')
  assert.ok(chat.includes('<ChatGallery visible={galleryOpen}') && chat.includes('setGalleryOpen(true)') && !chat.includes('launchCameraAsync'))
  const v = galleryToPicked({ id: '1', uri: 'file:///v.mp4', mediaType: 'video', width: 720, height: 1280, duration: 10.4, filename: 'v.mp4' })
  assert.deepEqual(v, { uri: 'file:///v.mp4', type: 'video', mimeType: 'video/mp4', fileName: 'v.mp4', width: 720, height: 1280, duration: 10400 })
  assert.equal(galleryToPicked({ id: '2', uri: 'file:///p.png', mediaType: 'photo', width: 1, height: 1, filename: 'p.png' }).mimeType, 'image/png')
  ok('chat: Gallery opens ExiWave’s own grid (Android picker only via "All photos"); camera videos need no re-encode')

  // Seen on the phone (2 Dec, 8:10 pm): "No messages yet" upside down; self messages stayed grey ✓.
  for (const f of ['src/app/chat/[id].tsx', 'src/app/channel/[id].tsx', 'src/app/broadcast/[id].tsx']) assert.ok(!read(f).includes('scaleY: -1'), f + ': React Native already flips the empty view of an inverted list')
  assert.equal(selfChatState('direct:me', 'me', 'sent'), 'read')
  assert.equal(selfChatState('direct:me', 'me', 'delivered'), 'read')
  assert.equal(selfChatState('direct:me', 'me', 'sending'), 'sending')
  assert.equal(selfChatState('direct:me', 'me', 'failed'), 'failed')
  assert.equal(selfChatState('direct:other', 'me', 'sent'), 'sent', 'other chats unchanged')
  assert.equal(selfChatState('group:g', 'me', 'delivered'), 'delivered')
  assert.equal(selfChatState('direct:me', null, 'sent'), 'sent')
  const store = read('src/features/chat/messageStore.ts')
  assert.ok(store.includes("if (patch.state) patch = { ...patch, state: selfChatState(key,") && store.includes("fromMe ? selfChatState(key, myId, 'sent')"))
  assert.equal(read('src/app/chat/[id].tsx').split('<Ticks state={selfChatState(msg.conversationKey').length - 1, 3)
  assert.ok(home.includes('selfChatState(last.conversationKey, myId, tick0)'))
  ok('empty chat text the right way up; Message yourself shows blue ✓✓ in the chat and the chat list')

  const ci = read('src/app/contact/[id].tsx')
  assert.ok(ci.includes("{!isSelf && <Action icon=\"call\"") && ci.includes('FEATURES.videoCalls && !isSelf') && ci.includes('const unknown = !isSelf && isUnknownNumber(names)'))
  ok('your own contact info: no call, block, report, encryption or disappearing rows')

  // 3 Dec phone test: home search found only chat names; Starred said "ExiWave user" for Message yourself.
  const mk = (id: string, text: string, sentAt: string, extra: Record<string, unknown> = {}) => ({ id, fromMe: true, sentAt, body: { text, sentAt }, ...extra }) as never
  const byConv = {
    'direct:me': [mk('1', 'Test poll here', '2026-12-03T10:00:00Z'), mk('2', 'secret poll', '2026-12-03T10:05:00Z', { deleted: true })],
    'group:g': [mk('3', 'POLL results', '2026-12-03T11:00:00Z'), { id: '4', fromMe: false, sentAt: '2026-12-03T12:00:00Z', body: { sentAt: 'x', poll: { question: 'Lunch poll?' } } } as never],
    'direct:locked': [mk('5', 'poll in a locked chat', '2026-12-03T13:00:00Z')]
  }
  const hits = searchMessages(byConv, 'poll', ['direct:locked'])
  assert.deepEqual(hits.map((h) => h.msg.id), ['4', '3', '1'], 'newest first; poll questions; no deleted; no locked chats')
  assert.equal(searchMessages(byConv, 'p').length, 0, 'one letter is too short')
  assert.ok(selfSearchWords('You', 'Message yourself').includes('yourself'))
  const hs = read('src/app/(tabs)/index.tsx')
  assert.ok(hs.includes('searchMessages(byConversation, query, locked)') && hs.includes("params: { id: id!, kind: kind === 'group' ? 'group' : 'direct', msg: msg.id }"))
  assert.ok(read('src/app/starred.tsx').includes("if (isSelfChatKey(key, myId)) return tr('common.you')"))
  ok('home search lists matching messages (opens the chat at that message); "you" finds Message yourself; Starred says "You"')

  assert.ok(read('src/features/notifications/NotifParts.tsx').includes("accessibilityLabel={nu('nu.testA11y')}"))
  ok('notification sound row: the bell button is announced as "Send a test notification" (was "(test)")')

  assert.ok(read('src/app/(tabs)/index.tsx').includes("accessibilityLabel={tr('home.filter.unread')} />"), 'a marked-unread chat is announced as "Unread", not as the action')
  ok('chat marked unread: dot announced as "Unread"')

  const ss = read('src/features/settings/SettingsSections.tsx')
  assert.ok(!ss.includes("Linking.openURL('https://www.exiwave.org/") && ss.split("openInApp('https://www.exiwave.org/").length - 1 === 3 && ss.includes('WebBrowser.openBrowserAsync(url'))
  ok('Privacy, Terms and Contact open in an in-app browser tab (not the phone\u2019s browser app)')

  // Measured on the phone: Games tab 386 frames in ~6 s untouched (Chats: 1). The streak flame pulsed forever.
  const gu = read('src/features/games/ui.tsx')
  assert.ok(gu.includes('{ iterations: STREAK_PULSES }') && gu.includes('export const STREAK_PULSES = 3') && gu.includes('isReduceMotionEnabled'))
  ok('Games: the streak flame pulses 3 times then rests (no endless redraw; none with reduce-motion)')

  console.log(`phone-1202: ${n} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
