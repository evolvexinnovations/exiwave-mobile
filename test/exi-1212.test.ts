import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { exchangesOf, exchangeOfTurn, clearTarget, withoutExchange, serverIdsOf, promptPreview, isExchangeId } from '../src/features/exi/conversationModel'
import { exi1212Strings } from '../src/core/i18n/extra/exi1212'

// 12 Dec (owner): Exi Assistant redesign - "Clear this prompt" and "Clear chat" are two different operations.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', C = '33333333-3333-4333-8333-333333333333'
type T = { id: string; from: 'me' | 'exi'; text: string; exchangeId?: string }
const turns: T[] = [
  { id: 'g', from: 'exi', text: 'Hello from the Hey Exi panel' },              // leading Exi-only turn
  { id: 'q1', from: 'me', text: 'remind me at 6pm to call Mom', exchangeId: A },
  { id: 'a1', from: 'exi', text: 'Done - 6:00 pm', exchangeId: A },
  { id: 'q2', from: 'me', text: 'what is the weather', exchangeId: B },
  { id: 'a2', from: 'exi', text: 'Sunny', exchangeId: B },
  { id: 'a2b', from: 'exi', text: 'Want the week?', exchangeId: B },
  { id: 'q3', from: 'me', text: 'old question (older app, no id)' },
  { id: 'a3', from: 'exi', text: 'old answer' },
  { id: 'q4', from: 'me', text: 'draw a picture of a cat', exchangeId: C },
  { id: 'a4', from: 'exi', text: 'Here you go', exchangeId: C }
]

// ── grouping ────────────────────────────────────────────────────────────────────────────────────────
{
  const ex = exchangesOf(turns)
  assert.deepEqual(ex.map((e) => e.turnIds), [['g'], ['q1', 'a1'], ['q2', 'a2', 'a2b'], ['q3', 'a3'], ['q4', 'a4']])
  assert.deepEqual(ex.map((e) => e.serverId), [null, A, B, null, C])
  assert.equal(ex[0].promptText, null)
  assert.equal(exchangeOfTurn(turns, 'a2b')!.key, 'q2', 'an answer belongs to the question before it')
  assert.equal(exchangeOfTurn(turns, 'q2')!.key, 'q2')
  assert.equal(exchangesOf([]).length, 0)
  ok('a prompt = one question + all of Exi’s answers to it; leading Exi-only turns are their own group')
}

// ── Clear this prompt ───────────────────────────────────────────────────────────────────────────────
{
  const sel = clearTarget(turns, 'q2')!
  assert.deepEqual(sel.turnIds, ['q2', 'a2', 'a2b'], 'the selected prompt')
  const after = withoutExchange(turns, sel)
  assert.deepEqual(after.map((t) => t.id), ['g', 'q1', 'a1', 'q3', 'a3', 'q4', 'a4'], 'every other turn stays, in order')
  assert.deepEqual(serverIdsOf([sel]), [B], 'only that exchange is removed from the server history')
  assert.equal(after.length, turns.length - 3)

  const latest = clearTarget(turns, null)!
  assert.deepEqual(latest.turnIds, ['q4', 'a4'], 'nothing selected: your latest question')
  assert.deepEqual(clearTarget(turns, 'gone')!.turnIds, ['q4', 'a4'], 'a stale selection falls back to the latest')
  assert.deepEqual(clearTarget([{ id: 'x', from: 'exi', text: 'hi' }], null)!.turnIds, ['x'], 'only Exi turns: the last group')
  assert.equal(clearTarget([], null), undefined, 'empty chat: nothing to clear')
  // A pending question (no answer yet) is a prompt of its own.
  const pending = [...turns, { id: 'q5', from: 'me' as const, text: 'still thinking…', exchangeId: newId() }]
  assert.deepEqual(clearTarget(pending, null)!.turnIds, ['q5'])
  // An older prompt with no id clears only on the phone.
  assert.deepEqual(serverIdsOf([clearTarget(turns, 'q3')!]), [])
  ok('Clear this prompt removes only the selected (or latest) question + answer - here and, by id, on the server')
}

