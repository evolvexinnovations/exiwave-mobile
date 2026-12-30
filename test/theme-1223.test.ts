import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { effectiveScheme, featureColors } from '../src/ui/themeModel'

// 23 Dec 2026 (owner): "we have to reimplement themes again, default is black and purple and if they want to
// change it their choice like before".
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

{
  assert.strictEqual(effectiveScheme('classic', 'light', 'dark'), 'light')
  assert.strictEqual(effectiveScheme('classic', 'dark', 'light'), 'dark')
  assert.strictEqual(effectiveScheme('classic', 'system', 'dark'), 'dark')
  assert.strictEqual(effectiveScheme('classic', 'system', 'light'), 'light')
  assert.strictEqual(effectiveScheme('classic', 'system', null), 'light')
  assert.strictEqual(effectiveScheme('neon', 'light', 'light'), 'dark')
  assert.notStrictEqual(featureColors('classic').calls, featureColors('classic').chats)
  ok('Classic follows Light / Dark / System; Black ignores it and stays dark')
}
{
  const prefs = read('src/core/prefs/appPrefs.ts')
  assert.match(prefs, /colorStyle: 'neon',/)
  assert.match(prefs, /themeMode: s\.themeMode, colorStyle: s\.colorStyle/)
  const theme = read('src/ui/theme.ts')
  assert.match(theme, /return useAppPrefs\(\(s\) => s\.colorStyle\) === 'classic' \? 'classic' : 'neon'/)
  assert.match(theme, /const classicLight: Palette/)
  assert.match(theme, /const classicDark: Palette/)
  assert.match(theme, /return isDark \? \(style === 'classic' \? CLASSIC_DARK : NEON\) : CLASSIC_LIGHT/)
  assert.match(theme, /useAppPrefs\.subscribe/)
  ok('default is Black + purple; the choice is saved on the phone and applies at once')
}
{
  const ap = read('src/app/settings/appearance.tsx')
  for (const k of ["par('par.ap.neon')", "par('par.ap.classic')", 'setStyle(o.key)', 'setMode(o.key)', "tr('appearance.light')", "tr('appearance.system')", "par('par.font.title')", "w('wallpaper.title')"]) assert.ok(ap.includes(k), k)
  assert.ok(ap.includes("useWallpaper(null, t.dark ? 'dark' : 'light')"))
  const hub = read('src/features/settings/SettingsSections.tsx')
  assert.ok(hub.includes("colorStyle === 'classic'"))
  const aurora = read('src/ui/Aurora.tsx')
  assert.ok(aurora.includes("if (style !== 'classic') return <View"))
  ok('Themes screen: Black / Classic, then Light / Dark / System for Classic, font size and wallpaper kept')
}
console.log(`\ntheme-1223: ${n} checks passed`)
