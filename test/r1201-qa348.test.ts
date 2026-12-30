import { execSync } from 'node:child_process'
import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { MORE_MENU, REMOVED_FROM_MORE } from '../src/features/moreMenu/moreMenu'
import { createdOnLabel } from '../src/features/groups/createdOn'
import { sendBlockedByAdmins } from '../src/features/chat/r1116Model'
import { bannerLines } from '../src/features/reminders/birthdayModel'
import { ListenSession, LISTEN_TIMING } from '../src/features/exi/listenSession'
import { groupSenderPrefix, buildPeople } from '../src/features/home/listModel'
import { initials } from '../src/ui/themeModel'
import { buildPickerRows } from '../src/features/contacts/pickerModel'
import { androidGalleryPermissions, galleryPermissionFrom } from '../src/features/media/galleryPermissionRules'
import { galleryAccess } from '../src/features/status/statusMediaRules'
import { recentHeadline, showRecentScore } from '../src/features/games/recentModel'
import { forwardTargets } from '../src/features/chat/forwardModel'
import { actionListMaxHeight } from '../src/features/chat/chatScrollModel'
import { exactAlarmStepNeeded } from '../src/features/reminders/ringReadiness'
import { ownerLabel, pageMembersLocally, missingEndpoint } from '../src/features/communities/communityModel'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

// TC-351: Hey Exi places the phone call itself.
{
  const kt = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/ExiCallsModule.kt')
  assert.ok(kt.includes('Function("placePhoneCall")') && kt.includes('Intent.ACTION_CALL') && kt.includes('Intent.ACTION_DIAL'), 'call with permission, dialer without')
  assert.ok(read('app.config.ts').includes("'android.permission.CALL_PHONE'"))
  const pc = read('src/features/exi/phoneCall.ts')
  assert.ok(pc.includes('PermissionsAndroid.PERMISSIONS.CALL_PHONE') && pc.includes('withSystemDialog'), 'asked once, marked for the app lock')
  const host = read('src/features/exi/panel/ExiPanelHost.tsx')
  assert.ok(host.includes("await placePhoneCall(plan.target.phone ?? '')"), 'the panel uses it')
}
ok('TC-351 "call Neetha" opens the phone’s call screen and places the call (dialer if the permission is refused)')

// TC-355: admin-only messaging reaches an open chat at once.
{
  assert.strictEqual(sendBlockedByAdmins({ onlyAdminsPost: true, myRole: 'MEMBER' }), true)
  assert.strictEqual(sendBlockedByAdmins({ onlyAdminsPost: true, myRole: 'ADMIN' }), false)
  assert.strictEqual(sendBlockedByAdmins({ onlyAdminsPost: false, myRole: 'MEMBER' }), false)
  assert.ok(read('src/features/groups/membershipEvents.ts').includes("invalidateQueries({ queryKey: ['group', ev.groupId] })"), 'realtime group event refreshes the group')
}
ok('TC-355 member loses the message box as soon as the admin switches it on')

// Already implemented (checked): settings menu, group created date, birthday banner.
{
  assert.deepStrictEqual(MORE_MENU.map((m) => m.id), ['privacy', 'notifications', 'lists', 'themes', 'memory', 'devices', 'settings'])
  for (const r of REMOVED_FROM_MORE) assert.ok(!MORE_MENU.some((m) => m.route === r))
  assert.strictEqual(createdOnLabel(new Date(2023, 8, 12, 10, 24)), '12 Sep 2023, 10:24 AM')
  const lines = bannerLines([{ id: '1', label: 'Neetha birthday', relation: 'sister', month: 11, day: 17 }], new Date(2026, 10, 17, 0, 0, 5))
  assert.deepStrictEqual(lines, [{ id: '1', kind: 'birthday', name: 'Neetha', pronoun: 'her' }], 'from 00:00 on the day')
}
ok('TC-354/357/432–434 behave as specified in the current code')

// Start-up crash seen on the phone (1 Dec): our native modules must use Expo 57's module plugin (it applies pika).
for (const mod of ['exi-calls', 'exi-media', 'exi-wake']) {
  const g = read(`modules/${mod}/android/build.gradle`)
  assert.ok(g.includes("id 'expo-module-gradle-plugin'"), `${mod}: expo-module-gradle-plugin`)
  assert.ok(!g.includes('applyKotlinExpoModulesCorePlugin'), `${mod}: no legacy setup`)
}
ok('native modules built with the Expo 57 module plugin (no start-up crash)')


