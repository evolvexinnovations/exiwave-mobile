// 28 Dec tester sheet (phone) rows 1–12.
import './setup'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mediaKindOf, previewKindOf } from '../src/features/chat/mediaKind'
import { ackChunks, ACK_FRAME, ACK_REQUEST } from '../src/core/realtime/ackChunks'
import { segmentForChat, useSegmentRequest } from '../src/features/home/homeTab'
import { quickActions } from '../src/features/groups/groupInfoModel'
import { t28Strings } from '../src/core/i18n/extra/tester1228'

const read = (p: string) => readFileSync(p, 'utf8')
const home = read('src/app/(tabs)/index.tsx')
const chat = read('src/app/chat/[id].tsx')

// Row 1 + owner's mockup (28 Dec noon): building badge bottom-right on a company's photo, people badge on a group's;
// only the verified tick beside the name; always mounted (opacity).
assert.ok(home.includes("const bizOf = useBusinessOf(conv.kind === 'direct' ? conv.peerId : null)"), 'row looks up the business')
assert.ok(home.includes("right: -3, bottom: -3, width: 24, height: 24, borderRadius: 12, backgroundColor: '#DDD6FE'") && home.includes("opacity: bizOf || conv.kind === 'group' ? 1 : 0"), 'badge bottom-right, opacity')
assert.ok(home.includes("<Ionicons name={conv.kind === 'group' ? 'people' : 'business'} size={12} color=\"#5B21B6\" />"), 'building / people')
assert.ok(home.includes('<VerifiedMark userId={conv.peerId} size={BADGE_SIZE.list} />'), 'verified tick still separate')
assert.ok(!home.includes('<Ionicons name="business" size={15}'), 'no second building icon beside the name (mockup)')
console.log('ok row 1 company badge')

// Row 2: a group notification points Home at Groups (Circles for a circle's chat) before opening the chat.
assert.equal(segmentForChat('group', 'G1', []), 'groups')
assert.equal(segmentForChat('group', 'g1', ['G1']), 'communities')
assert.equal(segmentForChat('direct', 'u', ['u']), 'chats')
useSegmentRequest.getState().request('groups'); assert.equal(useSegmentRequest.getState().want, 'groups'); useSegmentRequest.getState().clear()
const push = read('src/core/push/push.ts')
assert.ok(push.includes("if (data.groupId) { pointHomeAt('group', data.groupId); router.push("), 'message push')
assert.ok(push.includes("if (kind === 'group') pointHomeAt('group', key.slice(i + 1))"), 'reminder push')
assert.ok(home.includes('const unsub = useSegmentRequest.subscribe((st) => apply(st.want))') && home.includes('if (pending) queueMicrotask(() => apply(pending))'), 'home follows it, also a request made before it mounted')
console.log('ok row 2 back to Groups')

// Rows 3–8: group ⋮ menu.
assert.ok(chat.includes("...(isGroup ? [{ icon: 'timer-outline' as const, label: t28('t28.menu.disappearing'), onPress: menuDisappearing }] : []),"), 'Disappearing messages')
assert.ok(chat.includes("label: isGroup ? t28('t28.menu.theme') : wt('wallpaper.menu')"), 'Chat theme')
assert.ok(chat.includes("label: t28('t28.menu.addToList'), onPress: () => setListsOpen(true)"), 'Add to list')
assert.ok(chat.includes("{listsOpen && <AddToListSheet chatKey={key} onClose={() => setListsOpen(false)} />}"), 'sheet mounted')
assert.ok(chat.includes("label: t28('t28.menu.leave'), color: t.colors.danger, onPress: () => { void menuLeave() }"), 'Leave group')
assert.ok(chat.includes('try { await leaveGroup(id); router.dismissAll?.(); router.replace(\'/(tabs)\') }'), 'leaves after confirming')
const sheet = read('src/features/chat/AddToListSheet.tsx')
assert.ok(sheet.includes("useChatPrefs.getState().toggleFavorite(chatKey)"), 'Favourites')
assert.ok(sheet.includes('useChatExtras.getState().createList(n, [chatKey])'), 'New list holds this group')
assert.ok(sheet.includes('useChatExtras.getState().toggleInList(l.id, chatKey)'), 'existing lists')
assert.ok(sheet.includes('<View collapsable={false} style={{ paddingHorizontal: 20, paddingTop: 6 }}>'), 'Fabric-safe swap')
console.log('ok rows 3-8 group menu')

