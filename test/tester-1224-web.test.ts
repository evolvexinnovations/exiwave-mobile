// 24 Dec (tester row 2): ExiWave Web can ask the phone to send the chat history again.
import './setup'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const src = readFileSync('src/features/chat/historySync.ts', 'utf8')
assert.ok(src.includes("export function handleHistoryRequest("), 'handler exists')
assert.ok(src.includes("frame.type !== 'history-sync.request'"), 'only that frame')
assert.ok(src.includes('/^[0-9a-f-]{36}$/i.test(id)) void startHistorySync(id)'), 'checks the device id, then seals to that device only')
const svc = readFileSync('src/core/AppServices.tsx', 'utf8')
assert.ok(svc.includes('if (handleHistoryRequest(frame as never)) return'), 'wired into the realtime listener')
console.log('tester-1224-web: ok')

// 24 Dec (owner): Channels categories in 2 lines of 3; no Shop button in the Businesses list.
const ch = readFileSync('src/app/channels.tsx', 'utf8')
assert.ok(ch.includes('[CATEGORIES.slice(0, 3), CATEGORIES.slice(3, 6)].map(') && !ch.includes("width: '31.5%'"), 'categories in 2 lines of 3')
const bz = readFileSync('src/app/businesses.tsx', 'utf8')
assert.ok(!bz.includes("biz('biz.shop')") && !bz.includes("pathname: '/shop/[handle]'"), 'no Shop button in the list')
console.log('tester-1224 owner: ok')

// 24 Dec (crash 1.1.24 ×2, "addViewAt: failed to insert view … at index 1 … The specified child already has a parent"):
// an unstyled <View> is flattened away by the new renderer; a child that appears later (the GIF badge on Edit profile)
// then crashed Android. Such wrappers must be real views, and the GIF badge is always mounted.
const prof = readFileSync('src/app/settings/profile.tsx', 'utf8')
assert.ok(prof.includes('<View collapsable={false}>\n            <Pressable onPress={() => (hasPhoto ?'), 'photo wrapper stays a real view')
assert.ok(!prof.includes('{hasPhoto && me.data?.avatarAnimated && ('), 'GIF badge no longer inserted later')
assert.ok(prof.includes("opacity: hasPhoto && me.data?.avatarAnimated ? 1 : 0"), 'badge hidden, not removed')
const files: string[] = []
const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.tsx')) files.push(p) } }
walk('src')
const risky: string[] = []
for (const f of files) {
  const L = readFileSync(f, 'utf8').split('\n')
  L.forEach((l, i) => {
    if (!/<View>\s*$/.test(l) && !/<View>\{/.test(l)) return
    const ind = l.length - l.trimStart().length
    for (let j = i + 1; j < Math.min(i + 40, L.length); j++) {
      const t = L[j]
      if (t.trim().startsWith('</View>') && t.length - t.trimStart().length <= ind) break
      if (/\{[^}]*&&\s*[(<]/.test(t) || /\?\s*</.test(t)) { risky.push(`${f}:${i + 1}`); break }
    }
  })
}
assert.deepEqual(risky, [], `unstyled <View> with children that come and go (add collapsable={false}): ${risky.join(', ')}`)
console.log('tester-1224 crash guard: ok')

// 24 Dec (owner: Quiet hours / DND Save still crashed): a view whose only "real" style is an opacity that flips to 1
// gets flattened away at 1 and its children move — the renderer crash again. Such views must be collapsable={false}.
const qh = readFileSync('src/app/privacy/quiet-hours.tsx', 'utf8')
assert.ok(qh.includes("<View collapsable={false} style={{ marginTop: 12, gap: 8, opacity: quiet ? 1 : 0.4 }}"), 'quiet-hours time rows stay a real view')
assert.ok(qh.includes('useState(() => p?.quietHoursEnabled ?? false)') && qh.includes('const hydrated = useRef(!!p)'), 'starts from the saved policy')
const flips: string[] = []
for (const f of files) {
  const s = readFileSync(f, 'utf8')
  for (const m of s.matchAll(/<View\b/g)) {
    let i = m.index! + 5, depth = 0
    for (; i < s.length; i++) { const c = s[i]; if (c === '{') depth++; else if (c === '}') depth--; else if (c === '>' && depth === 0) break }
    const tag = s.slice(m.index!, i)
    if (/opacity:\s*[^,}]*\?/.test(tag) && !tag.includes('collapsable') && !/backgroundColor|borderWidth|overflow|elevation|transform/.test(tag)) flips.push(`${f}:${s.slice(0, m.index!).split('\n').length}`)
  }
}
assert.deepEqual(flips, [], `views whose opacity flips need collapsable={false}: ${flips.join(', ')}`)
console.log('tester-1224 opacity guard: ok')

// 24 Dec (owner): Circles ⋮ has no Create; the "+" (and the empty-state tiles) open the form on the Home screen.
const home = readFileSync('src/app/(tabs)/index.tsx', 'utf8')
assert.ok(home.includes('<AddCircleFab bottom={t.spacing.lg} onPress={() => createCircle.open()} />'), '+ opens the form')
assert.ok(home.includes('onCreate={(kind) => createCircle.open(kind)}') && home.includes('{createCircle.form}'), 'empty-state tiles too')
assert.ok(!home.includes("pathname: '/circles', params: { create: '1'"), 'no detour through the Circles screen')
console.log('tester-1224 circles create: ok')

// 24 Dec (owner): any status (channel or contact) → no Photo/Video/Text/Voice row and no "Add status" button.
{
  const st = readFileSync('src/features/status/StatusList.tsx', 'utf8')
  assert.ok(st.includes("const anyStatus = groups.length > 0 || (channelFeed.data?.length ?? 0) > 0"), 'anyStatus counts channel updates too')
  assert.ok(st.includes("queryKey: ['channels', 'statusFeed']"), 'same query as ChannelUpdates')
  assert.equal((st.match(/\{quickRow\}/g) ?? []).length, 0, 'quick row is never shown unconditionally')
  assert.equal((st.match(/\{!anyStatus && quickRow\}/g) ?? []).length, 2, 'both quick rows hide when there is a status')
  assert.ok(st.includes("{!anyStatus && <View style={{ alignItems: 'center', marginTop: 2 }}><Button title={lk('lk.st.add')}"), 'Add status hides when there is a status')
  console.log('ok status hides add/quick buttons when any status')
}
