/**
 * Group info: "Created on 12 Sep 2023, 10:24 AM" (tester row 104), in the phone's local time.
 * RN-free; tested in test/r1116-misc.test.ts. The server's GroupView already carries `createdAt`.
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "12 Sep 2023, 10:24 AM", or null for a missing / unreadable date. */
export function createdOnLabel(iso: string | number | Date | null | undefined): string | null {
  if (iso == null || iso === '') return null
  const d = iso instanceof Date ? iso : new Date(iso)
  const ms = d.getTime()
  if (!Number.isFinite(ms) || ms <= 0) return null
  const h = d.getHours()
  const h12 = h % 12 === 0 ? 12 : h % 12
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${h12}:${mm} ${h < 12 ? 'AM' : 'PM'}`
}
