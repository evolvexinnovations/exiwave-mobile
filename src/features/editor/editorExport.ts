import { useEffect, useState } from 'react'
import { Image } from 'react-native'
import { File } from 'expo-file-system'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { ExiMedia, type VideoResult } from '../../../modules/exi-media'
import {
  hasEdits, imageRenderSpec, photoOutput, rotatedSize, videoExportSpec, isFullCrop, effectiveTrim,
  type EditorDoc, type PhotoQualityKind, type VideoPlan
} from './editModel'
import type { EditorMedia } from './EditCanvas'

/** Is the full editor engine (filters, text, drawing, stickers, video) in this build? Older builds: crop + rotate for photos only. */
export function editorEngine(): boolean {
  return ExiMedia.available()
}

function fileSize(uri: string): number {
  try { return new File(uri).size ?? 0 } catch { return 0 }
}

/**
 * The real facts of a picked item: shown size (EXIF / rotation applied), length and bytes. Pickers sometimes
 * report the stored size of a rotated photo/video, which would put crop boxes and text in the wrong place.
 */
export function useMediaInfo(media: EditorMedia | null): EditorMedia | null {
  const [info, setInfo] = useState<{ key: string; m: EditorMedia } | null>(null)
  const key = media ? `${media.kind}:${media.uri}` : ''
  useEffect(() => {
    if (!media) return
    let alive = true
    const done = (m: EditorMedia) => { if (alive) setInfo({ key, m }) }
    const base: EditorMedia = { ...media, size: media.size || fileSize(media.uri) }
    if (media.kind === 'video') {
      if (editorEngine()) {
        ExiMedia.probeVideo(media.uri)
          .then((v) => done({ ...base, width: v.width || base.width, height: v.height || base.height, durationMs: v.durationMs || base.durationMs, size: v.size > 0 ? v.size : base.size }))
          .catch(() => done(base))
      } else done(base)
    } else if (editorEngine()) {
      ExiMedia.probeImage(media.uri)
        .then((p) => done({ ...base, width: p.width || base.width, height: p.height || base.height, size: p.size > 0 ? p.size : base.size }))
        .catch(() => done(base))
    } else {
      Image.getSize(media.uri, (w, h) => done({ ...base, width: w || base.width, height: h || base.height }), () => done(base))
    }
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  if (!media) return null
  if (info && info.key === key) return info.m
  // Until probed: the picker's numbers (never 0 — layouts divide by them).
  return media.width > 0 && media.height > 0 ? media : null
}

export type PhotoOut = { uri: string; width: number; height: number; mime: string; size: number }

/** The edited photo as a JPEG (null = nothing changed: send the original). */
export async function renderPhoto(media: EditorMedia, doc: EditorDoc, q: PhotoQualityKind): Promise<PhotoOut | null> {
  if (!hasEdits(doc.edit)) return null
  if (editorEngine()) {
    // 17 Dec (tester TC40): if HD can't be made on this phone, the same edits at standard quality.
    let r
    try { r = await ExiMedia.renderImage(imageRenderSpec(media.uri, doc.edit, q)) }
    catch (e) {
      if (q !== 'hd') throw e
      r = await ExiMedia.renderImage(imageRenderSpec(media.uri, doc.edit, 'standard'))
    }
    return { uri: r.uri, width: r.width, height: r.height, mime: 'image/jpeg', size: r.size }
  }
  // Older build: rotation + crop with expo-image-manipulator (filters / overlays are hidden in this case).
  const turned = rotatedSize(media.width, media.height, doc.edit.rotation)
  let ctx = ImageManipulator.manipulate(media.uri)
  if (doc.edit.rotation) ctx = ctx.rotate(doc.edit.rotation)
  if (doc.edit.flipH) ctx = ctx.flip('horizontal') // 28 Dec (tester row 14): after rotating, as the native renderer
  const c = doc.edit.crop
  if (!isFullCrop(c)) {
    ctx = ctx.crop({ originX: Math.round(c.x * turned.w), originY: Math.round(c.y * turned.h), width: Math.max(1, Math.round(c.w * turned.w)), height: Math.max(1, Math.round(c.h * turned.h)) })
  }
  const out = photoOutput(q)
  const longest = Math.max(c.w * turned.w, c.h * turned.h)
  if (longest > out.maxSide) ctx = c.w * turned.w >= c.h * turned.h ? ctx.resize({ width: out.maxSide }) : ctx.resize({ height: out.maxSide })
  const img = await ctx.renderAsync()
  const saved = await img.saveAsync({ compress: out.quality / 100, format: SaveFormat.JPEG })
  return { uri: saved.uri, width: saved.width, height: saved.height, mime: 'image/jpeg', size: fileSize(saved.uri) }
}

/** Exports the edited / trimmed / re-sized video, reporting 0..100 progress. */
export async function renderVideo(media: EditorMedia, doc: EditorDoc, plan: VideoPlan, opts: { hd: boolean; maxMs: number | null; onProgress?: (p: number) => void }): Promise<VideoResult> {
  const trim = effectiveTrim(doc, media.durationMs ?? 0, opts.maxMs)
  const spec = videoExportSpec(media.uri, doc.edit, trim, plan, { hd: opts.hd, removeAudio: doc.removeAudio, music: doc.music })
  const timer = opts.onProgress ? setInterval(() => { const p = ExiMedia.exportProgress(); if (p >= 0) opts.onProgress?.(p) }, 300) : null
  try {
    return await ExiMedia.exportVideo(spec)
  } finally {
    if (timer) clearInterval(timer)
  }
}

/** A single frame (for the crop box and the exact filter preview of a paused video). */
export async function videoFrame(uri: string, atMs: number, height = 720): Promise<string | null> {
  if (!editorEngine()) return null
  try {
    const t = Math.max(0, Math.round(atMs))
    const r = await ExiMedia.videoThumbnails(uri, 1, height, t, t + 2)
    return r[0] ?? null
  } catch { return null }
}
