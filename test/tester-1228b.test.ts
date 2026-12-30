// 28 Dec tester sheet (phone) rows 13–24.
import './setup'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { dragCrop, flipCropH, flipEdit, rotateEdit, presetAspect, CROP_PRESETS, imageRenderSpec, EMPTY_EDIT } from '../src/features/editor/editModel'
import { groupCircleMap } from '../src/features/communities/groupCircleMap'
import { parseDataUri } from '../src/features/channels/dataUri'
import { t28Strings } from '../src/core/i18n/extra/tester1228'
import { chatSections } from '../src/features/home/chatSections'

const read = (p: string) => readFileSync(p, 'utf8')

// Row 13: Clear chat = broom (both menus).
assert.ok(read('src/app/chat/[id].tsx').includes("{ icon: 'broom', label: tr('chat.menu.clear'), onPress: menuClear }"))
console.log('ok row 13 broom')

// Row 14: crop — side handles, free shape by default, flip (model, preview, both renderers), gestures kept.
{
  const c = { x: 0.2, y: 0.2, w: 0.5, h: 0.5 }
  assert.deepEqual(dragCrop(c, 'r', 0.1, 0, null, 1000, 1000), { x: 0.2, y: 0.2, w: 0.6, h: 0.5 }, 'right edge only')
  assert.deepEqual(dragCrop(c, 't', 0, -0.1, null, 1000, 1000), { x: 0.2, y: 0.1, w: 0.5, h: 0.6 }, 'top edge only')
  const sq = dragCrop(c, 'r', 0.1, 0, 1, 1000, 1000)
  assert.ok(Math.abs(sq.w - sq.h) < 0.001 && Math.abs(sq.y + sq.h / 2 - 0.45) < 0.001, 'fixed shape: other side follows, centred')
  assert.ok(dragCrop(c, 'r', 5, 0, null, 1000, 1000).w <= 1 - c.x + 1e-9, 'never leaves the picture')
  assert.equal(CROP_PRESETS[0], 'original', '17 Dec TC37: Original first, no Free'); assert.equal(presetAspect('original', 400, 300), 4 / 3)
  assert.deepEqual(flipCropH({ x: 0.1, y: 0, w: 0.3, h: 1 }), { x: 0.6, y: 0, w: 0.3, h: 1 })
  const f = flipEdit(EMPTY_EDIT)
  assert.equal(f.flipH, true)
  assert.equal(rotateEdit(f, 100, 100).rotation, 270, 'flipped: turning clockwise on screen = anticlockwise underneath')
  assert.equal(imageRenderSpec('file:///a.jpg', f, 'standard').flipH, true, 'native renderer gets flipH')
  const cv = read('src/features/editor/CropView.tsx')
  assert.ok(cv.includes('onPanResponderTerminationRequest: () => false') && cv.includes("onStartShouldSetPanResponderCapture: () => h !== 'move'"), 'the screen cannot take the drag')
  assert.ok(cv.includes("t: make('t'), b: make('b'), l: make('l'), r: make('r')"), 'side handles')
  assert.ok(cv.includes("useState<CropPreset>('original')") && cv.includes("t28('t28.crop.flip')") && cv.includes("t28('t28.crop.aspect')"), 'Original, Flip, Aspect ratio')
  assert.ok(read('modules/exi-media/android/src/main/java/com/evolvex/exiwave/media/ImageRenderer.kt').includes('if (flipH) postScale(-1f, 1f)'), 'native flip')
  assert.ok(read('src/features/editor/editorExport.ts').includes("if (doc.edit.flipH) ctx = ctx.flip('horizontal')"), 'fallback flip')
  assert.ok(read('src/features/editor/EditCanvas.tsx').includes("transform: [{ scaleX: edit.flipH ? -1 : 1 }]"), 'editor preview mirrors')
  assert.ok(read('src/features/editor/MediaEditor.tsx').includes('onFlip={isVideo ? undefined :'), 'photos only')
  console.log('ok row 14 crop')
}

