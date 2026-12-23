import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'

// 23 Dec (owner): "music was navigating to local folder but it should play songs like WhatsApp".
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
const editor = read('src/features/editor/MediaEditor.tsx')
assert.ok(!editor.includes('DocumentPicker'), 'the editor no longer opens the phone files for Music')
assert.ok(editor.includes('const pickMusic = async () => { setSongsOpen(true) }') && editor.includes('<SongPickerSheet visible={songsOpen}'))
const sheet = read('src/features/status/SongPickerSheet.tsx')
assert.ok(sheet.includes('<SongLibrary onPick=') && sheet.includes('downloadTrack(t)'), 'library with preview; picked song downloaded')
assert.ok(read('src/features/status/StatusExtras.tsx').includes('await downloadTrack(tr2)'), 'status Music sheet uses the same download')
assert.ok(read('src/features/status/SongLibrary.tsx').includes('togglePreview'), '▶ preview on each song')
console.log('owner-1223-music: ok')
