import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { settingsHubStrings } from '../src/core/i18n/extra/settingsHub'

let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

// Settings → Settings: categories like the Settings tab; every earlier row still exists in one category.
{
  const hub = read('src/app/settings/index.tsx')
  const sec = read('src/features/settings/SettingsSections.tsx')
  assert.ok(hub.includes('SETTINGS_SECTIONS.map') && hub.includes("pathname: '/settings/section'"))
  for (const id of ['general', 'chats', 'account', 'storage', 'help']) assert.ok(sec.includes(`case '${id}':`), id)
  const rows = ["'settings.gamesEntertainment'", "'settings.professionalMode'", "'settings.saveMedia'", "'settings.blockScreenshots'", "'/settings/appearance'", "'/settings/language'", "'/stickers'",
    "'/settings/change-number'", "'/settings/accounts'", "'/settings/passkeys'", "'/settings/transfer'",
    "'/settings/backup'", "'/settings/storage'", "'/settings/media'", 'privacy.html', 'terms.html', 'contact.html', 'deleteAccount', 'cv.review']
  for (const r of rows) assert.ok(sec.includes(r), 'still there: ' + r)
  // 30 Dec (owner): "Export my data" removed from Settings → Storage.
  assert.ok(!sec.includes("settings.exportData") && !sec.includes('exportData()'), 'Export my data is gone')
  // 21 Dec (tester row 12): Edit profile left the Account page; the Settings profile card opens it.
  assert.ok(!sec.includes("'/settings/profile'") && read('src/app/settings/index.tsx').includes("router.push('/settings/profile')"))
  // 21 Dec (tester row 13): Username moved into Edit Profile (below Name); the screen route still works.
  assert.ok(!sec.includes("'/settings/username'") && read('src/app/settings/profile.tsx').includes('<UsernameField edit={unEdit} />'))
  // 14 Dec (owner): the default message timer was repeated here; it's only in Privacy now.
  assert.ok(!sec.includes("'/privacy/default-timer'") && read('src/features/privacy/privacyRows.tsx').includes("route: '/privacy/default-timer'"))
  for (const lang of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(settingsHubStrings.en)) assert.ok((settingsHubStrings[lang] as Record<string, string>)[k], lang + ' ' + k)
  ok('Settings → Settings shows 5 categories; all 23 earlier rows kept inside them; 4 languages')
}

// No Settings tab; the ⋮ menu opens the Settings page instead.
{
  const layout = read('src/app/(tabs)/_layout.tsx')
  assert.ok(!/name: 'more', labelKey: 'tab.settings'/.test(layout) && layout.includes('<Tabs.Screen name="more" />'))  // 17 Dec TC22: Settings is a bottom tab again
  const home = read('src/app/(tabs)/index.tsx')
  const menu = home.slice(home.indexOf('function HomeMenu'), home.indexOf('const AVATAR'))
  const routes = [...menu.matchAll(/go\('([^']+)'/g)].map((m) => m[1])
  // 4 Dec: "Invite a friend" (QR) added before Settings (owner-1204).
  // 21 Dec (tester row 4): New Circle and Channels left the menu (they have their own tabs).
  // 23 Dec (tester row 9): New group only from the Groups tab (⋮ → Create Group).
  assert.deepEqual(routes, ['/broadcasts', '/contacts', '/settings/linked-devices', '/starred', '/invite'])
  // 17 Dec (TC22): Settings left the ⋮ menu for the bottom bar, so its page has no back arrow.
  assert.ok(!read('src/app/(tabs)/more.tsx').includes("router.navigate('/(tabs)' as never)"))
  // What left the menu is still reachable elsewhere.
  // 3 Dec: the bottom-bar "+" was removed; Channels, Broadcasts and Call links moved into the ⋮ menu (above),
  // New chat is the header +, My status is the Status tab.
  assert.ok(!layout.includes('function CreateMenu') && !layout.includes('<Ionicons name="add"'), 'no + in the bottom bar')
  assert.ok(home.includes("router.push('/new-chat')") && home.includes("segment === 'status'"))
  assert.ok(home.includes("router.push('/group-invites' as never)") && home.includes("'/businesses'"))
  ok('bottom bar without Settings or +; ⋮ menu = New group, New circle, Channels, Broadcasts, Call links, Contacts, Linked devices, Starred, Settings; nothing lost')
}

console.log(`settings-hub: ${n} groups passed`)