// ---- TC-254 (1 Dec, phone): Android's recogniser stops by itself after ~2–3 s of silence; Exi keeps listening
{
  const T = LISTEN_TIMING
  // Turn starts at 0; the engine reports 'no-speech' at 2.5 s (the iQOO case) → silent restart, not "didn't catch".
  const first = new ListenSession(0); first.started()
  assert.deepStrictEqual(first.error('no-speech', 2500), { kind: 'restart' })
  // An empty 'end' at 2.6 s behaves the same.
  const firstEnd = new ListenSession(0); firstEnd.started()
  assert.deepStrictEqual(firstEnd.end(2600), { kind: 'restart' })
  // The restarted run keeps the turn's start: the first-word wait still ends at 8 s, not 8 s after the restart.
  const second = new ListenSession(2850, 1, T, 0); second.started()
  assert.deepStrictEqual(second.tick(T.firstWordMs - 100), { kind: 'none' })
  assert.deepStrictEqual(second.tick(T.firstWordMs), { kind: 'stop' })
  // Stopped by us at 8 s → the engine's 'end' is the end of the turn ("didn't catch that"), no new restart.
  assert.deepStrictEqual(second.end(T.firstWordMs + 300), { kind: 'didntCatch' })
  // Speaking at 4 s in the restarted run is heard and answered normally.
  const talk = new ListenSession(2850, 1, T, 0); talk.started()
  talk.result('call neetha', true, 0.9, 4000)
  assert.deepStrictEqual(talk.tick(4000 + T.silenceMs), { kind: 'stop' })
  assert.deepStrictEqual(talk.end(4000 + T.silenceMs + 100), { kind: 'deliver', text: 'call neetha', confidence: 0.9 })
  // Tapping the mic to finish with nothing said never restarts.
  const tapped = new ListenSession(0); tapped.started(); tapped.requestStop(1000)
  assert.deepStrictEqual(tapped.end(1200), { kind: 'didntCatch' })
  // Never more than maxQuietRestarts quiet restarts in one turn.
  const many = new ListenSession(5000, T.maxQuietRestarts, T, 0); many.started()
  assert.deepStrictEqual(many.error('no-speech', 5500), { kind: 'didntCatch' })
  ok('TC-254: a quiet engine stop keeps listening until the 8 s first-word window is used up')
}

// ---- Phone, 1 Dec: a new group's row read "Unknown: Balaji Sir, Kavya, …"
{
  assert.strictEqual(groupSenderPrefix('Varun Kumar'), 'Varun: ')
  assert.strictEqual(groupSenderPrefix('+91 98765 43210'), '+91: ')
  assert.strictEqual(groupSenderPrefix(''), '')
  assert.strictEqual(groupSenderPrefix(null), '')
  assert.strictEqual(groupSenderPrefix('…'), '')
  // The chat list only asks for a sender name when there is another person's (not deleted) last message.
  const row = read('src/app/(tabs)/index.tsx')
  assert.ok(row.includes("const senderId = conv.kind === 'group' && last && !last.fromMe && !last.deleted ? last.senderId : null"))
  assert.ok(row.includes("senderId ? groupSenderPrefix(senderName) : ''"))
  ok('group rows never show "Unknown: " before the member line or a deleted message')
}