// ── Clear chat ──────────────────────────────────────────────────────────────────────────────────────
{
  const all = exchangesOf(turns)
  assert.deepEqual(serverIdsOf(all), [A, B, C], 'exactly this conversation’s exchanges (deduplicated, valid only)')
  assert.deepEqual(serverIdsOf([...all, ...all]), [A, B, C])
  assert.ok(!isExchangeId('abc') && !isExchangeId('') && isExchangeId(A))
  ok('Clear chat removes every exchange of this conversation and nothing else')
}

{
  assert.equal(promptPreview('  remind   me\nat 6  '), 'remind me at 6')
  assert.equal(promptPreview('x'.repeat(200)).length, 80)
  assert.ok(promptPreview('x'.repeat(200)).endsWith('…'))
  ok('confirmation quotes a one-line preview of the prompt')
}

// ── wiring ──────────────────────────────────────────────────────────────────────────────────────────
{
  const exi = read('src/app/(tabs)/exi.tsx')
  // two distinct operations, each behind its own confirmation
  assert.ok(exi.includes('function clearPromptNow()') && exi.includes('function clearChatNow()'))
  assert.ok(exi.includes("onClearPrompt: () => { if (promptTarget) setConfirmKind('prompt') }"))
  assert.ok(exi.includes("onClearChat: () => { if (turns.length) setConfirmKind('chat') }"))
  assert.ok(exi.includes("visible={confirmKind === 'prompt'}") && exi.includes('onConfirm={clearPromptNow}'))
  assert.ok(exi.includes("visible={confirmKind === 'chat'}") && exi.includes('onConfirm={clearChatNow}'))
  assert.ok(exi.includes('setTurns((p) => withoutExchange(p, target))'), 'prompt: only that exchange')
  assert.ok(exi.includes('setTurns([])') && exi.includes("AsyncStorage.setItem(EXI_TURNS_KEY, '[]')"), 'chat: the whole conversation, saved copy too')
  assert.ok(exi.includes('forgetOnServer(serverIdsOf(removed))'), 'server history updated')
  assert.ok(exi.includes('void flushForgetQueue()'), 'offline clears retried')
  // each question carries an id that its answer shares and the server stores
  assert.ok(exi.includes('push({ id: uid(), from: \'me\', text: query, imageUri: image?.uri, exchangeId })'))
  assert.ok(exi.includes('result: r, exchangeId: exchangeRef.current })'))
  assert.ok(exi.includes('image ? { base64: image.base64, mime: image.mime } : undefined, exchangeId))'))
  assert.ok(exi.includes('exchangeId: tn.exchangeId, result:'), 'the id is kept with the saved conversation')
  // clearing the question in flight stops Exi first
  assert.ok(exi.includes('function stopEverything()') && exi.includes('reqSeq.current++'))
  assert.ok(read('src/modules/assistant.ts').includes("forgetHistory: (exchangeIds: string[]) => apiPost<{ deleted: number }>('/assistant/history/forget', { exchangeIds })"))
  ok('screen: two confirmations, two operations, ids sent with each question, server + offline retry wired')

  const bar = read('src/features/exi/ui/ExiTopBar.tsx')
  assert.ok(bar.includes("title={s('x12.clearPrompt')}") && bar.includes("title={s('x12.clearChat')}"))
  assert.equal((bar.match(/<MenuItem /g) ?? []).length, 2, 'the ⋯ menu has exactly two options')
  assert.ok(bar.includes("s('x12.subtitle')") && bar.includes("s('x12.title')"))
  ok('header: logo, "Exi Assistant", subtitle, ⋯ with exactly Clear this prompt / Clear chat')

  const input = read('src/features/exi/ui/InputBar.tsx')
  assert.ok(input.includes('minHeight: 46') && input.includes('maxLength={4000}') && input.includes('maxHeight: 110'), 'compact input, grows to a limit')
  assert.ok(input.includes('onPress={onAttach}') && input.includes('onPress={onIdeas}') && input.includes('onPress={hasText ? onSend : onMic}'), 'attach, ideas, mic → send all do something')
  assert.ok(exi.includes('onAttach={chooseExiAttachment}') && exi.includes("placeholder={s12('x12.placeholder')}"))
  assert.ok(exi.includes('paddingBottom: kb.inset'), 'keyboard never covers the input')
  ok('input: + photo, field, sparkle → prompt ideas, mic that becomes Send; keyboard-aware')

  const more = read('src/features/exi/ui/MoreOptions.tsx')
  assert.ok(more.includes("toggle('chats', v)") && more.includes("toggle('heyExi', v)"), 'both switches do the real thing')
  assert.ok(more.includes("s('x12.chats.on')") && more.includes('shield-checkmark'), 'privacy indicator while chats are readable')
  assert.ok(more.includes("s('x12.hey.device')") && more.includes('<StatusBadge on={heyOn}'), 'on-device note + On/Off status')
  assert.ok(more.includes('useCapabilities()'), 'same registry as the full Exi settings')
  ok('More options: chats (privacy line) and Hey Exi (status, on-device) are real switches')
}