// Row 9: Sticker / GIF previews.
assert.equal(mediaKindOf({ transferId: 't', mimeType: 'image/webp', sticker: true }), 'sticker')
assert.equal(mediaKindOf({ sticker: true }), 'sticker', 'emoji sticker')
assert.equal(mediaKindOf({ transferId: 't', mimeType: 'image/gif' }), 'gif')
assert.equal(mediaKindOf({ gif: { url: 'x' } }), 'gif', 'a GIF sent from the web')
assert.equal(mediaKindOf({ transferId: 't', mimeType: 'application/pdf' }), null)
assert.equal(mediaKindOf({ sticker: true, transferId: 't', mimeType: 'image/gif' }), 'sticker', 'a GIF sticker is a sticker')
const ms = read('src/features/chat/messageStore.ts')
assert.ok(ms.includes("if (media === 'sticker' && fallbacks.sticker) return fallbacks.sticker") && ms.includes("if (media === 'gif' && fallbacks.gif) return fallbacks.gif"), 'preview text (only when the caller passes the words)')
assert.ok(home.includes("sticker: t28('t28.preview.sticker'), gif: t28('t28.preview.gif')"), 'list passes them')
assert.ok(home.includes("kindOf === 'sticker' ? 'happy-outline' : kindOf === 'photo' ? 'image-outline'"), 'outline icons')
assert.ok(home.includes(">GIF</Txt>"), 'GIF box')
assert.equal(previewKindOf({ transferId: 't', mimeType: 'image/jpeg' }), 'photo')
assert.equal(previewKindOf({ transferId: 't', mimeType: 'video/mp4' }), 'video')
assert.equal(previewKindOf({ transferId: 't', mimeType: 'audio/m4a' }), 'voice')
assert.equal(previewKindOf({ transferId: 't', mimeType: 'application/pdf' }), 'document')
assert.equal(previewKindOf({ text: 'hi' } as never), null)
assert.ok(home.includes("bizEmoji ? rawPreview.replace(/^(📋|🛍️) /u, '') : rawPreview"), 'business menu: icon instead of emoji')
console.log('ok row 9 previews')

// Row 10: Media visibility is a dismissable sheet (4 choices incl. Cancel → never the system alert).
const contact = read('src/app/contact/[id].tsx')
assert.ok(contact.includes("optionsAlert(r5('r5.ci.visibility'), r5('r5.ci.visibilityHint'), ["), 'options sheet')
assert.ok(contact.includes("{ text: tr('common.cancel'), style: 'cancel' },"), 'has Cancel')
assert.ok(read('src/ui/OptionsAlert.tsx').includes('onRequestClose={dismiss}'), 'back closes it')
console.log('ok row 10 swipe back')

// Row 11: spinner, not "No messages yet", until saved messages are read and the first sync ran.
const store = read('src/features/chat/messageStore.ts')
assert.ok(store.includes('if (savedRead && firstSyncDone && !useMessageStore.getState().loaded) useMessageStore.setState({ loaded: true })'), 'loaded when both done')
assert.ok(store.includes('} finally { syncRunning = null; firstSyncDone = true; markLoaded() }'), 'a failed sync still ends the spinner')
assert.ok(store.includes('}, 6000)'), 'capped')
assert.ok(chat.includes('{!messagesLoaded\n                  ? <ActivityIndicator'), 'spinner first')
assert.ok(chat.includes('<View collapsable={false} style={{ paddingTop: 40, alignItems: \'center\' }}>'), 'Fabric-safe')
console.log('ok row 11 no empty flash')