// ---- TC-384 / TC-308 / TC-310 / TC-312 (phone, 1 Dec): photos allowed, grids still said "Allow ExiWave to see your photos"
{
  const IMG = 'android.permission.READ_MEDIA_IMAGES', VID = 'android.permission.READ_MEDIA_VIDEO'
  const SEL = 'android.permission.READ_MEDIA_VISUAL_USER_SELECTED', AUD = 'android.permission.READ_MEDIA_AUDIO'
  // Only what the grid needs — never music & audio.
  assert.deepStrictEqual(androidGalleryPermissions(['photo', 'video'], 35), [IMG, VID])
  assert.deepStrictEqual(androidGalleryPermissions(['photo'], 35), [IMG])
  assert.deepStrictEqual(androidGalleryPermissions(['video'], 33), [VID])
  assert.deepStrictEqual(androidGalleryPermissions(['photo'], 31), ['android.permission.READ_EXTERNAL_STORAGE'])
  for (const sdk of [29, 33, 34, 35]) assert.ok(!androidGalleryPermissions(['photo', 'video'], sdk).includes(AUD))
  // The phone's case: photos + videos allowed, audio refused → full access.
  assert.deepStrictEqual(galleryPermissionFrom([IMG, VID], { [IMG]: true, [VID]: true, [AUD]: false }, 35), { granted: true, canAskAgain: true, accessPrivileges: 'all' })
  // "Allow limited access" on Android 14+.
  assert.deepStrictEqual(galleryPermissionFrom([IMG, VID], { [IMG]: false, [VID]: false, [SEL]: true }, 34), { granted: true, canAskAgain: true, accessPrivileges: 'limited' })
  // … but that permission means nothing before 14.
  assert.strictEqual(galleryPermissionFrom([IMG], { [IMG]: false, [SEL]: true }, 33).granted, false)
  // Refused, and Android won't ask again → the screen offers Settings.
  assert.deepStrictEqual(galleryPermissionFrom([IMG], { [IMG]: false }, 35, true), { granted: false, canAskAgain: false, accessPrivileges: 'none' })
  assert.strictEqual(galleryAccess(galleryPermissionFrom([IMG, VID], { [IMG]: true, [VID]: true }, 35)), 'all')
  assert.strictEqual(galleryAccess(galleryPermissionFrom([IMG], { [IMG]: false }, 35, true)), 'blocked')
  // Both grids use it (and no longer call expo-media-library's permission functions on Android).
  for (const f of ['src/features/status/StatusMediaPicker.tsx', 'src/features/wallpaper/InAppGallery.tsx']) {
    const src = read(f)
    assert.ok(src.includes('galleryPermission('), f)
    assert.ok(!/MediaLibrary\.(get|request)PermissionsAsync/.test(src), f)
  }
  ok('TC-384/308/310/312: gallery grids ask for photos/videos only and see "Allow all" / limited access')
}

// ---- Phone, 1 Dec: Ludo's label under the dice was cut off; TC-257 disappearing messages from Settings → Account
{
  const games = read('src/core/i18n/extra/r1123Games.ts')
  for (const k of ['rg.play.tapToRoll', 'rg.play.pickShort']) assert.strictEqual(games.split(`'${k}'`).length - 1, 4, k) // en, te, ta, hi
  const board = read('src/features/games/ludo/LudoBoard.tsx')
  assert.ok(board.includes("rg('rg.play.tapToRoll')") && board.includes("rg('rg.play.pickShort')"))
  assert.ok(/adjustsFontSizeToFit minimumFontScale=\{0\.7\}[^>]*width: 96/.test(board))
  // 2 Dec: Settings → Settings rows live in category pages (SettingsSections.tsx); the timer is under Chats & media.
  const settings = read('src/features/settings/SettingsSections.tsx')
  // 14 Dec (owner): only in Privacy now (it was repeated under Settings → Chats).
  assert.ok(read('src/features/privacy/privacyRows.tsx').includes("route: '/privacy/default-timer'"))
  ok('Ludo dice label fits its column; Settings → Account links to the default disappearing-message timer (TC-257)')
}

// ---- Phone, 1 Dec (evening): avatar initials, nameless people in New chat, duplicate phone-book rows
{
  assert.strictEqual(initials('gowthami (You)'), 'GO')       // was "G("
  assert.strictEqual(initials('Balaji Sir'), 'BS')
  assert.strictEqual(initials('Gnanesh😊'), 'GN')
  assert.strictEqual(initials('+91 81066 15254'), '91')      // was "+1"
  assert.strictEqual(initials('(You)'), '?')
  assert.strictEqual(initials(null), '?')
  // A contact with no name goes last in New chat (its name is looked up on screen), not first.
  const people = buildPeople({ entries: [], hits: {}, contacts: [{ userId: 'u1', name: '' }, { userId: 'u2', name: 'Balaji Sir' }, { userId: 'u3', name: 'Anu' }], myId: 'me' })
  assert.deepStrictEqual(people.on.map((p) => p.userId), ['u3', 'u2', 'u1'])
  assert.ok(read('src/app/new-chat.tsx').includes('useDisplayName(item.name.trim() ? null : item.userId)'))
  // The same person saved twice in the phone book is one row in the contact picker.
  const rows = buildPickerRows([
    { id: 'a', name: '+91 89781 98336', numbers: ['+918978198336'] },
    { id: 'b', name: '+91 89781 98336', numbers: ['+91 89781 98336'] },
    { id: 'c', name: 'Kavya', numbers: ['+916301555692'] },
    { id: 'd', name: 'Kavya Evolve', numbers: ['+916301555692'] },
  ] as never, (r) => r.replace(/\s/g, ''), () => null)
  assert.deepStrictEqual(rows.others.map((r) => r.id), ['a', 'c', 'd'])
  ok('initials ignore "(You)" and symbols; nameless New chat rows go last; duplicate phone-book rows merged')
}

