import { Platform, Share } from 'react-native'
import * as Sharing from 'expo-sharing'
import { getContentUriAsync } from 'expo-file-system/legacy'
import { GRANT_READ_URI, openPlan, viewerMimeType } from './viewerModel'
import { namedCopy } from './namedCopy'
import { confirmOpenFile } from '../security/fileGuard'

async function shareSheet(uri: string, mimeType: string): Promise<void> {
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType })
  else await Share.share({ url: uri })
}

/**
 * Open a downloaded file (a `file://` uri in the app's storage) in the phone's viewer app.
 * Android: a VIEW intent with a temporary read grant; if no app can show this type, or the intent
 * launcher isn't in this build, fall back to the share sheet so the person can still save or send it.
 */
export async function openInViewer(storedUri: string, mime?: string, fileName?: string): Promise<void> {
  // 4 Dec (EXI-SIP): app files, disguised names and macro documents get a warning first.
  if (!(await confirmOpenFile(fileName, mime))) return
  const type = viewerMimeType(mime, fileName)
  // The viewer app / share target shows (and saves under) the file's name: hand it a copy with a readable
  // name and the right extension (ExiWave_IMG_20261116_154301.jpg), not the internal "<transferId>__…" name.
  const { uri } = await namedCopy(storedUri, 'open_' + (storedUri.split('/').pop() ?? ''), fileName, type)
  if (openPlan(Platform.OS) === 'view-intent') {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const IntentLauncher = require('expo-intent-launcher') as typeof import('expo-intent-launcher')
      const data = uri.startsWith('content://') ? uri : await getContentUriAsync(uri)
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data, type, flags: GRANT_READ_URI })
      return
    } catch { /* no viewer app for this type (or an older build without the module): share sheet below */ }
  }
  await shareSheet(uri, type)
}

/** Share / save a stored attachment under its readable name (viewer's share button, "Save"). */
export async function shareNamed(storedUri: string, mime?: string, fileName?: string): Promise<void> {
  const type = viewerMimeType(mime, fileName)
  const { uri } = await namedCopy(storedUri, 'share_' + (storedUri.split('/').pop() ?? ''), fileName, type)
  await shareSheet(uri, type)
}
