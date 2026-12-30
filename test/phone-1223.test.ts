import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'

// 23 Dec phone test (vivo, ExiWave 1.1.20) — fixes for what was found.
const root = path.join(__dirname, '..')
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8')
const home = read('src/app/(tabs)/index.tsx')

// 1. The Unread chip counted group messages on the Chats tab (which no longer lists groups).
assert.ok(home.includes("const chipUnread = useMemo(() => allConversations.filter((c) => showsInSegment(c.kind, segment, 'All', false)"))
assert.ok(home.includes("{f === 'Unread' && chipUnread > 0 &&") && !home.includes('unreadChats'))
// 2. "Unknown" (unsaved numbers) isn't offered on the Groups tab.
// 28 Dec (owner's mockup): Unknown is in the Lists ▾ menu, still not on the Groups tab.
assert.ok(home.includes("...(segment !== 'groups' ? [{ icon: 'help-circle-outline' as const, label: t28h('t28.chip.unknown')"))
// 3. Create Group button clear of the floating buttons — 23 Dec (tester row 7): the button is gone (⋮ → Create Group).
assert.ok(!home.includes("lk('lk.gr.create')"))
// 4. Own notes chat / groups: no "X keeps their own" line.
assert.ok(read('src/features/wallpaper/SetChatWallpaper.tsx').includes("share ? u('u22.wp.infoMe', { name }) : u('u22.wp.infoMeOnly')"))
// 5. Full-screen sheets on Android leave room for the status bar (New circle header was under the clock).
const sheet = read('src/ui/SheetModal.tsx')
assert.ok(sheet.includes("Platform.OS === 'android' && props.presentationStyle === 'pageSheet' && !props.transparent") && sheet.includes('paddingTop: insets.top'))
const sheets = execSync('grep -rl \'presentationStyle="pageSheet"\' src --include=*.tsx', { cwd: root }).toString().trim().split('\n')
for (const f of sheets) {
  const s = read(f)
  const own = s.includes('useSheetInsets') || s.includes('SHEET_MODAL_PROPS') // games sheets pad themselves
  assert.ok(own || /import \{ Modal \} from '[./]*\/?ui\/SheetModal'|from '\.\/SheetModal'/.test(s), `${f} uses SheetModal`)
}
assert.ok(read('src/features/communities/CommunityUi.tsx').includes("SheetModal'"), 'New circle form')
console.log(`phone-1223: ok (${sheets.length} sheets checked)`)