// ---- Enhancement 1 Dec (seen on the phone): chat Camera and Video opened the phone's camera app
{
  const chat = read('src/app/chat/[id].tsx')
  assert.ok(chat.includes("if (fromCamera) { setCameraFor('image'); return }"))
  assert.ok(/function recordVideo\(\) \{\s+setAttachOpen\(false\)\s+setCameraFor\('video'\)/.test(chat))
  assert.ok(chat.includes('<InAppCamera visible={cameraFor !== null}'))
  assert.ok(!chat.includes("launchCameraAsync({ mediaTypes: ['videos']"))
  ok('chat Camera / Video use ExiWave\'s own camera; the shot goes to the normal send preview')
}

// ---- TC-356 (phone, 1 Dec): "On — one more step / Allow exact alarms" showed even with Alarms & reminders allowed
{
  assert.strictEqual(exactAlarmStepNeeded(35, true, true, false), false)
  assert.strictEqual(exactAlarmStepNeeded(35, true, false, true), true)
  assert.strictEqual(exactAlarmStepNeeded(30, true, false, false), false)
  assert.strictEqual(exactAlarmStepNeeded(33, false, false, false), true)
  assert.strictEqual(exactAlarmStepNeeded(33, false, false, true), false)
  const panel = read('src/features/exi/SetupPanel.tsx')
  assert.ok(panel.includes("cap.id === 'reminders' && cap.enabled && cap.setupIncomplete"))
  ok('Exi setup asks for exact alarms only when they are really not allowed')
}

// ---- Status tools row was ~1000 px tall when gallery access was missing
{
  const p = read('src/features/status/StatusMediaPicker.tsx')
  assert.ok(p.includes('flexGrow: 0, flexShrink: 0'))
  ok('status tools row keeps its own height')
}

// ---- Phone, 1 Dec evening: reopening a chat put people in the middle of it; they had to scroll down to reply
{
  const chat = read('src/app/chat/[id].tsx')
  assert.ok(!chat.includes('openingPosition(') && !chat.includes('rememberAnchor('), 'no "reopen where you were reading"')
  assert.ok(chat.includes('inverted'), 'inverted list: opens at the latest message')
  assert.ok(chat.includes('jumpTo(jumpParam)'), 'a link to one message (starred, reminder) still jumps to it')
  ok('a chat always opens at the latest message')
}

// ---- Phone, 1 Dec: a reminder gave two alerts (the phone's ringing alarm + the server's "A reminder is due.")
{
  const push = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/CallPush.kt')
  const alarm = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/ReminderAlarm.kt')
  assert.ok(push.includes('if (!handled && reminderRingsHere(remoteMessage.data)) return'))
  assert.ok(/type == "reminder.due" \|\| type == "reminder.alarm"/.test(push))
  assert.ok(alarm.includes('fun ringsHere(context: Context, reminderId: String)') && alarm.includes('val id = "exi:$reminderId"'))
  assert.ok(/putString\(id, e\.put\("fired", true\)[^\n]*\n\s+noteFired\(ctx, id\)/.test(alarm))
  ok('the server\'s reminder push is dropped when this phone rings that reminder itself')
}

// ---- Phone, 1 Dec: community About tab showed "Owner —" to the owner
{
  assert.strictEqual(ownerLabel({ ownerId: 'me', ownerName: '' }, 'OWNER', 'me', null, 'You'), 'You')
  assert.strictEqual(ownerLabel({ ownerId: null, ownerName: null }, 'OWNER', 'me', null, 'You'), 'You', 'older server without ownerId')
  assert.strictEqual(ownerLabel({ ownerId: 'u2', ownerName: 'Self Name' }, 'MEMBER', 'me', 'Kavya', 'You'), 'Kavya', 'the name saved on this phone')
  assert.strictEqual(ownerLabel({ ownerId: null, ownerName: 'Balaji' }, 'MEMBER', 'me', null, 'You'), 'Balaji')
  assert.strictEqual(ownerLabel({ ownerId: null, ownerName: '' }, 'MEMBER', 'me', null, 'You'), '—')
  ok('community owner line: "You" for the owner, a name for everyone else')
}

// ---- Phone, 1 Dec: community Members tab said "Couldn't load communities" (server without /members/page)
{
  const all = [
    { userId: 'a', displayName: 'zara', role: 'MEMBER' }, { userId: 'b', displayName: 'Balaji', role: 'OWNER' },
    { userId: 'c', displayName: 'kavya', role: 'ADMIN' }, { userId: 'd', displayName: 'Anil', role: 'MEMBER' }
  ]
  const p0 = pageMembersLocally(all, '', 0, 2)
  assert.deepStrictEqual(p0.items.map((m) => m.userId), ['b', 'c'], 'owner, admin first')
  assert.ok(p0.hasNext && p0.totalItems === 4 && p0.fullList)
  assert.deepStrictEqual(pageMembersLocally(all, '', 1, 2).items.map((m) => m.userId), ['d', 'a'])
  assert.deepStrictEqual(pageMembersLocally(all, 'KAV', 0, 30).items.map((m) => m.userId), ['c'])
  assert.ok(missingEndpoint(404) && missingEndpoint(405) && missingEndpoint(400) && !missingEndpoint(500) && !missingEndpoint(null))
  const screen = read('src/app/circle/[id].tsx')
  assert.ok(!/pages\.isError \? <Empty[^>]*cm\.loadFailed/.test(screen), 'tabs no longer say "Couldn\'t load communities"')
  ok('community members load on older servers too; tab errors are worded for the tab')
}

// ---- Phone, 1 Dec: Games → Recent matches said "You won! · Sudoku · Solo · Score 0" while Wins = 0
{
  assert.strictEqual(recentHeadline({ game: 'SUDOKU', rank: 1, myScore: 0, solo: true }), 'finished')
  assert.strictEqual(showRecentScore({ game: 'SUDOKU', myScore: 0, solo: true }), false)
  assert.strictEqual(showRecentScore({ game: 'SUDOKU', myScore: 120, solo: true }), true)
  assert.strictEqual(recentHeadline({ game: 'LUDO', rank: 1, myScore: 4, solo: false }), 'won')
  assert.strictEqual(recentHeadline({ game: 'LUDO', rank: 3, myScore: 1, solo: false }), 'place')
  assert.strictEqual(recentHeadline({ game: 'CHESS', rank: 1, myScore: 0, solo: false }), 'draw')
  assert.strictEqual(showRecentScore({ game: 'CHESS', myScore: 1, solo: false }), false)
  ok('a solo game reads "Finished", not "You won!", and hides a score of 0')
}

// ---- Phone, 1 Dec: shopping lists — "+" needed two taps with the keyboard up, "Add an item" hid behind the
// keyboard, and a list could never be renamed or deleted
{
  const index = read('src/app/lists/index.tsx')
  assert.ok((index.match(/keyboardShouldPersistTaps="handled"/g) ?? []).length >= 2)
  const detail = read('src/app/lists/[id].tsx')
  assert.ok(detail.includes('useKeyboardInset(kbRef)') && detail.includes('paddingBottom: kb.inset'))
  assert.ok(detail.includes('listsApi.remove(id!)') && detail.includes('listsApi.rename(id!, name)'))
  assert.ok(detail.includes("list.ownerId === myId"), 'only the owner deletes')
  ok('shopping lists: one tap to create, item box above the keyboard, rename and delete')
}

// ==== Phone walk-through, 2 Dec ====
{
  // Message long-press menu: Delete sat under the navigation bar
  const chat = read('src/app/chat/[id].tsx')
  assert.ok(chat.includes('paddingBottom: 16 + insets.bottom'))
  assert.ok(/<\/ScrollView>\s*\{\/\* Always visible[^\n]*\*\/\}\s*\{canDelete && <SheetItem icon="trash-outline"/.test(chat), 'Delete pinned below the list')
  const h = actionListMaxHeight(842, 60)
  assert.ok(h >= 220 && h <= 470 && 842 - 60 - h > 300, `list leaves room (${h})`)
  ok('message menu: Delete always visible, above the navigation bar')

  // Edit opens the keyboard like Reply
  assert.ok(/onEdit=\{\(\) => \{ if \(sheetFor\) \{ setEditing\(sheetFor\);[^}]*setTimeout\(\(\) => inputRef\.current\?\.focus\(\), 60\)/.test(chat))
  ok('Edit opens the keyboard')

  // Newest message stays in view after a delete / edit / picture load while at the latest message
  assert.ok(chat.includes('onContentSizeChange={onListContentSize}') && chat.includes('onScrollBeginDrag={() => { dragging.current = true }}'))
  assert.ok(chat.includes('if (dragging.current) stayAtLatest.current = atLatest.current'))
  ok('chat stays at the latest message when bubbles change size')

  // Forward to Message yourself
  const t = forwardTargets({ myId: 'me', selfName: 'Message yourself', groups: [{ id: 'g', name: 'Team' }], contacts: [{ userId: 'u', blocked: false, name: 'Kavya' }, { userId: 'b', blocked: true, name: 'X' }, { userId: 'me', blocked: false, name: 'Me' }] })
  assert.deepStrictEqual(t.map((x) => x.id), ['me', 'g', 'u'])
  ok('Forward offers Message yourself first; no blocked contacts, no duplicate self')

  // Location: denied → button to ask again / open settings
  const rich = read('src/features/chat/RichAttachments.tsx')
  assert.ok(rich.includes('setDenied({ canAskAgain: perm.canAskAgain !== false })') && rich.includes('void Linking.openSettings()') && rich.includes('}, [attempt])'))
  ok('location sheet recovers after "Don\'t allow"')

  // Every switch has a spoken label (TalkBack)
  const bare = execSync("grep -rn '<Switch ' src/app src/features | grep -v accessibilityLabel || true", { encoding: 'utf8' }).trim()
  assert.strictEqual(bare, '', 'unlabelled switches:\n' + bare)
  ok('all switches have accessibility labels')

  // Storage: own chat name, "1 chat"
  const storage = read('src/app/settings/storage.tsx')
  assert.ok(storage.includes("if (u.peerId === myId) return selfChatLabel(") && storage.includes("usedByLabel(sum.chats"))
  ok('storage usage names your own chat and says "1 chat"')

  // Telugu: Sign out label not clipped; list dates on one line
  assert.ok(read('src/app/(tabs)/more.tsx').includes("weight=\"600\" style={{ flex: 1 }}>{tr('more.signOut')}"))
  assert.ok(read('src/app/(tabs)/index.tsx').includes('numberOfLines={1} style={{ flexShrink: 0 }}>{shortTime('))
  ok('Telugu: Sign out not clipped, chat-list dates on one line')

  // Translate / writing help errors in the app's language
  const ai = read('src/features/chat/aiHelp.tsx')
  assert.ok(ai.includes("setErr(par('par.ai.translateUnavailable'))") && ai.includes("setErr(par('par.ai.writeUnavailable'))"))
  ok('AI help errors shown in the app language')

  // Shop button has a label
  assert.ok(read('src/app/(tabs)/index.tsx').includes(`name="storefront-outline" label={biz('biz.find')}`))
  ok('shop button labelled')
}

// ---- 2 Dec: Notifications get their own Settings-tab entry; Settings → Settings drops the duplicates
{
  const nf = MORE_MENU.find((m) => m.id === 'notifications')
  assert.ok(nf && nf.route === '/settings/notifications', 'Notifications on the Settings tab')
  const settings = read('src/app/settings/index.tsx') + read('src/features/settings/SettingsSections.tsx')
  for (const gone of ["router.push('/settings/memory')", "router.push('/settings/devices')", "router.push('/settings/two-step'", "router.push('/privacy')", "router.push('/settings/notifications')", 'PREFS.map']) {
    assert.ok(!settings.includes(gone), 'removed from Settings → Settings: ' + gone)
  }
  assert.ok(settings.includes("https://www.exiwave.org/privacy.html"), 'the legal Privacy Policy link stays')
  // Still reachable: memory/devices/privacy from the tab, two-step from Privacy & contact control.
  assert.ok(MORE_MENU.some((m) => m.route === '/settings/memory') && MORE_MENU.some((m) => m.route === '/settings/devices') && MORE_MENU.some((m) => m.route === '/privacy'))
  assert.ok(read('src/features/privacy/privacyRows.tsx').includes("route: '/settings/two-step'"))
  // Per-type on/off now lives on each category page (Settings → Notifications → category), 2 Dec layout.
  const cat = read('src/app/settings/notification-category.tsx')
  assert.ok(cat.includes('notificationsApi.update({ [cat]: v })') && read('src/app/settings/notifications.tsx').includes('NOTIF_CATEGORIES.map'), 'per-type switches moved into Notifications')
  ok('Settings tab has Notifications; Settings → Settings no longer lists @exi memory, Devices & sessions, Privacy & contact control or two-step')
}

console.log(`r1201-qa348: ${n} groups passed`)
