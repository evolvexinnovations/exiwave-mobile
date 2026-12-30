import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// 30 Dec (owner): deleting a status (posted from ExiWave Web) on the phone — "button itself is not working".
const s = readFileSync(new URL('../src/app/status/view.tsx', import.meta.url), 'utf8')
assert.ok(s.includes('onPress={() => { onClose(); setTimeout(it.onPress, 250) }}'), 'the menu closes, then the action opens')
assert.ok(s.includes('  function confirmDelete() {\n    // 30 Dec: needs only the status on screen (it used to give up silently when the story list wasn\'t ready).\n    if (!current) return'))
assert.ok(s.includes('const next = (authors ?? []).map('), 'works without the story list')
assert.ok(s.includes("Alert.alert(st('statusx.delete'), errorMessage(e, tr('common.tryAgainLater')))"), 'a failure says why')
console.log('ok status delete (4 checks)')
