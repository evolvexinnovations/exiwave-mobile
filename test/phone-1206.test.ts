import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { bubbleCardWidth } from '../src/features/chat/cardSize'
import { reactorName } from '../src/features/chat/r1116Model'
import { selectMenuItems } from '../src/features/home/chatSelectModel'

// 6 Dec phone run: defects found on the device (iQOO, Android 15) and their fixes.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

{
  // YouTube / Instagram cards: the bubble ended at the card's picture and the card footer + message text spilled
  // onto the next message (UI tree: bubble 994–1536, text 1536–1733). The card now has a real width.
  assert.strictEqual(bubbleCardWidth(392), 277)          // 392 dp phone
  assert.strictEqual(bubbleCardWidth(240), 220)          // tiny screens keep the old minimum
  assert.strictEqual(bubbleCardWidth(900), 340)          // tablets don't get a giant card
  for (const f of ['src/features/chat/YouTubeCard.tsx', 'src/features/chat/InstagramCard.tsx']) {
    const s = read(f)
    assert.ok(!/aspectRatio/.test(s.split('function ')[1] ?? s), f + ' card must not size by aspectRatio')
    assert.match(s, /const cardW = bubbleCardWidth\(useWindowDimensions\(\)\.width\)/)
    assert.match(s, /width: cardW, height: Math\.round\(cardW \* (9 \/ 16|3 \/ 4)\)/)
  }
  ok('YouTube / Instagram cards have a fixed width and picture height, so the bubble holds the footer and text')
}

{
  // Chats selected → ⋮ was a system dialog with all-caps buttons; now the app's own menu.
  assert.deepStrictEqual(selectMenuItems({ count: 1, blockable: 1 }), ['read', 'favourite', 'block', 'more'])
  assert.deepStrictEqual(selectMenuItems({ count: 1, blockable: 0 }), ['read', 'favourite', 'more'])        // a group: no Block
  assert.deepStrictEqual(selectMenuItems({ count: 3, blockable: 2 }), ['read', 'favourite', 'block'])       // several: no "More options"
  const bar = read('src/features/home/ChatSelectBar.tsx')
  assert.match(bar, /<Modal visible=\{menuOpen\} transparent/)
  assert.ok(!/Alert\.alert\(r5\('r5\.sel\.count'/.test(bar), 'no system dialog for the ⋮ menu')
  assert.match(bar, /Alert\.alert\(r5\('r5\.sel\.block', \{ n: ids\.length \}\) \+ '\?'/)   // Block still asks first
  ok('selected chats ⋮: in-app menu (Mark as read, Favourite, Block for direct chats, More options for one); Block still asks')
}

{
  // Reactions sheet (owner, 6 Dec): tapping the reactions under a message listed "ExiWave user" instead of who reacted,
  // in groups and 1:1 chats, because the sheet only read names already cached. Each row now looks the person up.
  assert.strictEqual(reactorName('Ravi', 'ExiWave user'), 'Ravi')                 // looked-up name wins
  assert.strictEqual(reactorName('+91 98765 43210', 'Ravi'), '+91 98765 43210')   // same rule as message senders
  assert.strictEqual(reactorName('…', 'Ravi'), 'Ravi')                            // still loading → chat's name
  assert.strictEqual(reactorName('ExiWave user', '~ Ravi'), '~ Ravi')
  assert.strictEqual(reactorName('…', 'ExiWave user'), '…')                       // nothing better yet → loading mark
  assert.strictEqual(reactorName('ఎక్సీవేవ్ యూజర్', 'Ravi', ['…', 'ఎక్సీవేవ్ యూజర్']), 'Ravi') // translated placeholder
  const ui = read('src/features/chat/r1116Ui.tsx')
  assert.match(ui, /shown\.map\(\(x\) => <ReactorRow /)
  assert.match(ui, /function ReactorRow[\s\S]*useDisplayName\(row\.mine \? null : row\.userId\)/)
  assert.match(ui, /<PeerAvatar name=\{name\} id=\{row\.userId\}/)
  ok('reactions sheet looks up each person\'s name (saved name, address book, number) instead of "ExiWave user"')
}

console.log(`\nphone-1206: ${n} checks passed`)
