import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { lkStrings } from '../src/core/i18n/extra/look1221'
import { wallpaperWrite } from '../src/features/wallpaper/wallpaperFrame'
import { sharedWallpaperFrom } from '../src/features/chat/wallpaperShared'

// 21 Dec 2026 tester round, rows 18-29. Source / logic checks only; the phone test is separate.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

{
  // Row 18: "For this chat (both of you)" — same local write as "this chat", then sent to the other phone.
  assert.deepEqual(wallpaperWrite({ kind: 'color', color: '#112233' }, 'both', 'direct:u2'), { setChat: { key: 'direct:u2', wallpaper: { kind: 'color', color: '#112233' } } })
  // received data is checked: unknown kinds / bad colours / unknown ids are dropped, numbers are bounded
  assert.equal(sharedWallpaperFrom({ kind: 'color', color: 'red;}' }), null)
  assert.equal(sharedWallpaperFrom({ kind: 'gradient', id: 'nope' }), null)
  assert.equal(sharedWallpaperFrom({ kind: 'evil' }), null)
  assert.deepEqual(sharedWallpaperFrom({ kind: 'gradient', id: 'ocean' }), { kind: 'gradient', id: 'ocean' })
  const ph = sharedWallpaperFrom({ kind: 'photo', dim: 5, zoom: 99, cx: -1, cy: 0.3, uri: 'file:///etc/passwd' })
  assert.deepEqual(ph, { kind: 'photo', uri: '', dim: 0.7, iw: undefined, ih: undefined, zoom: 4, cx: 0, cy: 0.3 }, 'sender uri never used')
  const wp = read('src/app/wallpaper.tsx')
  assert.ok(wp.includes("convKey.startsWith('direct:') && convKey !== `direct:${myId}`") && wp.includes('shareWallpaper(convKey, w)'))
  const ms = read('src/features/chat/messageStore.ts')
  assert.ok(ms.includes("sendControl(key, 'wallpaper'") && ms.includes('sealMediaAsync(bytes)') && ms.includes("env.contentType === 'wallpaper'") && ms.includes('applySharedWallpaper(key, body.wallpaper)'))
  assert.ok(read('src/features/wallpaper/ApplyScopeSheet.tsx').includes("share && option('both'"))
  ok('row 18: wallpaper for both — option in one-to-one chats, photo sent encrypted, received wallpaper checked and applied')
}
{
  const rows = read('src/features/privacy/privacyRows.tsx')
  const chats = rows.slice(rows.indexOf('  const chats: PrivacyRow[] = ['), rows.indexOf('  const chatsMore'))
  assert.ok(!chats.includes("route: '/privacy/call'") && chats.includes("route: '/privacy/calls'"))
  assert.ok(read('src/app/privacy/calls.tsx').includes("router.push('/privacy/call'"), 'still reachable inside Calls')
  ok('row 19: "Who can call me?" only inside Calls')
}
{
  const q = read('src/app/privacy/quiet-hours.tsx')
  assert.ok(!q.includes("display: quiet") && !q.includes("'none' }") && q.includes("opacity: quiet ? 1 : 0.4"))
  ok('row 20: Quiet hours switch no longer shows/hides views')
}
{
  const ts = read('src/app/settings/two-step.tsx')
  assert.ok(ts.includes("setMode('off')") && /await twoStepApi\.disable\((v|pin)\)/.test(ts), 'off asks for the PIN')
  assert.ok(!/twoStepApi\.disable\(\)/.test(ts))
  // 22 Dec: the pop-up is now ExiWave's own dialog (owner mockup) with the same three choices.
  assert.ok(ts.includes('<TurnOffDialog visible={askOff} onCancel={() => setAskOff(false)} onTurnOff={confirmOff} onForgot={startRecover} />'), 'consequences + Cancel / Turn off / Forgot PIN?')
  assert.ok(ts.includes('twoStepApi.recoverRequest()') && ts.includes('twoStepApi.recover(code.trim())') && ts.includes('twoStepApi.recover(recoveryCode, r.save)'))
  const api = read('src/modules/parity.ts')
  assert.ok(api.includes("apiPost<void>('/auth/two-step/off', { pin })") && !api.includes("apiDelete<void>('/auth/two-step')"))
  ok('rows 21-23: PIN to turn off; pop-up explains it with Cancel / Forgot PIN? / Turn off; Forgot PIN by SMS code → new PIN or off')
}
{
  const home = read('src/app/(tabs)/index.tsx')
  // 29 Dec (row 38 + owner mockup): the code shows a search RESULT, which asks for the lock before opening the folder.
  const sec = home.slice(home.indexOf('function onSearchText'), home.indexOf('const par = useParT()', home.indexOf('function onSearchText')))
  assert.ok(sec.includes('if (ok) setSecretMatch(true)') && !sec.includes('showEntry()'), 'code shows a search result only')
  assert.ok(sec.includes('async function unlockFromSearch() {\n    if (!(await authenticateForChat('), 'the result asks for the lock')
  assert.ok(home.includes('!hasSecret && lockedCount > 0'))
  assert.ok(home.includes('async function openLockedFolder() {\n    if (!(await authenticateForChat('), 'entry still asks for the lock')
  ok('row 24: secret code only shows the Locked chats entry')
}
{
  const ch = read('src/app/chat/[id].tsx')
  assert.ok(ch.includes('{previewsOn && (() => { const yt = youtubeCardOf') && ch.includes('{previewsOn && !!msg.body.link'))
  ok('row 25: Link previews OFF → no cards in the chat')
}
{
  const cam = read('src/features/camera/InAppCamera.tsx')
  assert.ok(cam.includes('{switching ? <View') && cam.includes('key={`${kind}-${gen}`}') && cam.includes("st === 'active' && !recording"))
  ok('row 26: camera gap between modes + fresh start on return / not ready')
}
{
  for (const f of ['src/app/new-chat.tsx', 'src/app/new-group.tsx', 'src/app/find-contacts.tsx', 'src/app/privacy/blocked.tsx']) assert.ok(!/<Avatar name=/.test(read(f)) && read(f).includes('<PeerAvatar'), f)
  ok('row 27: contact photos on New chat (and the other people lists)')
}
{
  const ui = read('src/features/communities/CommunityUi.tsx')
  const cover = ui.slice(ui.indexOf("imageOptions('cover')} accessibilityRole"), ui.indexOf("imageOptions('avatar')"))
  assert.ok(cover.includes('{coverUri ? (') && cover.includes('name="camera"') && cover.includes("right: 10, bottom: 10"))
  assert.ok(!cover.includes("cm('cm.changeCover')}</Txt>"), 'no Change cover text over the picture')
  ok('rows 28-29: small camera button bottom-right of the cover, separate from the photo\'s pencil')
}
{
  for (const l of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(lkStrings.en).filter((k) => k.startsWith('lk.2sv.') || k.startsWith('lk.wp.'))) assert.ok((lkStrings[l] as Record<string, string>)[k], l + k)
  ok('new texts in en/te/ta/hi')
}
console.log(`tester-1221d (rows 18-29): ${n} ok`)
{
  // the id lists in wallpaperShared.ts match wallpaper.ts
  const w = read('src/features/chat/wallpaper.ts')
  for (const id of ['dawn', 'ocean', 'aurora', 'sunset', 'lavender', 'deepsea', 'ember', 'moss']) assert.ok(w.includes(`{ id: '${id}', colors:`), id)
  assert.ok(w.includes("export const PATTERN_IDS: PatternId[] = ['dots', 'lines', 'chevrons', 'circles', 'grid', 'waves']"))
}
{
  // Row 5 (owner agreed): no Create call link card on Calls.
  const calls = read('src/app/(tabs)/calls.tsx')
  assert.ok(!calls.includes("par('par.cl.create')") && !calls.includes("router.push('/call-links'"))
  assert.ok(read('src/app/(tabs)/index.tsx').includes("label: par('par.cl.create'), onPress: () => go('/call-links'"), 'still in the Home menu')
  console.log('  ✓ row 5: Create call link removed from Calls')
}
{
  // Row 3 (file/PDF crash = out of memory): large files sealed + uploaded from disk, downloaded + opened to disk.
  const ms = read('src/features/chat/messageStore.ts')
  assert.ok(ms.includes('export const LARGE_FILE_BYTES = 2 * 1024 * 1024') && ms.includes('await sealFileAsync(src.uri, sealedFile.uri)') && ms.includes('await transfersApi.uploadFile(created.id, sealedFile)'))
  assert.ok(ms.includes('const big = (f.size ?? 0) >= LARGE_FILE_BYTES'), 'retry re-sends from disk')
  const tr = read('src/modules/transfers.ts')
  assert.ok(tr.includes("file.upload(url, { httpMethod: 'PUT', uploadType: UploadType.BINARY_CONTENT"))
  const at = read('src/features/chat/attachments.ts')
  assert.ok(at.includes('await transfersApi.downloadToFile(transferId, cipher)') && at.includes('await openFileAsync(cipher.uri, plain.uri'))
  assert.ok(read('src/features/chat/localMedia.ts').includes('await src.copy(f, { overwrite: true })'), 'copy finished before the temp file is removed')
  const ch = read('src/app/chat/[id].tsx')
  assert.ok(ch.includes('const src = readForSend(a.uri, a.size)') && ch.includes('const src = readForSend(a.uri, a.fileSize)'))
  const kt = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/NaclSecretbox.kt')
  assert.ok(kt.includes('fun sealFile(') && kt.includes('fun openFile(') && kt.includes('The tag is checked over the whole file BEFORE anything is written'))
  console.log('  ✓ row 3: large files never held in memory whole (send, retry, receive)')
}