// Row 15: reporting a group / a message never leaves the group; the picture's dialog.
{
  const rs = read('src/features/chat/ReportSheet.tsx')
  assert.ok(!rs.includes('groupsApi.leave('), 'no leave in the report flow')
  assert.ok(!rs.includes("par('par.alsoExit')"), 'no "also exit group" switch')
  assert.ok(rs.includes("reportsApi.report({ groupId: target.groupId, reportedUserId: target.senderId, category, note: `Reported message ${target.messageId}` })"), 'message report names sender + message')
  assert.ok(rs.includes("onDone?.({ blocked: false, exited: false })"), 'never exits')
  assert.ok(rs.includes("t28(isMsg ? 't28.rep.msg.title' : 't28.rep.group.title')") && rs.includes("'shield-outline'"), 'Report Group? / Report Message?')
  assert.ok(read('src/app/chat/[id].tsx').includes("if (isGroup && !item.fromMe && item.senderId) setReportMsg(item); else setReportOpen(true)"), 'message report from the bubble')
  assert.match(t28Strings.en['t28.rep.group.body'], /remain a member/)
  console.log('ok row 15 report keeps membership')
}

// Row 16: text pills grow with the font (minHeight, not height).
{
  const home = read('src/app/(tabs)/index.tsx')
  assert.ok(home.includes("{ flex: 1, minHeight: 36, borderRadius: 13, overflow: 'hidden' }"), 'segment tabs')
  assert.ok(home.includes("paddingHorizontal: 12, minHeight: 32, borderRadius: 16"), 'chips')
  assert.ok(read('src/ui/components.tsx').includes('minHeight: 34, borderRadius: t.radius.pill'), 'shared pill')
  console.log('ok row 16 large font')
}

// Row 17: layout preview from the photos, then render; no silent black picture; editor after the sheet closes.
{
  const se = read('src/features/status/StatusExtras.tsx')
  assert.ok(se.includes('setChosen({ id, uris: r.assets.slice(0, count).map((a) => a.uri) })') && se.includes('<Image key={i} source={{ uri: chosen.uris[i] }}'), 'preview with the photos')
  assert.ok(read('modules/exi-media/android/src/main/java/com/evolvex/exiwave/media/ImageRenderer.kt').includes('if (cells.length() > 0 && drawn == 0)'), 'fails out loud')
  assert.ok(read('src/features/status/ComposeStatus.tsx').includes("setTimeout(() => openEditor({ kind: 'image', uri: r.uri"), 'after the sheet')
  console.log('ok row 17 layout preview')
}

// Row 18: text status stays centred.
assert.ok(read('src/features/status/ComposeStatus.tsx').includes('textAlignVertical="center"') && !read('src/features/status/ComposeStatus.tsx').includes("textAlignVertical={text.length > 0 ? 'top' : 'center'}"))
console.log('ok row 18 centred')

// Row 19: My Status → list screen.
assert.ok(existsSync('src/app/status/mine.tsx'))
assert.ok(read('src/features/status/StatusList.tsx').includes("router.push('/status/mine' as never)"))
assert.ok(read('src/app/status/mine.tsx').includes("params: { author: 'me', statusId: item.id }"), 'tap opens that update')
console.log('ok row 19 my status list')

// Row 20: discovery only while Following is empty.
assert.ok(read('src/app/channels.tsx').includes("const footer = tab === 'following' && !mine.isLoading && (mine.data ?? []).length === 0 ?"))
console.log('ok row 20 channels')

