import './setup'
import assert from 'node:assert'
import {
  EMPTY_EDIT, EMPTY_DOC, FULL_CROP, hasEdits, isFullCrop, colorMatrix20, applyMatrix20, contrastFactor, filterDef, FILTERS, saturationM3,
  rotatedSize, frameSize, nextRotation, rotateCropCW, rotateOverlaysCW, recropOverlays, rotateEdit, recropEdit, previewLayout,
  cropForAspect, presetAspect, dragCrop, MIN_CROP, addPoint, strokePath, moveOverlay, scaleOverlay, imageRenderSpec, videoExportSpec,
  defaultTrim, moveTrim, isTrimmed, chatVideoPlan, statusVideoPlan, estimateBytes, selectionBytes, formatBytes, formatMs, msAt,
  collageCells, collageSpec, musicClip, docEdited, effectiveTrim, photoOutput,
  type EditState, type Overlay, type CropRect
} from '../src/features/editor/editModel'
import { searchEmoji, pushRecentSticker, SHAPES } from '../src/features/editor/emojiSearch'
import { isStatusTransfer, galleryAccess, startLoad, finishLoad, withTimeout } from '../src/features/status/statusMediaRules'
import { caretScrollY, musicWave, endsWithNewMention, statusVideoNeedsExport } from '../src/features/status/statusComposeModel'
import { rEditorStrings } from '../src/core/i18n/extra/r1123Editor'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }
const near = (a: number, b: number, eps = 1e-3) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`)

async function main() {
  // ---- filters (rows 87, 95)
  assert.deepStrictEqual(colorMatrix20('original'), [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0].map((v) => v))
  const mono = colorMatrix20('mono')
  const [r, g, b] = applyMatrix20(mono, [1, 0, 0])
  near(r, g); near(g, b)
  ok('Original is the identity; Mono turns red into a grey')
  for (const f of FILTERS) {
    const m = colorMatrix20(f.id)
    assert.strictEqual(m.length, 20)
    assert.deepStrictEqual(m.slice(15), [0, 0, 0, 1, 0])
    const white = applyMatrix20(m, [1, 1, 1]); const black = applyMatrix20(m, [0, 0, 0])
    assert.ok(white.every((v) => v >= 0 && v <= 1) && black.every((v) => v >= 0 && v <= 1))
  }
  assert.ok(new Set(FILTERS.map((f) => JSON.stringify(colorMatrix20(f.id)))).size === FILTERS.length)
  ok(`all ${FILTERS.length} filters are distinct 4×5 matrices that keep alpha`)
  near(contrastFactor(0), 1, 1e-3)
  assert.ok(contrastFactor(0.25) > 1 && contrastFactor(-0.15) < 1)
  const sepia = filterDef('sepia')
  const out = applyMatrix20(colorMatrix20('sepia'), [0.5, 0.5, 0.5])
  near(out[0], Math.min(1, 0.5 * (sepia.m3[0] + sepia.m3[1] + sepia.m3[2])))
  // photo matrix = media3 RgbMatrix → Contrast → Brightness, same as the video path
  const drama = filterDef('drama'); const k = contrastFactor(drama.contrast)
  const px = 0.3
  const lin = (drama.m3[0] + drama.m3[1] + drama.m3[2]) * px
  near(applyMatrix20(colorMatrix20('drama'), [px, px, px])[0], k * (lin - 0.5) + 0.5 + drama.brightness)
  ok('photo filter = video filter (colour matrix, then Media3 contrast, then brightness)')
  const sat = saturationM3(1)
  assert.deepStrictEqual(sat.map((v) => Math.round(v * 1000) / 1000), [1, 0, 0, 0, 1, 0, 0, 0, 1])
  ok('saturation 1 is the identity')

  // ---- geometry: rotate, crop (rows 83, 86, 91, 94)
  assert.deepStrictEqual(rotatedSize(400, 300, 90), { w: 300, h: 400 })
  assert.strictEqual(nextRotation(270), 0)
  const c: CropRect = { x: 0, y: 0, w: 0.25, h: 0.5 }
  assert.deepStrictEqual(rotateCropCW(c), { x: 0.5, y: 0, w: 0.5, h: 0.25 })
  let back = c
  for (let i = 0; i < 4; i++) back = rotateCropCW(back)
  assert.deepStrictEqual(back, c)
  ok('turning the crop 4 × 90° gives the same crop; top-left goes to top-right')
  const ov: Overlay[] = [{ type: 'emoji', id: 'e', text: '😀', size: 0.1, x: 0.2, y: 0.3 }, { type: 'path', id: 'p', color: '#fff', width: 0.01, points: [0.1, 0.2, 0.3, 0.4] }]
  const rot = rotateOverlaysCW(ov, 400, 300)
  assert.deepStrictEqual({ x: (rot[0] as { x: number }).x, y: (rot[0] as { y: number }).y }, { x: 0.7, y: 0.2 })
  near((rot[0] as { size: number }).size, 0.1 * 400 / 300)
  assert.deepStrictEqual((rot[1] as { points: number[] }).points, [0.8, 0.1, 0.6, 0.3])
  ok('stickers and drawings turn with the picture and keep their size on screen')
  const re = recropOverlays(ov, FULL_CROP, { x: 0.1, y: 0.2, w: 0.5, h: 0.5 })
  near((re[0] as { x: number }).x, 0.2); near((re[0] as { y: number }).y, 0.2); near((re[0] as { size: number }).size, 0.2)
  ok('cropping keeps overlays on the same spot of the photo')
  const e1: EditState = { ...EMPTY_EDIT, overlays: ov }
  const e2 = rotateEdit(rotateEdit(rotateEdit(rotateEdit(e1, 400, 300), 400, 300), 400, 300), 400, 300)
  assert.strictEqual(e2.rotation, 0)
  near((e2.overlays[0] as { x: number }).x, 0.2); near((e2.overlays[0] as { size: number }).size, 0.1)
  const e3 = recropEdit(e1, { x: 0.25, y: 0.25, w: 0.5, h: 0.5 })
  assert.ok(hasEdits(e3) && !hasEdits(EMPTY_EDIT) && isFullCrop(FULL_CROP))
  assert.deepStrictEqual(frameSize(400, 300, { rotation: 90, crop: { x: 0, y: 0, w: 0.5, h: 0.5 } }), { w: 150, h: 200 })
  ok('rotate × 4 is a no-op; frame size follows rotation + crop')
  const L = previewLayout(400, 300, { rotation: 90, crop: FULL_CROP }, 300, 400)
  near(L.frameW, 300); near(L.frameH, 400); near(L.mediaW, 400); near(L.mediaH, 300); near(L.mediaLeft, -50); near(L.mediaTop, 50)
  const L2 = previewLayout(400, 300, { rotation: 0, crop: { x: 0.5, y: 0, w: 0.5, h: 1 } }, 200, 300)
  near(L2.frameW, 200); near(L2.turnedLeft, -200)
  ok('preview layout: the turned media is centred, the crop shifts it inside the frame')

  // crop presets + handles
  const sq = cropForAspect(1, 400, 300)
  near(sq.w * 400, sq.h * 300); near(sq.x, (1 - sq.w) / 2)
  assert.strictEqual(presetAspect('original'), null)
  const nine = cropForAspect(9 / 16, 1080, 1920)
  near(nine.w, 1); near(nine.h, 1)
  const moved = dragCrop({ x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, 'move', 0.9, -0.5, null, 400, 300)
  assert.deepStrictEqual(moved, { x: 0.5, y: 0, w: 0.5, h: 0.5 })
  const shrunk = dragCrop(FULL_CROP, 'tl', 2, 2, null, 400, 300)
  near(shrunk.w, MIN_CROP); near(shrunk.x + shrunk.w, 1)
  const kept = dragCrop(cropForAspect(1, 400, 300), 'br', -0.2, 0, 1, 400, 300)
  near(kept.w * 400, kept.h * 300, 0.5)
  assert.ok(kept.x + kept.w <= 1.0001 && kept.y + kept.h <= 1.0001)
  ok('crop: presets centre the largest box; corners keep the shape; the box never leaves the picture')

  // ---- drawing / text / stickers (rows 84, 85, 92, 93)
  let pts: number[] = []
  pts = addPoint(pts, 0.1, 0.1); pts = addPoint(pts, 0.1005, 0.1); pts = addPoint(pts, 0.2, 0.2); pts = addPoint(pts, 1.5, -1)
  assert.deepStrictEqual(pts, [0.1, 0.1, 0.2, 0.2, 1, 0])
  assert.ok(strokePath(pts, 100, 100).startsWith('M10.0 10.0') && strokePath([], 10, 10) === '')
  const mv = moveOverlay(ov[0], 2, 0) as { x: number }
  assert.strictEqual(mv.x, 1)
  const big = scaleOverlay(ov[0], 100) as { size: number }
  assert.strictEqual(big.size, 0.5)
  ok('strokes drop jitter and stay inside; stickers move and resize within limits')

  const spec = imageRenderSpec('file:///a.jpg', { ...e1, filter: 'warm', rotation: 90 }, 'hd')
  assert.strictEqual(spec.rotation, 90); assert.strictEqual(spec.maxSide, 4096); assert.strictEqual((spec.matrix ?? []).length, 20)
  assert.strictEqual(spec.overlays.length, 2)
  assert.strictEqual(imageRenderSpec('x', EMPTY_EDIT, 'standard').matrix, null)
  assert.deepStrictEqual(photoOutput('standard'), { maxSide: 1600, quality: 80 })
  ok('photo render spec carries rotation, crop, filter matrix, overlays and HD size')

  // ---- video: trim, plans, sizes (rows 7, 89, 96–100, 106–111)
  assert.deepStrictEqual(defaultTrim(95_000, 30_000), { startMs: 0, endMs: 30_000 })
  assert.deepStrictEqual(defaultTrim(12_000, 30_000), { startMs: 0, endMs: 12_000 })
  assert.deepStrictEqual(moveTrim({ startMs: 0, endMs: 30_000 }, 'end', 50_000, 95_000, 30_000), { startMs: 20_000, endMs: 50_000 })
  assert.deepStrictEqual(moveTrim({ startMs: 20_000, endMs: 50_000 }, 'start', 5_000, 95_000, 30_000), { startMs: 5_000, endMs: 35_000 })
  assert.deepStrictEqual(moveTrim({ startMs: 0, endMs: 10_000 }, 'start', 9_800, 20_000, null), { startMs: 9_000, endMs: 10_000 })
  assert.deepStrictEqual(moveTrim({ startMs: 10_000, endMs: 20_000 }, 'window', 15_000, 20_000, null), { startMs: 10_000, endMs: 20_000 })
  assert.ok(isTrimmed({ startMs: 0, endMs: 30_000 }, 95_000) && !isTrimmed({ startMs: 0, endMs: 12_000 }, 12_000))
  ok('status videos open with the first 30 s selected; handles never select more than 30 s or less than 1 s')
  assert.deepStrictEqual(effectiveTrim(EMPTY_DOC, 95_000, 30_000), { startMs: 0, endMs: 30_000 })
  assert.deepStrictEqual(effectiveTrim({ ...EMPTY_DOC, trim: { startMs: 0, endMs: 60_000 } }, 95_000, 30_000), { startMs: 0, endMs: 30_000 })
  assert.ok(docEdited({ ...EMPTY_DOC, trim: { startMs: 0, endMs: 30_000 } }, 95_000) && !docEdited(EMPTY_DOC, 95_000) && !docEdited(null))
  ok('edits are detected (trim, music, sound, overlays) and the sent part is never over the limit')

  const src = { width: 1920, height: 1080, durationMs: 20_000, size: 40 * 1024 * 1024 }
  assert.strictEqual(chatVideoPlan(src, false, true), null)
  assert.strictEqual(chatVideoPlan(src, true, true)?.maxShortSide, 1080)
  assert.strictEqual(chatVideoPlan(src, false, false)?.maxShortSide, 720)
  assert.strictEqual(chatVideoPlan({ width: 1280, height: 720, durationMs: 20_000, size: 4 * 1024 * 1024 }, false, false), null)
  ok('chat HD sends the original untouched; Standard shrinks big videos to 720p; small ones go as they are')
  const hdPlan = statusVideoPlan(true)
  assert.ok(estimateBytes(30_000, hdPlan.videoBitrate) < 25 * 1024 * 1024)
  assert.ok(estimateBytes(30_000, statusVideoPlan(false).videoBitrate) < estimateBytes(30_000, hdPlan.videoBitrate))
  assert.ok(statusVideoPlan(true, 1).videoBitrate < statusVideoPlan(false).videoBitrate)
  ok('a 30 s status in HD stays under the 25 MB relay limit; retries use less')
  assert.strictEqual(selectionBytes(src, { startMs: 0, endMs: 10_000 }), 20 * 1024 * 1024)
  assert.strictEqual(formatBytes(1536 * 1024), '1.5 MB'); assert.strictEqual(formatBytes(2048), '2 KB')
  assert.strictEqual(formatMs(65_000), '1:05'); assert.strictEqual(formatMs(3_723_000), '1:02:03')
  assert.strictEqual(msAt(50, 100, 20_000), 10_000); assert.strictEqual(msAt(500, 100, 20_000), 20_000)
  ok('length / size labels and timeline positions')
  const vs = videoExportSpec('content://v', { ...EMPTY_EDIT, filter: 'mono' }, { startMs: 1000.4, endMs: 31_000 }, hdPlan, { hd: true, music: { uri: 'file:///m.mp3', startMs: 5000 } })
  assert.strictEqual(vs.startMs, 1000); assert.strictEqual(vs.filter?.m3.length, 9); assert.strictEqual(vs.music?.startMs, 5000); assert.strictEqual(vs.videoBitrate, 5_000_000)
  ok('video export spec carries trim, filter, overlays, HD plan and music')

  // ---- status composer (rows 7, 34–36, 110)
  const base = { edited: false, durationMs: 20_000, size: 10e6, hd: true, width: 1080, height: 1920, maxMs: 30_000, maxBytes: 25 * 1024 * 1024 - 64 }
  assert.strictEqual(statusVideoNeedsExport(base), false)
  assert.strictEqual(statusVideoNeedsExport({ ...base, durationMs: 95_000 }), true)
  assert.strictEqual(statusVideoNeedsExport({ ...base, size: 80e6 }), true)
  assert.strictEqual(statusVideoNeedsExport({ ...base, hd: false }), true)
  assert.strictEqual(statusVideoNeedsExport({ ...base, edited: true }), true)
  ok('row 7: long or big videos are trimmed + compressed instead of rejected')
  assert.strictEqual(caretScrollY({ textLength: 10, caret: 10, contentHeight: 200, viewport: 300, lineHeight: 40 }), null)
  assert.strictEqual(caretScrollY({ textLength: 100, caret: 100, contentHeight: 900, viewport: 300, lineHeight: 40 }), 600)
  assert.strictEqual(caretScrollY({ textLength: 100, caret: 10, contentHeight: 900, viewport: 300, lineHeight: 40 }), 0)
  assert.strictEqual(caretScrollY({ textLength: 100, caret: 60, contentHeight: 900, viewport: 300, lineHeight: 40 }), 300)
  ok('rows 34–36: typing at the end keeps the last line above the keyboard; the caret line stays in view')
  assert.ok(endsWithNewMention('hi ', 'hi @') && endsWithNewMention('', '@') && !endsWithNewMention('mail', 'mail@') && !endsWithNewMention('a@', 'a@'))
  const wv = musicWave('Song'); assert.strictEqual(wv.length, 28); assert.ok(wv.every((x) => x >= 0 && x <= 31)); assert.deepStrictEqual(wv, musicWave('Song'))
  assert.deepStrictEqual(musicClip(200_000, 190_000), { startMs: 170_000, endMs: 200_000 })
  assert.deepStrictEqual(musicClip(12_000, 5_000), { startMs: 0, endMs: 12_000 })
  ok('"@" opens mentions; music statuses are a ≤ 30 s clip with a steady waveform')

  // ---- layout (row 18)
  for (const id of ['two-v', 'two-h', 'three', 'four'] as const) {
    const cells = collageCells(id, 0.01, 9 / 16)
    for (const cc of cells) assert.ok(cc.x >= 0 && cc.y >= 0 && cc.x + cc.w <= 1.0001 && cc.y + cc.h <= 1.0001)
  }
  assert.strictEqual(collageSpec('four', ['a', 'b']).cells.length, 2)
  ok('layout cells stay inside the canvas')

  // ---- stickers panel (rows 102–105)
  const all = ['😀', '😂', '❤️', '🐶']
  assert.ok(searchEmoji('lau', all).includes('😂'))
  assert.ok(searchEmoji('pyaar', all).includes('❤️'))
  assert.ok(searchEmoji('🐶', all).includes('🐶'))
  assert.deepStrictEqual(searchEmoji('  ', all), [])
  assert.ok(SHAPES.length >= 12)
  const rec = pushRecentSticker(pushRecentSticker([], { key: 'a', kind: 'emoji', text: '😀' }), { key: 'a', kind: 'emoji', text: '😀' })
  assert.strictEqual(rec.length, 1)
  ok('emoji search by keyword (English + Indian words) and by emoji; recents are unique')

  // ---- gallery (rows 70, 73–75)
  assert.ok(isStatusTransfer('status_abc') && !isStatusTransfer('6f1c-…'))
  ok('rows 73–75: status media is never filed into the phone gallery')
  assert.strictEqual(galleryAccess({ granted: false, canAskAgain: true, accessPrivileges: 'limited' }), 'limited')
  assert.strictEqual(galleryAccess({ granted: true, canAskAgain: true, accessPrivileges: 'all' }), 'all')
  assert.strictEqual(galleryAccess({ granted: false, canAskAgain: false }), 'blocked')
  assert.strictEqual(galleryAccess(null, true), 'error')
  let s = { token: 0, more: true, loading: false }
  const first = startLoad(s, true)!; s = first
  const second = startLoad(s, true)! // switched Photo → Video while the first load runs
  assert.strictEqual(finishLoad(second, first.token, { endCursor: 'x', hasNextPage: true }), null)
  assert.deepStrictEqual(finishLoad(second, second.token, { endCursor: 'y', hasNextPage: false }), { token: second.token, after: 'y', more: false, loading: false })
  assert.strictEqual(startLoad({ ...second, loading: true }, false), null)
  await assert.rejects(withTimeout(new Promise(() => {}), 20))
  assert.strictEqual(await withTimeout(Promise.resolve(3), 50), 3)
  ok('row 70: Android 14 limited access counts; switching Photo ↔ Video reloads; a stuck read times out')

  // ---- i18n
  const keys = Object.keys(rEditorStrings.en)
  for (const lang of ['te', 'ta', 'hi'] as const) {
    assert.deepStrictEqual(Object.keys(rEditorStrings[lang]).sort(), [...keys].sort())
    const same = keys.filter((k) => rEditorStrings[lang][k as keyof typeof rEditorStrings.en] === rEditorStrings.en[k as keyof typeof rEditorStrings.en] && !/^(red\.(hd|sd|v\.size))$/.test(k))
    assert.deepStrictEqual(same, [], `${lang} untranslated: ${same.join(', ')}`)
  }
  ok('te / ta / hi editor strings are complete and translated')

  console.log(`\nr1123-editor: ${n} checks passed`)
}

main().catch((e) => { console.error(e); process.exit(1) })
