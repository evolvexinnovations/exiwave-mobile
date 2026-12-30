import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { hasNewImage, imageExt, withImageFile, imageAllowance, EXI_IMAGE_ACTION } from '../src/features/exi/exiImageModel'
import { exiImageStrings } from '../src/core/i18n/extra/exiImageUi'
import type { AssistantResult } from '../src/modules/types'

let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
const res = (data: Record<string, unknown>, action = EXI_IMAGE_ACTION): AssistantResult => ({ status: 'DONE', action, message: 'Here is your image.', data, confirmationId: null })

{
  const r = res({ imageBase64: 'iVBORw0KGgo=', mime: 'image/png', remaining: 7, limit: 10, prompt: 'a cat' })
  assert.ok(hasNewImage(r))
  assert.ok(!hasNewImage(res({ imageUri: 'file:///x.png' })), 'already saved')
  assert.ok(!hasNewImage(res({ imageBase64: 'x' }, 'chat.answer')))
  const kept = withImageFile(r, 'file:///data/exi-images/a.png')
  assert.equal((kept.data as Record<string, unknown>).imageBase64, undefined, 'no base64 kept in the saved conversation')
  assert.equal((kept.data as Record<string, unknown>).imageUri, 'file:///data/exi-images/a.png')
  assert.deepEqual(imageAllowance(kept), { left: 7, limit: 10 })
  assert.equal((withImageFile(r, null).data as Record<string, unknown>).imageMissing, true)
  assert.equal(imageExt('image/jpeg'), 'jpg'); assert.equal(imageExt('image/webp'), 'webp'); assert.equal(imageExt(undefined), 'png')
  ok('image results: saved to a file, conversation keeps only the path, allowance shown')
}

{
  const chat = read('src/app/(tabs)/exi.tsx')
  assert.ok(chat.includes('const r = hasNewImage(r0) ? await keepExiImage(r0) : r0'), 'Exi chat saves the picture before showing it')
  assert.ok(chat.includes('ASK_TIMEOUT_MS = 90_000') && read('src/features/exi/panel/ExiPanelHost.tsx').includes('ASK_TIMEOUT_MS = 90_000'))
  assert.ok(read('src/modules/assistant.ts').includes('{ timeout: 90_000 }'))
  assert.ok(read('src/features/exi/ui/InputBar.tsx').includes('maxLength={4000}'), 'long questions (server accepts 4000)')
  assert.ok(read('src/features/exi/ActionCards.tsx').includes('<ExiImageCard key="img" result={result} />'))
  const panel = read('src/features/exi/panel/ExiPanelHost.tsx')
  assert.ok(panel.includes('if (hasNewImage(res)) { res = await keepExiImage(res); void deliverToExiChat(q, res) }'), 'Hey Exi pictures land in the Exi chat')
  assert.ok(chat.includes('onExiInbox('))
  for (const lang of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(exiImageStrings.en)) assert.ok((exiImageStrings[lang] as Record<string, string>)[k], lang + ' ' + k)
  ok('wiring: Exi chat + Hey Exi panel save pictures; 90 s for long answers; 4 languages')
}

console.log(`exi-images: ${n} groups passed`)
