import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = (p: string) => readFileSync(p, 'utf8')
const home = read('src/app/(tabs)/index.tsx'), chat = read('src/app/chat/[id].tsx'), contact = read('src/app/contact/[id].tsx')
// Owner: verified business → blue tick in the list, header and contact info
assert.ok(home.includes('bizOf?.verified ? <VerifiedBadge size={BADGE_SIZE.list} />'), 'list')
assert.ok(chat.includes('business?.verified ? <VerifiedBadge size={BADGE_SIZE.header} />'), 'header')
assert.ok(contact.includes("t9('ci.verifiedBiz')") && contact.includes("t9('ci.bizAccount')"), 'contact labels')
// Row 60: branding is the footer, outside the scroll
const st = read('src/app/settings/index.tsx')
assert.ok(st.indexOf('<MadeInIndiaStrip') > st.indexOf('</ScrollView>'), 'footer')
// Row 61: compact chips
assert.ok(home.includes('paddingHorizontal: 12, minHeight: 32, borderRadius: 16'), 'compact chips')
// Row 62: no Add to Contacts / calls for a business
assert.ok(contact.includes("{unknown && !isSelf && !business && <Action icon=\"person-add\""), 'no add to contacts')
// Row 63: business menu has no game or wallpaper
assert.ok(chat.includes('gamesVisible && !business ?') && chat.includes("...(!business ? [{ icon: 'color-palette-outline' as const"), 'business menu')
console.log('tester-1229e ok')