// Row 12: Group info Audio, Video, Message.
assert.deepEqual(quickActions({ canAdd: false, video: true, member: true }), ['audio', 'video', 'message'])
const gi = read('src/app/group/[id].tsx')
assert.ok(gi.includes("if (prev?.name === 'chat/[id]' && prev.params?.id === id) router.back()"), 'back to the chat it came from')
assert.ok(gi.includes("message: 'chatbubble-outline'"), 'icon')
console.log('ok row 12 Message button')

for (const lang of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(t28Strings.en)) assert.ok(t28Strings[lang][k as keyof typeof t28Strings.en], `${lang} ${k}`)
console.log('ok translations')

// 28 Dec noon (owner: "not receiving the notifications and messages properly"): acks in small frames / requests.
{
  const acks = Array.from({ length: 1234 }, (_, i) => ({ envelopeId: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`, state: 'READ' }))
  const frames = ackChunks(acks, ACK_FRAME)
  assert.equal(frames.length, 25)
  assert.ok(frames.every((f) => JSON.stringify({ acks: f }).length < 8 * 1024), 'every socket frame under 8 KB')
  assert.deepEqual(ackChunks(acks, ACK_REQUEST).map((p) => p.length), [500, 500, 234])
  assert.deepEqual(ackChunks([], 50), [])
  const ws = read('src/core/realtime/ws.ts')
  assert.ok(ws.includes('for (const part of ackChunks(acks, ACK_FRAME))'), 'socket sends in frames')
  assert.ok(read('src/modules/messaging.ts').includes('for (const part of ackChunks(acks, ACK_REQUEST))'), 'REST in requests of 500')
  console.log('ok acks in small batches')
}

// Owner's mockup: chips All · Unread (badge) · ⭐ Favorites · 📁 Lists ▾; clear blue read ticks; separators.
{
  assert.ok(home.includes("(['All', 'Unread', 'Favorites'] as Filter[]).map((f) =>"), 'three chips')
  assert.ok(home.includes("f === 'Favorites' && <Ionicons name={filter === f ? 'star' : 'star-outline'}"), 'star')
  assert.ok(home.includes("position: 'absolute', top: -8, right: -8, minWidth: 20, minHeight: 20"), 'unread badge on the chip corner')
  assert.ok(home.includes('<Ionicons name="folder-outline" size={14}') && home.includes('<Ionicons name="chevron-down" size={13}'), 'Lists ▾')
  assert.ok(home.includes("onPress: pick(() => setFilter('Unknown'))") && home.includes("onPress: pick(() => setListEditor({ id: null, name: '' }))"), 'Unknown and New list in the menu')
  assert.ok(home.includes('function ListsMenuSheet(') && !home.includes('optionsAlert('), 'the app\'s own sheet, never the system dialog')
  const theme = read('src/ui/theme.ts')
  assert.ok(theme.includes("tickRead: '#1D8CF8'") && theme.includes("tickRead: '#4DA8FF'"), 'clear blue')
  assert.ok(home.includes("height: 1, backgroundColor: t.dark ? 'rgba(139,92,246,0.22)' : t.colors.border"), 'separator')
  console.log('ok chat list mockup')
}

// Owner's picture: Clear chat = broom with sparkles.
{
  assert.ok(read('src/ui/BroomIcon.tsx').includes('<MaterialCommunityIcons name="broom"') , 'broom')
  assert.ok(chat.includes("{ icon: 'broom', label: tr('chat.menu.clear'), onPress: menuClear }"), 'chat menu')
  assert.ok(read('src/features/chat/ChatActionsSheet.tsx').includes("{ icon: 'broom', label: tr('chat.menu.clear'), onPress: run(clear) }"), 'long-press sheet')
  console.log('ok clear chat icon')
}
