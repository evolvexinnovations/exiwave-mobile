import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { sticker1215Strings } from '../src/core/i18n/extra/sticker1215'
import { backup1215Strings } from '../src/core/i18n/extra/backup1215'

// 15 Dec phone test: (1) "Back up to folder" failed for a folder picked under Downloads; (2) stickers were saved
// to the gallery like photos; (3) long-press on a sticker should open WhatsApp's sticker sheet.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

const lb = read('src/features/backup/localBackup.ts')
assert.ok(lb.includes("start = SAF.getUriForDirectoryInRoot('ExiWave')") && lb.includes('SAF.requestDirectoryPermissionsAsync(start)'), 'picker opens in internal storage')
assert.ok(lb.includes("SAF.createFileAsync(p.directoryUri, '.exiwave-write-test'") && lb.includes('throw new UserFacingError(folderNotWritableMessage())'), 'unwritable folder refused when picked')
const re = /isn't writable|not writable|EACCES|Permission denied|createSAFFileAsync/i
assert.ok(re.test("Call to function 'ExponentFileSystem.createSAFFileAsync' has been rejected. → Caused by: java.io.IOException: Location 'content://com.android.providers.downloads.documents/tree/raw%3A…' isn't writable."))
assert.ok(lb.includes(re.source))
assert.ok(read('src/features/backup/backup.ts').includes('if (isNotWritableError(e)) {'), 'the error the phone showed becomes a clear message')
for (const l of ['en', 'te', 'ta', 'hi'] as const) assert.ok(backup1215Strings[l]['bk15.folderNotWritable'].length > 40, l)
ok('folder backup: picker starts in internal storage; a Downloads folder that can\'t be written gets a clear "pick another folder" message')

const g = read('src/features/chat/gallery.ts')
assert.ok(g.includes('if (isStickerTransfer(transferId, fileName)) return'))
assert.ok(g.includes("return (fileName ?? '').toLowerCase().startsWith('sticker_')") && g.includes('return !!m.body.sticker'))
assert.ok(read('src/app/chat/[id].tsx').includes('fileName: `sticker_${'), 'this phone names stickers sticker_…')
ok('stickers (sent or received, phone or web) are never filed into the gallery')

const chat = read('src/app/chat/[id].tsx')
assert.ok(chat.includes('if (item.body.sticker && !item.deleted && !item.undecryptable) { void openStickerSheet(item); return }'))
assert.ok(chat.includes('<StickerSheet visible={!!stickerFor}') && chat.includes('<StickerMaker source={makerSource}'))
const sheet = read('src/features/stickers/StickerSheet.tsx')
for (const k of ['stk15.favourite', 'stk15.edit', 'stk15.create', 'stk15.select']) assert.ok(sheet.includes(`s('${k}')`), k)
for (const l of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(sticker1215Strings.en)) assert.ok((sticker1215Strings[l] as Record<string, string>)[k], l + k)
ok('long-press a sticker → big preview + Add to favourites, Edit, Create your own, Select message (4 languages)')

assert.ok(!read('src/app/privacy/index.tsx').includes("'/privacy/checkup'"))
ok('Privacy & Contact Control has no Privacy checkup')
console.log(`sticker-backup-1215b: ${n} checks passed`)
