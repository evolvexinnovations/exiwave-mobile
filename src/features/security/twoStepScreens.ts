import type { U1222Key } from '../../core/i18n/extra/ui1222'

/**
 * 22 Dec (owner mockup): the two-step verification screens. idle (switch + Change PIN / Turn off) → the
 * "Turn off?" window → 'off' (enter PIN, Verify) → 'done'; or Forgot PIN? → 'recover' (your registered number,
 * Send OTP — or the code by recovery email) → 'otp' (enter the code, Verify) → 'done'. 'setup' / 'check' create,
 * change or test the PIN. 'email' → 'emailCode': add or change the recovery email (22 Dec).
 */
export type TwoStepMode = 'idle' | 'setup' | 'check' | 'off' | 'recover' | 'otp' | 'done' | 'email' | 'emailCode'

export function twoStepTitleKey(mode: TwoStepMode): U1222Key {
  return mode === 'off' ? 'u22.2sv.offTitle' : mode === 'recover' ? 'u22.2sv.verifyNumber' : mode === 'otp' || mode === 'emailCode' ? 'u22.2sv.enterOtp' : mode === 'email' ? 'u22.2sv.emailTitle' : 'u22.2sv.title'
}

/** Seconds until "Resend OTP" can be used (0 = now). */
export function resendLeft(sent: { at: number; resendAfterSeconds?: number } | null, now: number): number {
  if (!sent) return 0
  const after = sent.resendAfterSeconds ?? 30
  return Math.max(0, Math.ceil((sent.at + after * 1000 - now) / 1000))
}

/** The current time (kept out of the screen so rendering stays pure). */
export function clockNow(): number {
  return Date.now()
}
