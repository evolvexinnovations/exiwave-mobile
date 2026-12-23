import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { presenceLine, onlineMembersLine } from '../src/features/groups/groupPresenceModel'
import { backup1215Strings } from '../src/core/i18n/extra/backup1215'

// 15 Dec (owner): (1) no "ExiWave cloud" backups - a folder on the phone or the user's Google Drive;
// (2) online / last seen and read receipts in groups.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
const px = (k: string) => ({ 'px.online': 'online', 'px.lastSeenToday': 'last seen today at', 'px.lastSeenYesterday': 'last seen yesterday at', 'px.lastSeenOn': 'last seen' } as Record<string, string>)[k]

// ── backups ─────────────────────────────────────────────────────────────────────────────────
{
  const b = read('src/features/backup/backup.ts')
  assert.ok(b.includes("export async function currentTarget(): Promise<BackupTarget> {\n  return targetFor('drive')"), 'new backups only go to Drive')
  assert.ok(b.includes("const toDrive = which.cloud && (await driveBackupOn())") && b.includes("if (toDrive) {"))
  assert.ok(b.includes("if (which.cloud && !toDrive && !useBackupStore.getState().localFolderUri) throw new UserFacingError(bk15Now('bk15.nowhere'))"), 'nowhere chosen → ask')
  assert.ok(b.includes("const cloudDue = (await driveBackupOn()) && isBackupDue("), 'no scheduled upload without Drive')
  assert.ok(!/exiwaveTarget\.upload/.test(b) && b.includes('exiwaveTarget.remove()') && b.includes('exiwaveTarget.info()'), 'ExiWave cloud: read / delete only')
  const st = read('src/features/backup/backupStore.ts')
  assert.ok(st.includes("destination: 'drive'") && st.includes('version: 2') && st.includes("uploadedMedia: [], lastBackupAt: null"), 'old ExiWave bookkeeping reset')
  ok('backups go to Google Drive and/or a phone folder; nothing new is uploaded to ExiWave cloud')

  const ui = read('src/app/settings/backup.tsx')
  assert.ok(!ui.includes("pickDestination('exiwave')") && !ui.includes("bk.setDestination('exiwave')"), 'no ExiWave cloud option')
  assert.ok(ui.includes("if (!driveLinked && !bk.localFolderUri) { askWhere(); return }"))
  assert.ok(ui.includes("bk15('bk15.whereHeader')") && ui.includes("bk15('bk15.deleteOld')") && ui.includes("params: { source: 'exiwave' }"))
  const rs = read('src/app/restore.tsx')
  assert.ok(rs.includes("{(!!oldCloud.data || source === 'exiwave') && <>"), 'restore lists ExiWave cloud only while an old backup is there')
  ok('Chat backup screen: "Where to keep your backup" = Google Drive + folder; older ExiWave cloud backup can be restored or deleted')
  for (const l of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(backup1215Strings.en)) assert.ok((backup1215Strings[l] as Record<string, string>)[k], l + k)
  ok('backup strings in 4 languages')
}

// ── groups: online / last seen, read receipts ────────────────────────────────────────────
{
  const now = new Date('2026-12-15T10:00:00')
  assert.strictEqual(presenceLine(true, null, px, 'en', now), 'online')
  assert.strictEqual(presenceLine(null, null, px, 'en', now), null)
  assert.ok(presenceLine(false, '2026-12-15T08:05:00', px, 'en', now)!.startsWith('last seen today at'))
  assert.ok(presenceLine(null, '2026-12-14T21:00:00', px, 'en', now)!.startsWith('last seen yesterday at'))
  const names: Record<string, string> = { a: 'Swetha', b: 'Kavya', c: 'Ravi', d: 'Neetha' }
  const nm = (id: string) => names[id]
  assert.strictEqual(onlineMembersLine([{ userId: 'a', online: true }, { userId: 'b', online: false }, { userId: 'c', online: null }], nm, 'online'), 'Swetha · online')
  assert.strictEqual(onlineMembersLine(['a', 'b', 'c', 'd'].map((userId) => ({ userId, online: true })), nm, 'online'), 'Swetha, Kavya, Ravi +1 · online')
  assert.strictEqual(onlineMembersLine([{ userId: 'a', online: null, lastSeenAt: '2026-12-15T09:00:00' }], nm, 'online'), null)
  assert.strictEqual(onlineMembersLine(undefined, nm, 'online'), null)
  ok('presence text; group subtitle "Swetha, Kavya · online" only for members whose privacy shows it')

  const chat = read('src/app/chat/[id].tsx')
  assert.ok(chat.includes("queryFn: () => groupPresenceApi.of(id!), enabled: isGroup && !!id, refetchInterval: 30_000"))
  assert.ok(chat.includes("onlineMembersLine(groupPresence.data, nameOfUser, px('px.online')) || memberLine"))
  const info = read('src/app/group/[id].tsx')
  assert.ok(info.includes('groupPresenceApi.of(id!)') && info.includes('presenceLine(p.online, p.lastSeenAt, px, currentLocale())'))
  assert.ok(read('src/modules/presence.ts').includes('`/groups/${groupId}/presence`'))
  ok('group chat header and Group info → members show online / last seen')

  const ms = read('src/features/chat/messageStore.ts')
  assert.ok(ms.includes("?? queryClient.getQueryData<{ id: string; memberCount?: number }[]>(['groups'])?.find((x) => x.id === groupId)"))
  ok('group read receipts: blue ticks also when the group wasn\'t opened yet (member count from the group list)')
}
console.log(`backup-presence-1215: ${n} checks passed`)
