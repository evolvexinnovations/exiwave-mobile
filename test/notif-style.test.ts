import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { DEFAULT_NOTIF_STYLE, styleSuffix, styledChannel, isStyledVariant, channelSettingsFor, foregroundBehaviour, badgeCount, NOTIF_CATEGORIES, isNotifCategory, STYLED_BASES } from '../src/features/notifications/notifStyle'
import { notifUiStrings } from '../src/core/i18n/extra/notifUi'

let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

// Default = the original channels, exactly what the server names (nothing changes for existing users).
{
  assert.equal(styleSuffix(DEFAULT_NOTIF_STYLE), '')
  for (const b of STYLED_BASES) assert.equal(styledChannel(b, DEFAULT_NOTIF_STYLE), b)
  ok('all on (default): original channels used')
}

// Each choice gets its own channel copy; calls/alarms/custom-tone channels never change.
{
  const noVib = { ...DEFAULT_NOTIF_STYLE, vibrate: false }
  assert.equal(styledChannel('messages-v2', noVib), 'messages-v2-s0111')
  assert.equal(styledChannel('groups-v2', { vibrate: true, popup: false, lockScreen: false, badge: true }), 'groups-v2-s1001')
  for (const c of ['calls-v3', 'calls-v2', 'alarms-v1', 'ctone-abc']) assert.equal(styledChannel(c, noVib), c)
  assert.ok(isStyledVariant('messages-v2-s0111') && isStyledVariant('default-s1110'))
  assert.ok(!isStyledVariant('messages-v2') && !isStyledVariant('calls-v3') && !isStyledVariant('messages-v2-sX'))
  ok('non-default choices use styled copies; calls and alarms untouched; stale copies recognisable')
}

// What each switch does to the channel and to the app-open behaviour.
{
  assert.deepEqual(channelSettingsFor({ vibrate: false, popup: true, lockScreen: true, badge: true }, 'HIGH'), { enableVibrate: false, importance: 'HIGH', lockscreen: 'PUBLIC', showBadge: true })
  assert.equal(channelSettingsFor({ ...DEFAULT_NOTIF_STYLE, popup: false }, 'HIGH').importance, 'DEFAULT', 'no pop-up: shade only, still with sound')
  assert.equal(channelSettingsFor({ ...DEFAULT_NOTIF_STYLE, lockScreen: false }, 'HIGH').lockscreen, 'SECRET', 'hidden on the lock screen')
  assert.equal(channelSettingsFor({ ...DEFAULT_NOTIF_STYLE, badge: false }, 'HIGH').showBadge, false)
  assert.deepEqual(foregroundBehaviour({ ...DEFAULT_NOTIF_STYLE, popup: false, badge: false }), { shouldShowBanner: false, shouldSetBadge: false })
  assert.equal(badgeCount(7, DEFAULT_NOTIF_STYLE), 7); assert.equal(badgeCount(7, { ...DEFAULT_NOTIF_STYLE, badge: false }), 0); assert.equal(badgeCount(-2, DEFAULT_NOTIF_STYLE), 0)
  ok('vibration / pop-up / lock screen / badge map to real channel settings and app-open behaviour')
}

// Wiring: channels created and old copies removed; the closed-app push handler moves pushes to the copy.
{
  const push = read('src/core/push/push.ts')
  assert.ok(push.includes('export async function applyNotifStyle') && push.includes('isStyledVariant(ch.id) && !keep.has(ch.id)') && push.includes('ExiCalls.setNotifStyle(suffix)'))
  assert.ok(push.includes('await applyNotifStyle(useAppPrefs.getState().notifStyle)'), 'applied whenever channels are (re)created')
  const kt = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/MessagePush.kt')
  assert.ok(kt.includes('fun restyle(') && kt.includes('nm.getNotificationChannel(target) == null) return'), 'only to a copy that exists')
  assert.ok(read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/CallPush.kt').includes('MessagePush.restyle(applicationContext, remoteMessage.data)'))
  const notifier = read('src/features/chat/notifier.ts')
  assert.ok(notifier.includes('styledChannel(kind === \'group\' ? CHANNELS.group : CHANNELS.personal') && notifier.includes('badgeCount(count, useAppPrefs.getState().notifStyle)'))
  assert.ok(read('src/core/prefs/appPrefs.ts').includes('notifStyle: s.notifStyle'), 'choice is remembered')
  ok('applied to channels, local notifications, badge and closed-app pushes; remembered across restarts')
}

// Screen matches the requested layout.
{
  const scr = read('src/app/settings/notifications.tsx')
  const order = ["nu('nu.prefs')", "nu('nu.tone')", "nu('nu.vibration')", "nu('nu.popup')", "nu('nu.lock')", "nu('nu.badge')", "nu('nu.cats')", 'NOTIF_CATEGORIES.map']
  let at = -1
  for (const k of order) { const i = scr.indexOf(k); assert.ok(i > at, 'order: ' + k); at = i }
  assert.deepEqual([...NOTIF_CATEGORIES], ['messages', 'groups', 'calls', 'status', 'circles', 'reminders', 'security'])
  assert.ok(isNotifCategory('status') && !isNotifCategory('x'))
  assert.equal(notifUiStrings.en['nu.toneDefault'], 'Default (ExiWave Tone)')
  assert.equal(notifUiStrings.en['nu.cat.security.sub'], 'Login, account and important alerts')
  for (const lang of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(notifUiStrings.en)) assert.ok((notifUiStrings[lang] as Record<string, string>)[k], lang + ' ' + k)
  const cat = read('src/app/settings/notification-category.tsx')
  assert.ok(cat.includes("catch { setErr(nu('nu.saveFailed')) }"), 'server save failure is shown and the switch goes back')
  ok('Preferences (tone, vibration, pop-up, lock screen, badge) then Categories; each category opens its page; 4 languages')
}

console.log(`notif-style: ${n} groups passed`)