{
  for (const lang of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(exi1212Strings.en)) assert.ok((exi1212Strings[lang] as Record<string, string>)[k], `${lang} ${k}`)
  assert.equal(exi1212Strings.en['x12.confirmChat.body'], 'Are you sure you want to clear this chat? This action cannot be undone.')
  assert.equal(exi1212Strings.en['x12.confirmChat.do'], 'Clear Chat')
  assert.equal(exi1212Strings.en['x12.placeholder'], 'Ask Exi anything...')
  assert.equal(exi1212Strings.en['x12.chats.body'], 'Chats stay encrypted on this phone. To answer a question, Exi reads them here and sends only the relevant excerpt.')
  ok('wording as asked, in 4 languages')
}

function newId() { return '44444444-4444-4444-8444-444444444444' }

// ── offline queue ───────────────────────────────────────────────────────────────────────────────────
void (async () => {
  const { forgetOnServer, flushForgetQueue, FORGET_QUEUE_KEY } = await import('../src/features/exi/historyForget')
  const AsyncStorage = (await import('@react-native-async-storage/async-storage')).default
  const sent: string[][] = []
  let online = false
  const api = { forgetHistory: async (ids: string[]) => { if (!online) throw new Error('offline'); sent.push(ids) } }
  assert.equal(await forgetOnServer([], api), 'none')
  assert.equal(await forgetOnServer([A, 'bad'], api), 'queued', 'offline: kept for later')
  assert.deepEqual(JSON.parse((await AsyncStorage.getItem(FORGET_QUEUE_KEY))!), [A])
  online = true
  assert.equal(await forgetOnServer([B], api), 'done', 'next clear sends the waiting one too')
  assert.deepEqual(sent, [[A, B]])
  assert.equal(await AsyncStorage.getItem(FORGET_QUEUE_KEY), null)
  online = false; await forgetOnServer([C], api); online = true
  await flushForgetQueue(api)
  assert.deepEqual(sent[1], [C], 'reopening the screen retries')
  ok('server clear: retried after being offline, sent once when it works')
  console.log(`exi-1212: ${n} checks passed`)
})().catch((e) => { console.error(e); process.exit(1) })

// ── 12 Dec: unreadable group messages are asked for again when the chat opens ─────────────────────────
void (async () => {
  const { unreadableToAskAgain } = await import('../src/features/chat/askAgainModel')
  const now = Date.parse('2026-12-12T06:00:00Z')
  const m = (id: string, extra: Record<string, unknown> = {}) => ({ id, undecryptable: true, fromMe: false, senderId: 'u1', sentAt: '2026-12-12T05:00:00Z', ...extra })
  const msgs = [m('a'), m('b', { fromMe: true }), m('c', { undecryptable: false }), m('d', { deleted: true }), m('e', { sentAt: '2026-11-01T00:00:00Z' }), m('f'), m('g')]
  assert.deepEqual(unreadableToAskAgain(msgs, new Set(['f']), now).map((x) => x.id), ['a', 'g'], 'others’ recent unreadable ones not yet asked')
  assert.equal(unreadableToAskAgain(Array.from({ length: 50 }, (_, i) => m('x' + i)), new Set(), now).length, 30, 'a few at a time')
  const store = fs.readFileSync(path.join(__dirname, '..', 'src/features/chat/messageStore.ts'), 'utf8')
  assert.ok(store.includes('askAgainForUnreadable(get().byConversation[key] ?? [])'), 'runs when a chat opens')
  assert.ok(store.includes("catch { resendRequested.delete(m.id) }"), 'a failed request is tried again next time')
  console.log('  ✓ opening a chat asks the senders again for messages it could not read')
})().catch((e) => { console.error(e); process.exit(1) })
