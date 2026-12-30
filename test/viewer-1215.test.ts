import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { viewerMenu } from '../src/features/chat/viewerActions'
import { viewer1215Strings } from '../src/core/i18n/extra/viewer1215'

// 15 Dec (owner, WhatsApp screenshot): a photo opened from a chat gets sender + time, Save, Forward and a ⋮ menu:
// Edit · Share · Star · Show in chat · Create sticker · Ask Exi · Delete · Report <name>.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

assert.deepStrictEqual(viewerMenu({ image: true, mine: false, hasMessage: true, viewOnce: false }), ['edit', 'share', 'star', 'show', 'sticker', 'exi', 'delete', 'report'])
assert.deepStrictEqual(viewerMenu({ image: true, mine: true, hasMessage: true, viewOnce: false }), ['edit', 'share', 'star', 'show', 'sticker', 'exi', 'delete'])
assert.deepStrictEqual(viewerMenu({ image: false, mine: false, hasMessage: true, viewOnce: false }), ['share', 'star', 'show', 'delete', 'report'])
assert.deepStrictEqual(viewerMenu({ image: true, mine: false, hasMessage: false, viewOnce: false }), ['share', 'sticker', 'exi'])
assert.deepStrictEqual(viewerMenu({ image: true, mine: false, hasMessage: true, viewOnce: true }), [])
ok('menu: photos get everything; videos no Edit/Sticker/Exi; my own no Report; view-once nothing')

const v = read('src/app/viewer.tsx')
assert.ok(v.includes("accessibilityLabel={v('vw15.save')}") && v.includes('MediaLibrary.saveToLibraryAsync(named.uri)'))
assert.ok(v.includes("onPress={() => back('forward')}") && v.includes('useViewerAction.getState().request(ck, mid, action)'))
assert.ok(v.includes("useChatExtras.getState().toggleStar(ck, mid)") && v.includes("useExiHandoff.getState().give("))
const chat = read('src/app/chat/[id].tsx')
assert.ok(chat.includes("ck: msg.conversationKey, mid: msg.id, who: who ?? ''"))
for (const a of ["req.action === 'forward') setForwarding([m])", "req.action === 'show') jumpTo(m.id)", "req.action === 'delete') confirmDeleteMany([m.id])", "req.action === 'report') setReportOpen(true)", "req.action === 'sticker') setMakerSource(", "req.action === 'edit') setPendingMedia("]) assert.ok(chat.includes(a), a)
assert.ok(read('src/app/(tabs)/exi.tsx').includes('const img = useExiHandoff.getState().take()'))
ok('viewer: Save to gallery, Forward, Star, Share in place; Edit / Show in chat / Create sticker / Delete / Report run in the chat; Ask Exi attaches the photo')
for (const l of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(viewer1215Strings.en)) assert.ok((viewer1215Strings[l] as Record<string, string>)[k], l + k)
ok('4 languages')
console.log(`viewer-1215: ${n} checks passed`)
