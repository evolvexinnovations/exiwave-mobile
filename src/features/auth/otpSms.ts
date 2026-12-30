import { Platform } from 'react-native'
import { ExiCalls } from '../../../modules/exi-calls'

import { extractOtp } from './otpCode'
export { extractOtp }

/** Android: waits for the next SMS (Android asks the person first) and returns its code, or null. */
export async function waitForSmsCode(length = 6): Promise<string | null> {
  if (Platform.OS !== 'android' || !ExiCalls.awaitSmsCode) return null
  try { return extractOtp(await ExiCalls.awaitSmsCode(), length) } catch { return null }
}
export function stopWaitingForSmsCode() {
  try { ExiCalls.cancelSmsCode?.() } catch { /* older native build */ }
}
