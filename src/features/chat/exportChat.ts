import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'

/** Write the export to a temporary file and open the share sheet (mail, Drive, another chat…). */
export async function shareChatExport(title: string, text: string): Promise<void> {
  const safe = title.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 40) || 'chat'
  const f = new File(Paths.cache, `ExiWave chat with ${safe}.txt`)
  try { if (f.exists) f.delete() } catch { /* ignore */ }
  f.create()
  f.write(text)
  await Sharing.shareAsync(f.uri, { mimeType: 'text/plain', dialogTitle: title })
}

/** "Request account info": the server's export of your account, as a JSON file to save or send. */
export async function shareAccountInfo(data: unknown): Promise<void> {
  const f = new File(Paths.cache, 'ExiWave account info.json')
  try { if (f.exists) f.delete() } catch { /* ignore */ }
  f.create()
  f.write(JSON.stringify(data, null, 2))
  await Sharing.shareAsync(f.uri, { mimeType: 'application/json' })
}
