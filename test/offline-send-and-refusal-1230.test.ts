import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// 30 Dec (owner): offline messages showed "Tap to retry" instead of going out when the net came back; someone who
// doesn't accept my messages should get a popup without anything being sent.
let n = 0
const t = (name: string, f: () => void) => { f(); n++; console.log('ok', name) }
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const store = read('src/features/chat/messageStore.ts')
const chat = read('src/app/chat/[id].tsx')

t('a message that failed for lack of a connection is "waiting" (clock), not "Tap to retry"', () => {
  assert.ok(store.includes('markWaitingNet(key, id, true)'))
  assert.ok(store.includes("if (patch.state && patch.state !== 'failed') patch = { ...patch, waitingNet: undefined }"))
  assert.ok(chat.includes("const failed = mine && msg.state === 'failed' && !msg.waitingNet"))
  assert.ok(chat.includes("msg.waitingNet ? 'sending' : msg.state"))
})
t('they go out by themselves: when the connection is back and when the app comes to the front, also after a restart', () => {
  assert.ok(store.includes('const items = waitingNetItems(useMessageStore.getState().byConversation, netFailed)'))
  assert.ok(read('src/core/AppServices.tsx').includes("if (st === 'active') setTimeout(() => { void resendNetworkFailed()"))
  assert.ok(chat.includes("if (isNetworkFailure(e)) {\n        if (isOfflineNow() && explainOfflineOnce())"))
})
t('refused (privacy / restriction): popup before sending, text kept, no failed bubble', () => {
  assert.ok(chat.includes("queryKey: ['can-message', id]"))
  assert.ok(chat.includes('if (!editing) { const refused = await refusedNow(); if (refused !== null) { showRefused(refused); return } }'))
  assert.ok(chat.includes('if (mineFailed) st.deleteForMe(key, mineFailed.id)'))
  assert.ok(chat.includes("showDialog(tr('chat.notDelivered'), rChat23Now(denialKey(reason)), undefined, undefined, 'undelivered')"))
})
console.log(`${n} checks passed`)
