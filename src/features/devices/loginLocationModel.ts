/** Asked once per sign-in (each sign-in is a new device session id). */
export const loginLocationKey = (deviceId: string) => `exiwave.loginLocation.asked.${deviceId}`

/** Round to ~11 m; the app never sends more precision than a sign-in record needs. */
export function roundCoord(v: number): number {
  return Math.round(v * 1e4) / 1e4
}

export function validFix(lat: unknown, lng: unknown): boolean {
  return typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
}

/** One line for Login activity: "Hyderabad, Telangana, IN · 49.207.x.x". */
export function placeLine(e: { city: string | null; region: string | null; country: string | null; ip: string | null }): string {
  const place = [e.city, e.region, e.country].filter((x) => !!x && x.trim()).join(', ')
  return [place, e.ip].filter(Boolean).join(' · ')
}
