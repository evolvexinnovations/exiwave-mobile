import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { migratePrefs } from '../src/core/prefs/appPrefs'
import { scopeChoices, otherSees } from '../src/features/wallpaper/scopeChoices'
import { twoStepTitleKey, resendLeft } from '../src/features/security/twoStepScreens'
import { miniScreenTarget, runPipAction } from '../src/features/calls/pipControlsModel'
import { parseLinkMeta, absoluteImage, safeThumb, linkForSend, previewForSend, setLinkThumbMaker, fetchLinkPreview, MAX_THUMB_CHARS } from '../src/features/chat/linkPreview'
import { u1222Strings } from '../src/core/i18n/extra/ui1222'
import { tabMenuItems, tabMenuRoute } from '../src/features/home/homeMenuItems'
import { toggleId, visibleCircles } from '../src/features/communities/circleArchive'

// 22 Dec (owner): link previews, chat wallpaper, two-step turn-off, profile / settings / circles / calls.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

async function main() {
  // ---- greetings off by default
  assert.strictEqual(read('src/core/prefs/appPrefs.ts').includes('showHomeGreeting: false,'), true)
  assert.deepStrictEqual(migratePrefs({ showHomeGreeting: true, language: 'te' }, 0), { showHomeGreeting: false, language: 'te' })
  assert.deepStrictEqual(migratePrefs({ showHomeGreeting: true }, 1), { showHomeGreeting: true }, 'a choice made after the change stays')
  assert.deepStrictEqual(migratePrefs(null, 0), { showHomeGreeting: false })
  ok('greeting strip is off by default (new phones, and once for existing ones)')

  // ---- Set Chat Wallpaper
  assert.deepStrictEqual(scopeChoices({ share: true, othersWithOwn: 0 }), { choices: ['chat', 'both', 'all'], initial: 'both' })
  assert.deepStrictEqual(scopeChoices({ share: false, othersWithOwn: 2 }), { choices: ['chat', 'all', 'everywhere'], initial: 'chat' })
  assert.ok(otherSees('both') && !otherSees('chat') && !otherSees('all') && !otherSees('everywhere'))
  const ed = read('src/features/wallpaper/WallpaperEditor.tsx'), wp = read('src/app/wallpaper.tsx'), sc = read('src/features/wallpaper/SetChatWallpaper.tsx')
  assert.ok(ed.includes('<SetChatWallpaper') && wp.includes('<SetChatWallpaper'), 'both Apply paths use the new screen')
  assert.ok(sc.includes("accessibilityRole=\"radio\"") && sc.includes("u('u22.wp.set')") && sc.includes('<PhoneShot'), 'radio choices, Set Wallpaper, previews')
  ok('Set Chat Wallpaper: You / other-person previews, For me only · For this chat (Both) · For all chats')

  // ---- two-step turn-off flow
  assert.strictEqual(twoStepTitleKey('idle'), 'u22.2sv.title')
  assert.strictEqual(twoStepTitleKey('off'), 'u22.2sv.offTitle')
  assert.strictEqual(twoStepTitleKey('recover'), 'u22.2sv.verifyNumber')
  assert.strictEqual(twoStepTitleKey('otp'), 'u22.2sv.enterOtp')
  assert.strictEqual(resendLeft(null, 5000), 0)
  assert.strictEqual(resendLeft({ at: 1000, resendAfterSeconds: 30 }, 1000), 30)
  assert.strictEqual(resendLeft({ at: 1000, resendAfterSeconds: 30 }, 4500), 27)
  assert.strictEqual(resendLeft({ at: 1000, resendAfterSeconds: 30 }, 40_000), 0)
  assert.strictEqual(resendLeft({ at: 0 }, 29_500), 1, 'defaults to 30 s')
  const ts = read('src/app/settings/two-step.tsx')
  assert.ok(ts.includes('<TurnOffDialog') && ts.includes("u('u22.2sv.dataSafe')") && ts.includes("u('u22.2sv.forgotLine')"), 'Turn off? window')
  assert.ok(ts.includes('twoStepApi.disable(pin)') && ts.includes("setMode('done')"), 'PIN + Verify turns off, then success screen')
  assert.ok(ts.includes('twoStepApi.recoverRequest()') && ts.includes("setMode('otp')") && ts.includes('twoStepApi.recover(code.trim())'), 'Forgot PIN → OTP → off')
  assert.ok(ts.includes('<Switch value={on}') && ts.includes("u('u22.2sv.turnOffRow')"), 'switch + Turn off row')
  assert.ok(!ts.includes('Alert.alert('), 'no system alert any more')
  ok('two-step: switch, Turn off? window, PIN → Verify, Forgot PIN → number → OTP (resend timer) → turned off')

  // ---- mini screen
  assert.strictEqual(miniScreenTarget({ android: true, pipSupported: true, pipAllowed: true }), 'system')
  assert.strictEqual(miniScreenTarget({ android: true, pipSupported: true, pipAllowed: false }), 'inApp')
  assert.strictEqual(miniScreenTarget({ android: true, pipSupported: false, pipAllowed: true }), 'inApp')
  assert.strictEqual(miniScreenTarget({ android: false, pipSupported: true, pipAllowed: true }), 'inApp')
  const calls: string[] = []
  const ctl = { toggleMute: () => calls.push('mute'), toggleCamera: () => calls.push('cam'), hangUp: () => calls.push('end') }
  assert.strictEqual(runPipAction('mute', ctl), 'mute')
  assert.strictEqual(runPipAction('video', ctl), 'video')
  assert.strictEqual(runPipAction('end', ctl), 'end')
  assert.strictEqual(runPipAction('rm -rf', ctl), null)
  assert.strictEqual(runPipAction(null, ctl), null)
  assert.deepStrictEqual(calls, ['mute', 'cam', 'end'])
  const co = read('src/features/calls/CallOverlay.tsx')
  assert.ok(co.includes('onPress={() => openMiniScreen(setMinimized)}') && co.includes('ExiCalls.enterPip(9, 16)'), 'Mini Screen opens the floating window')
  assert.ok(co.includes('ExiCalls.setPipControls?.(pipMuted, pipCamOn)') && co.includes('ExiCalls.takePipAction'), 'window buttons follow / act on the call')
  ok('Mini Screen → floating window over other apps with Mute / Camera / End (in-app window as fallback)')

  // ---- call background
  // 30 Dec (owner): the 1:1 call screen now uses the approved theme look; the blurred photo stays on the incoming screens.
  assert.ok(co.includes('function CallBackdrop') && (co.match(/<CallBackdrop /g) ?? []).length >= 2, 'incoming voice and incoming video')
  assert.ok(co.includes('blurRadius={28}'))
  ok('call background: the other person’s photo, softly blurred')

  // ---- link previews
  const html = '<html><head><title>T</title><meta property="og:title" content="ExiWave &amp; you"><meta property="og:image" content="/img/card.png"><meta name="description" content="Desc"></head></html>'
  const meta = parseLinkMeta(html, 'https://www.exiwave.com/page')
  assert.deepStrictEqual(meta, { url: 'https://www.exiwave.com/page', title: 'ExiWave & you', description: 'Desc', site: 'exiwave.com', image: 'https://www.exiwave.com/img/card.png' })
  assert.strictEqual(absoluteImage('http://cdn.x.com/a.jpg', 'https://x.com'), 'https://cdn.x.com/a.jpg')
  assert.strictEqual(absoluteImage('javascript:alert(1)', 'https://x.com'), undefined)
  assert.strictEqual(absoluteImage(undefined, 'https://x.com'), undefined)
  assert.strictEqual(safeThumb('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), 'data:image/jpeg;base64,/9j/4AAQSkZJRg==')
  assert.strictEqual(safeThumb('https://tracker.example/pixel.png'), null, 'receivers never fetch a remote picture')
  assert.strictEqual(safeThumb('data:image/svg+xml;base64,PHN2Zz4='), null)
  assert.strictEqual(safeThumb('data:image/jpeg;base64,' + 'A'.repeat(MAX_THUMB_CHARS + 100)), null)
  assert.strictEqual(safeThumb(42), null)
  const withThumb = { url: 'https://x.com', title: 'x', thumb: 'data:image/jpeg;base64,AA==' }
  assert.deepStrictEqual(linkForSend(withThumb, 100), withThumb)
  assert.deepStrictEqual(linkForSend(withThumb, 40_000), { url: 'https://x.com', title: 'x' }, 'long text: send without the picture')
  assert.strictEqual(linkForSend(null, 10), undefined)
  // the sender makes the thumbnail once; Send waits for a preview that is still loading
  const realFetch = globalThis.fetch
  let made = 0
  setLinkThumbMaker(async () => { made++; return 'data:image/jpeg;base64,QUJD' })
  globalThis.fetch = (async () => ({ ok: true, headers: { get: () => 'text/html' }, text: async () => html })) as unknown as typeof fetch
  const sent = await previewForSend('https://www.exiwave.com/x', 2000)
  assert.strictEqual(sent?.thumb, 'data:image/jpeg;base64,QUJD')
  assert.strictEqual(made, 1)
  assert.strictEqual((await fetchLinkPreview('https://www.exiwave.com/x'))?.thumb, 'data:image/jpeg;base64,QUJD', 'cached')
  assert.strictEqual(made, 1)
  globalThis.fetch = (() => new Promise(() => {})) as unknown as typeof fetch
  const t0 = Date.now()
  assert.strictEqual(await previewForSend('https://slow.example/x', 150), null, 'a slow site does not hold the message')
  assert.ok(Date.now() - t0 < 1000)
  globalThis.fetch = realFetch
  setLinkThumbMaker(null)
  const chat = read('src/app/chat/[id].tsx'), card = read('src/features/chat/parityUi.tsx'), lp = read('src/app/privacy/link-previews.tsx')
  assert.ok(chat.includes('const link = await linkToSend(value)') && chat.includes("import '../../features/chat/linkThumb'"), 'send waits for the preview; thumbnails on')
  assert.ok(card.includes('const thumb = safeThumb(link.thumb)') && card.includes('aspectRatio: 1.91'), 'card with the picture on top')
  assert.ok(lp.includes("u('u22.lp.onHint')") && lp.includes("u('u22.lp.exTitle')") && lp.includes("r8('r8.lp.hint')"), 'settings: hint, example, info')
  ok('link previews: picture + title + description + site; Send waits for a loading preview; settings page per mockup')

  // ---- Settings header, Edit profile, New Circle, username search
  const si = read('src/app/settings/index.tsx')
  assert.ok(si.includes('me.data?.about?.trim() ?') && si.indexOf('<AppVersionCard />') < si.indexOf('SETTINGS_SECTIONS.map'), 'About under the name; version card under the header')
  const pr = read('src/app/settings/profile.tsx')
  assert.ok(pr.includes('@{me.data.username}') && pr.includes('<FieldRow icon="at"><UsernameField') && pr.includes('trash-outline'), 'name + @username under the photo, username field, Remove photo pill')
  const ue = read('src/features/profile/usernameEdit.tsx')
  assert.ok(ue.includes('checkmark-circle') && ue.includes('export function usernameOk'))
  const cu = read('src/features/communities/CommunityUi.tsx')
  assert.ok(cu.includes('CATEGORY_ICON[c]') && cu.includes('<WithIcon icon="link-outline"') && cu.includes("u22('u22.circle.photoSize')"), 'category icons, website with icon')
  ok('Settings shows About; Edit profile has @username (with tick); New Circle categories + website per mockup')

  // ---- Home ⋮ menu follows the tab (Status / Groups / Circle)
  assert.strictEqual(tabMenuItems('chats'), null, 'Chats keeps its own menu')
  assert.deepStrictEqual(tabMenuItems('status'), ['statusPrivacy', 'statusArchive', 'statusSettings'])
  // 23 Dec (owner's newer mockup): Create Group and Group Invites joined this menu (test/owner-1223-spaces.test.ts).
  assert.deepStrictEqual(tabMenuItems('groups'), ['createGroup', 'groupSettings', 'groupInvites', 'groupArchive'])
  // 23 Dec (tester rows 1–2): Create Circle and My Invitations joined this menu.
  assert.deepStrictEqual(tabMenuItems('communities'), ['myInvitations', 'circleSettings', 'circleArchive']) // 24 Dec: Create circle left the ⋮
  assert.strictEqual(tabMenuRoute('statusPrivacy'), '/status/privacy')
  assert.strictEqual(tabMenuRoute('statusArchive'), '/status/archive')
  assert.strictEqual(tabMenuRoute('statusSettings'), '/settings/status')
  assert.strictEqual(tabMenuRoute('groupSettings'), '/settings/groups')
  assert.strictEqual(tabMenuRoute('circleSettings'), '/settings/circles')
  assert.strictEqual(tabMenuRoute('groupArchive'), null)
  assert.strictEqual(tabMenuRoute('circleArchive'), null)
  for (const r of ['src/app/status/privacy.tsx', 'src/app/status/archive.tsx', 'src/app/settings/notification-category.tsx', 'src/app/settings/status.tsx', 'src/app/settings/groups.tsx', 'src/app/settings/circles.tsx']) assert.ok(fs.existsSync(path.join(__dirname, '..', r)), r)
  assert.deepStrictEqual(toggleId(['a'], 'b'), ['a', 'b'])
  assert.deepStrictEqual(toggleId(['a', 'b'], 'a'), ['b'])
  const cs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  assert.deepStrictEqual(visibleCircles(cs, ['b'], false), [{ id: 'a' }, { id: 'c' }])
  assert.deepStrictEqual(visibleCircles(cs, ['b'], true), [{ id: 'b' }])
  const home = read('src/app/(tabs)/index.tsx')
  assert.ok(home.includes("{segment === 'chats' && <GlassIconButton name=\"add\"") && home.includes('<HomeMenu visible={menuOpen} segment={segment}'), '+ on Chats only; menu gets the tab')
  assert.ok(home.includes("if (item === 'groupArchive') setShowArchived(true)") && home.includes("t7(archived ? 't7.sheet.unarchive' : 't7.sheet.archive')")) // 23 Dec (tester row 3): circle ⋮ is a sheet now
  ok('Home ⋮ menu per tab: Status (privacy / archived / settings), Groups (settings / archived), Circle (settings / archived)')

  // ---- strings: every key in all four languages
  for (const lang of ['te', 'ta', 'hi'] as const) assert.deepStrictEqual(Object.keys(u1222Strings[lang]).sort(), Object.keys(u1222Strings.en).sort(), lang)
  for (const [lang, table] of Object.entries(u1222Strings)) for (const [k, v] of Object.entries(table)) assert.ok(v.trim().length > 0, `${lang} ${k}`)
  ok(`${Object.keys(u1222Strings.en).length} new strings in en / te / ta / hi`)

  console.log(`owner-1222: ${n} checks passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
