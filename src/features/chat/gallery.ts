// SDK 57: the album/asset helpers live in the legacy entry (the main one throws at runtime).
import { effectiveMediaVisible, mediaVisibilityOf } from './mediaVisibility'
import { conversationOfTransfer } from './privacyGate'
import * as MediaLibrary from 'expo-media-library/legacy'
import { Platform, ToastAndroid, Alert } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { transferIsPrivate } from './privacyGate'
import { namedCopy } from '../files/namedCopy'
// Status media is never filed into the gallery (rows 73–75).
import { isStatusTransfer } from '../status/statusMediaRules'
import { useMessageStore } from './messageStore'

/**
 * Media visibility (WhatsApp-style): photos, videos and audio you send or receive are ALSO filed
 * into the phone's gallery under neat ExiWave albums, so they show up in Photos/Files like any
 * other media and survive uninstalling the app:
 *   ExiWave Images · ExiWave Video · ExiWave Audio · ExiWave Voice Notes
 * Documents stay in ExiWave's private store (open/share from the chat). Off-switch: Settings →
 * Storage → "Save to gallery". Each transfer is filed at most once (ids remembered on device).
 */
const DONE_KEY = 'exiwave.gallery.done'
// Saving is silent by design (it runs on every received photo/video), but a permission
// denial means NOTHING will ever be saved and the person has no other way to find out -
// tell them once per app session rather than failing forever with no signal.
let warnedNoPermission = false
let done: Set<string> | null = null
async function loadDone(): Promise<Set<string>> {
  if (done) return done
  try { done = new Set(JSON.parse((await AsyncStorage.getItem(DONE_KEY)) ?? '[]') as string[]) } catch { done = new Set() }
  return done
}
async function markDone(id: string) {
  const d = await loadDone(); d.add(id)
  const arr = [...d]; if (arr.length > 5000) arr.splice(0, arr.length - 5000)
  await AsyncStorage.setItem(DONE_KEY, JSON.stringify(arr)).catch(() => {})
}

export function albumFor(fileName: string | undefined, mime: string | undefined): string | null {
  const ext = (fileName ?? '').toLowerCase().split('.').pop() ?? ''
  const m = (mime ?? '').toLowerCase()
  if (m.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic'].includes(ext)) return 'ExiWave Images'
  if (m.startsWith('video/') || ['mp4', '3gp', 'mov', 'mkv', 'webm'].includes(ext)) return 'ExiWave Video'
  if ((fileName ?? '').startsWith('voice_')) return 'ExiWave Voice Notes'
  if (m.startsWith('audio/') || ['m4a', 'mp3', 'aac', 'ogg', 'wav', 'opus'].includes(ext)) return 'ExiWave Audio'
  return null
}

/**
 * 15 Dec (owner): stickers aren't photos - they stay in the chat (and Favourites), never in the gallery.
 * This phone names every sticker it sends "sticker_…"; stickers from ExiWave Web are recognised by their message.
 */
export function isStickerFile(fileName: string | undefined): boolean {
  return (fileName ?? '').toLowerCase().startsWith('sticker_')
}
function isStickerTransfer(transferId: string, fileName?: string): boolean {
  if (isStickerFile(fileName)) return true
  try {
    for (const msgs of Object.values(useMessageStore.getState().byConversation)) {
      for (const m of msgs) if (m.body.transferId === transferId) return !!m.body.sticker
    }
  } catch { /* store not ready: not a known sticker */ }
  return false
}

/** Best effort, never throws: file a stored attachment into its ExiWave album. */
export async function maybeSaveToGallery(transferId: string, localUri: string, fileName?: string, mime?: string): Promise<void> {
  try {
    if (Platform.OS === 'web') return
    if (isStatusTransfer(transferId)) return
    if (isStickerTransfer(transferId, fileName)) return
    // Per-chat "Media visibility" (Contact info) overrides the global "Save to gallery" setting.
    if (!effectiveMediaVisible(mediaVisibilityOf(conversationOfTransfer(transferId)), useAppPrefs.getState().saveToGallery)) return
    // Advanced chat privacy: media from that chat never goes to the gallery by itself.
    if (transferIsPrivate(transferId)) return
    const album = albumFor(fileName, mime)
    if (!album) return
    if ((await loadDone()).has(transferId)) return
    const perm = await MediaLibrary.getPermissionsAsync(true)
    const granted = perm.granted || (perm.canAskAgain && (await MediaLibrary.requestPermissionsAsync(true)).granted)
    if (!granted) {
      if (!warnedNoPermission) {
        warnedNoPermission = true
        const msg = 'Media permission is off, so chat photos/videos aren\'t being saved to your gallery. Enable Photos access in system Settings to fix this.'
        if (Platform.OS === 'android') ToastAndroid.show(msg, ToastAndroid.LONG); else Alert.alert(msg)
      }
      return
    }
    // The gallery / Files app shows the file's own name: file a copy named ExiWave_IMG_20261116_154301.jpg,
    // not the internal store name ("<transferId>__photo_….jpg", sometimes without an extension).
    const named = await namedCopy(localUri, transferId, fileName, mime)
    try {
      // Written straight INTO the album. Creating the asset first and then moving it (addAssetsToAlbumAsync with
      // copy=false) needs Android's "Allow ExiWave to modify this photo?" dialog for every file (rows 73–75).
      const existing = await MediaLibrary.getAlbumAsync(album)
      if (existing) await MediaLibrary.createAssetAsync(named.uri, existing)
      else await MediaLibrary.createAlbumAsync(album, undefined, undefined, named.uri)
    } finally { named.cleanup() }
    await markDone(transferId)
  } catch (e) {
    // Gallery is a convenience copy; the chat copy is the source of truth, so we never
    // surface this to the user - but a silent catch here is exactly what made the
    // original "save isn't working" report impossible to diagnose, so log it in dev.
    if (__DEV__) console.warn('[gallery] save failed for', transferId, e)
  }
}
