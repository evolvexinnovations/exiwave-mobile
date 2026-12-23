import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { effectiveScheme, lockedColorStyle, featureColors } from '../src/ui/themeModel'

// 21 Dec 2026 (owner): "change my entire UI to this theme — no light mode, no system view, just this UI".
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

{
  for (const st of ['neon', 'classic', null, undefined] as const) for (const m of ['system', 'light', 'dark', null] as const) for (const sys of ['light', 'dark', null] as const)
    assert.strictEqual(effectiveScheme(st, m, sys), 'dark')
  assert.strictEqual(lockedColorStyle('classic'), 'neon')
  assert.strictEqual(lockedColorStyle(null), 'neon')
  assert.strictEqual(new Set(Object.values(featureColors('neon'))).size, 1)
  ok('always dark, always the black + purple style — an old saved "Classic" / "Light" / "System" is ignored')
}
{
  const theme = read('src/ui/theme.ts')
  assert.match(theme, /export function useTheme\(\): Theme \{\n  return THEME\n\}/)
  assert.match(theme, /const THEME: Theme = \{ dark: true, colors: neonDark,/)
  assert.ok(!/classicLight|classicDark|useColorScheme/.test(theme), 'no light palette and no phone light/dark reading left')
  assert.match(theme, /bg: '#000000'/)
  assert.match(theme, /glassBorder: 'rgba\(139,92,246,0\.42\)'/)
  ok('one palette: black canvas, indigo-black cards with a violet glow outline; the phone\'s light/dark is never read')
}
{
  const ap = read('src/app/settings/appearance.tsx')
  assert.ok(!/setThemeMode|setColorStyle|appearance\.light|appearance\.system|par\.ap\.classic/.test(ap), 'Themes screen has no Light / Dark / System / Classic choice')
  assert.match(ap, /wallpaper/)
  const hub = read('src/features/settings/SettingsSections.tsx')
  assert.ok(!/themeMode|colorStyle/.test(hub))
  const strings = read('src/core/i18n/strings.ts')
  assert.ok(!/Light, dark or system/.test(strings))
  assert.match(strings, /'more\.themes\.sub': 'ExiWave look · font size · chat wallpaper'/)
  ok('Themes shows only the look preview and the chat wallpaper; "Light, dark or system" is gone in all 4 languages')
}
{
  const layout = read('src/app/(tabs)/_layout.tsx')
  assert.match(layout, /const color = focused \? BRAND\.purple : t\.colors\.textMuted/)
  assert.match(layout, /focused && \{ backgroundColor: t\.colors\.accentSoft, borderWidth: 1, borderColor: t\.colors\.glassBorder, shadowColor: BRAND\.violet/)
  const comp = read('src/ui/components.tsx')
  assert.match(comp, /variant === 'gradient' \|\| \(variant === 'primary' && !color\)/)
  ok('bottom bar: selected tab in a glowing violet pill; main buttons are glowing gradient pills')
}
console.log(`\ntheme-1221: ${n} checks passed`)
