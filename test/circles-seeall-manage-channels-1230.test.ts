import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
// 30 Dec (owner): "remove see all button in circles"; "when i click on manage channel our channel should be displayed not all channels".
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const home = read('src/app/(tabs)/index.tsx'), ch = read('src/app/channels.tsx'), st = read('src/features/status/StatusList.tsx')
assert.ok(!home.includes("router.push('/circles' as Href)} hitSlop={8} accessibilityRole=\"button\"><Row gap={2}><Txt weight=\"700\" color={BRAND.purple}>{lk('lk.seeAll')}"), 'no See all on Circles')
assert.ok(st.includes("router.push('/channels?owned=1' as never)"), 'Manage Channels opens your channels')
assert.ok(ch.includes("useState<Tab>(ownedOnly ? 'mine' : prefs.view)"), 'Manage Channels opens on My Channels')
// "also implement my channels in channels": a My Channels tab between Following and Find channels.
assert.ok(ch.includes("(['following', 'mine', 'find'] as const)") && ch.includes("k === 'mine' ? t9('st.myChannels')"), 'My Channels tab')
assert.ok(ch.includes("tab === 'mine' ? myOwn") && ch.includes('const myOwn = useMemo(() => ownedChannels(mine.data ?? [])'), 'only channels you own or run')
console.log('ok circles See all gone, Manage Channels shows yours (5 checks)')
