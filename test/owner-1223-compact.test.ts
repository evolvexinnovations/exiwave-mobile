import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'

// 23 Dec (owner): Channels, Status and Circles were much bigger than the rest of the app (Chats: 54 px photos,
// 18 pt names). They now use the same scale: no "display" titles, no 46-50 px pills, no 200 px pictures.
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
const ch = read('src/app/channels.tsx'), st = read('src/features/status/StatusList.tsx'), ci = read('src/features/communities/CommunityUi.tsx'), home = read('src/app/(tabs)/index.tsx')
assert.ok(!ch.includes('size="display"') && !st.includes('size="display"'), 'no display-size titles')
assert.ok(!/height: (4[6-9]|5\d)\b/.test(ch), 'channels: no tall pills / buttons / search')
assert.ok(ch.includes("size=\"xxl\" weight=\"800\" style={{ flex: 1, letterSpacing: -0.5 }} accessibilityRole=\"header\""), 'Channels title = Calls title')
// 23 Dec (tester row 4): smaller again.
// 30 Dec (owner): the empty-state picture was removed altogether.
assert.ok(!st.includes('EmptyOrbit') && !st.includes('width: 200, height: 200'), 'no big empty-state picture')
assert.ok(st.includes('size={60}><PeerAvatar') && st.includes('own size={50}'), 'story rings close to chat photo size')
assert.ok(!ci.includes('minHeight: 150') && !ci.includes('fontSize: 32'), 'slim Circles banner')
assert.ok(ci.includes('<CommunityAvatar circle={circle} size={54} round />') && !ci.includes('fontSize: 19'), 'circle rows like chat rows')
// (23 Dec later: the Circles tab's search row was dropped for the owner's mockup; "Your Circles (N)" header.)
assert.ok(home.includes("lk('lk.ci.yoursN', { n: circleRows.length })"))
console.log('owner-1223-compact: ok')