// Rows 22–23: channel photo / cover full screen.
{
  assert.deepEqual(parseDataUri('data:image/png;base64,AAAA'), { mime: 'image/png', base64: 'AAAA' })
  assert.equal(parseDataUri('file:///x.jpg'), null)
  const ci = read('src/app/channel-info.tsx')
  assert.ok(ci.includes("openChannelImage(banner, t28('t28.ch.cover')") && ci.includes("openChannelImage(photo, t28('t28.ch.photo')"), 'both open')
  const vw = read('src/app/viewer.tsx')
  assert.ok(vw.includes("const plainPic = plain === '1'") && vw.includes('{plainPic && <Pressable onPress={() => { void share() }}'), 'download + share')
  console.log('ok rows 22-23 channel images')
}

// Row 24: Groups (N), circle name above grouped rows.
{
  const m = groupCircleMap([{ id: 'c1', name: 'Evolve X Innovations' }, { id: 'c2', name: 'Ops' }], [[{ groupId: 'G1' }], [{ groupId: 'g1' }, { groupId: 'g2' }]])
  assert.equal(m.get('g1')?.name, 'Evolve X Innovations', 'first circle wins')
  assert.equal(m.get('g2')?.name, 'Ops')
  const home = read('src/app/(tabs)/index.tsx')
  assert.ok(home.includes("it.key === 'h-groups-n' ? ` (${filtered.length})` : ''"), 'Groups (N)')
  assert.ok(home.includes("circle={segment === 'groups' && it.conv.kind === 'group' ? groupCircles.get(it.conv.peerId.toLowerCase()) : undefined}"), 'circle name')
  console.log('ok row 24 groups and circles')
}

for (const lang of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(t28Strings.en)) assert.ok(t28Strings[lang][k as keyof typeof t28Strings.en], `${lang} ${k}`)
console.log('ok translations')

// 28 Dec (owner): no "Recent Chats" heading in Chats.
{
  const items = chatSections([{ key: 'direct:a', kind: 'direct' }, { key: 'direct:b', kind: 'direct' }], [])
  assert.ok(items.every((i) => i.kind === 'chat'), 'no heading over the chats')
  console.log('ok no Recent Chats heading')
}

// 28 Dec evening rows 26–28.
{
  assert.ok(read('src/app/(tabs)/index.tsx').includes('<StatusList header={renderHeader()} menu="none"'), 'row 26: no Status heading / ⋮ on Home')
  // 30 Dec (owner mockup): New call from Calls is its own screen now (no business option there either).
  assert.ok(read('src/app/(tabs)/calls.tsx').includes("router.push('/new-call' as never)") && !read('src/app/new-call.tsx').includes('business'), 'row 27: New call has no business option')
  assert.ok(read('src/app/new-chat.tsx').includes("const bizOn = useBusinessesOn() && from !== 'calls'"), 'row 27: no business option in New call')
  const pf = read('src/app/settings/profile.tsx')
  assert.ok(!pf.includes("pf('pf15.viewProfile')") && !pf.includes("{tr('common.removePhoto')}</Txt>"), 'row 28: the two buttons are gone')
  assert.ok(pf.includes("onPress={() => (hasPhoto ? setPhotoSheet(true) : void changePhoto())}"), 'row 28: tap opens the sheet')
  assert.ok(pf.includes("t28('t28.pf.view')") && pf.includes("t28('t28.pf.change')") && pf.includes("t28('t28.pf.remove')"), 'row 28: three options')
  console.log('ok rows 26-28')
}

// 28 Dec (owner): tapping a ringing call opened ExiWave and the ringtone stopped. Ringer.stop() cleared the whole
// main-thread queue, which also dropped the start() queued right after it (call-action / ringIncoming do stop → start).
{
  const ringer = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/Ringer.kt')
  assert.ok(!ringer.includes('removeCallbacksAndMessages(null)'), 'a stop must not drop a queued start')
  assert.ok(ringer.includes('main.removeCallbacks(autoStop)') && ringer.includes('keeper?.let { main.removeCallbacks(it) }'), 'stop removes only its own timers')
  assert.ok(ringer.includes('keeper = keepRinging(ctx).also { main.postDelayed(it, 1500) }'), 'the keep-ringing timer is remembered')
  console.log('ok ringtone survives tapping the call')
}
