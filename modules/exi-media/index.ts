import { Platform } from 'react-native'

/**
 * ExiWave's photo/video editor engine (Android; ./android). Every edit is described by one JSON string
 * (built in src/features/editor/editModel.ts). Older installed builds without this module, iOS and the
 * web get `available() === false` and the editor offers only what expo-image-manipulator can do.
 * The native module is looked up lazily (on first use), never while the app starts.
 */
export type RenderResult = { uri: string; width: number; height: number; size: number }
export type VideoResult = { uri: string; size: number; durationMs: number; width: number; height: number; musicDropped?: boolean }
export type VideoInfo = { durationMs: number; width: number; height: number; rotation: number; size: number; hasAudio: boolean }
export type ImageInfo = { width: number; height: number; size: number; mime: string }

type Native = {
  isAvailable(): boolean
  renderImage(spec: string): Promise<RenderResult>
  renderCollage(spec: string): Promise<RenderResult>
  probeImage(uri: string): Promise<ImageInfo>
  probeVideo(uri: string): Promise<VideoInfo>
  videoThumbnails(uri: string, count: number, height: number, fromMs: number, toMs: number): Promise<string[]>
  exportVideo(spec: string): Promise<VideoResult>
  exportAudio(spec: string): Promise<{ uri: string; size: number; durationMs: number }>
  exportStill?(spec: string): Promise<VideoResult>
  exportProgress(): number
  cancelExport(): boolean
}

let looked = false
let native: Native | null = null
function get(): Native | null {
  if (looked) return native
  looked = true
  if (Platform.OS !== 'android') return null
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    native = (require('expo-modules-core') as typeof import('expo-modules-core')).requireNativeModule<Native>('ExiMedia')
  } catch { native = null }
  return native
}

const missing = () => Promise.reject(new Error('editor engine unavailable'))

export const ExiMedia = {
  available(): boolean { try { return !!get()?.isAvailable() } catch { return false } },
  renderImage: (spec: object): Promise<RenderResult> => get()?.renderImage(JSON.stringify(spec)) ?? missing(),
  renderCollage: (spec: object): Promise<RenderResult> => get()?.renderCollage(JSON.stringify(spec)) ?? missing(),
  probeImage: (uri: string): Promise<ImageInfo> => get()?.probeImage(uri) ?? missing(),
  probeVideo: (uri: string): Promise<VideoInfo> => get()?.probeVideo(uri) ?? missing(),
  videoThumbnails: (uri: string, count: number, height: number, fromMs = 0, toMs = 0): Promise<string[]> => get()?.videoThumbnails(uri, count, height, fromMs, toMs) ?? missing(),
  exportVideo: (spec: object): Promise<VideoResult> => get()?.exportVideo(JSON.stringify(spec)) ?? missing(),
  exportAudio: (spec: object): Promise<{ uri: string; size: number; durationMs: number }> => get()?.exportAudio(JSON.stringify(spec)) ?? missing(),
  /** Photo + song → MP4. Builds before 3 Dec don't have it (`canExportStill()` false). */
  canExportStill(): boolean { try { return typeof get()?.exportStill === 'function' } catch { return false } },
  exportStill: (spec: object): Promise<VideoResult> => get()?.exportStill?.(JSON.stringify(spec)) ?? missing(),
  exportProgress(): number { try { return get()?.exportProgress() ?? -1 } catch { return -1 } },
  cancelExport(): void { try { get()?.cancelExport() } catch { /* nothing running */ } }
}
