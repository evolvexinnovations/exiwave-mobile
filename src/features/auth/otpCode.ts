/**
 * The sign-in code in an SMS. Prefers a run of exactly `length` digits next to a code word ("code", "OTP",
 * "కోడ్", "குறியீடு", "कोड"…), otherwise the first standalone run of exactly `length` digits. Dashed or
 * spaced codes ("123-456", "123 456") are joined. null when nothing fits.
 */
export function extractOtp(message: string | null | undefined, length = 6): string | null {
  if (!message) return null
  const text = message.replace(/(\d{3})[-\s](\d{3})(?!\d)/g, '$1$2')
  const exact = new RegExp(`(?<!\\d)\\d{${length}}(?!\\d)`, 'g')
  const all = text.match(exact) ?? []
  if (!all.length) return null
  const near = new RegExp(`(?:code|otp|pin|కోడ్|குறியீடு|कोड|ओटीपी)\\D{0,24}?((?<!\\d)\\d{${length}}(?!\\d))`, 'i').exec(text)
  return near?.[1] ?? all[0] ?? null
}
