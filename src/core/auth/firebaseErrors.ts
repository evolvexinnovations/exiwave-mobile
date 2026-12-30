/** Firebase phone-auth failures → messages for the person (pure: no native imports, so it can be tested). */
import { tNow } from '../i18n'
import { UserFacingError } from '../../shared/errors'

/** Firebase codes after which ExiWave's own SMS code should be used instead (Google throttled this phone). */
export const FIREBASE_FALLBACK_CODES = ['auth/too-many-requests', 'auth/quota-exceeded', 'auth/missing-client-identifier', 'auth/app-not-authorized'] as const
export function firebaseCode(e: unknown): string { return (e as { code?: string })?.code ?? '' }

/** The Firebase failure as an error whose (translated) message the screens show as is. */
export function firebaseError(e: unknown): UserFacingError {
  return new UserFacingError(firebaseErrorMessage(e), firebaseCode(e))
}

export function firebaseErrorMessage(e: unknown): string {
  const code = (e as { code?: string })?.code ?? ''
  switch (code) {
    case 'auth/invalid-phone-number': return tNow('auth.fb.invalidPhone')
    case 'auth/too-many-requests': return tNow('auth.fb.tooMany')
    case 'auth/invalid-verification-code': return tNow('auth.fb.wrongCode')
    case 'auth/session-expired':
    case 'auth/code-expired': return tNow('auth.fb.expired')
    case 'auth/quota-exceeded': return tNow('auth.fb.quota')
    case 'auth/network-request-failed': return tNow('auth.fb.network')
    case 'auth/missing-client-identifier':
    case 'auth/app-not-authorized': return tNow('auth.fb.notAuthorised')
    default: return e instanceof Error && e.message ? e.message.replace(/^\[.*?\]\s*/, '') : tNow('auth.verifyFailed')
  }
}
