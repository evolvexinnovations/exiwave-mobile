/**
 * Version shown to people and testers: "ExiWave 1.1.0 · Updated 16 Nov 2026, 3:43 PM".
 * The build time is stamped into the app when the APK is built (app.config.ts → extra.buildTime), and
 * Android's own "version" (App info) carries the same date, so a tester can always say which build
 * they have. Pure: unit-tested in test/version.test.ts.
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "16 Nov 2026, 3:43 PM" in the phone's local time ('' if unknown). */
export function updatedLabel(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const h = d.getHours(), m = d.getMinutes()
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${h12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

/** "1.1.0" from a version name like "1.1.0 (2026-11-16 15:43)". */
export function baseVersion(versionName: string | null | undefined): string {
  return (versionName ?? '').split(' ')[0] || '1.0.0'
}

/** Full line for Settings / sign-in screen. */
export function versionLine(versionName: string | null | undefined, buildTime: string | null | undefined, updatedWord = 'Updated'): string {
  const v = `ExiWave ${baseVersion(versionName)}`
  const u = updatedLabel(buildTime)
  return u ? `${v} · ${updatedWord} ${u}` : v
}
