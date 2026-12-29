/**
 * The error vocabulary shared with the backend (com.exiwave.common.error.ErrorCode). Each failed
 * call resolves to one kind; the kind, not the HTTP status, decides the sentence a user reads.
 */
import { tNow } from '../core/i18n'
import { netNow } from '../core/i18n/extra/net1130'
import { isOfflineNow } from '../core/network/connectivity'
import { networkFailureKind, isServerUnavailable } from '../core/network/connectivityModel'

export type ErrorKind =
  | 'UNAUTHENTICATED' | 'FORBIDDEN' | 'NOT_FOUND' | 'VALIDATION'
  | 'CONFLICT' | 'RATE_LIMITED' | 'COMMUNICATION_NOT_ALLOWED' | 'SERVER' | 'NETWORK'

const CODE_TO_KIND: Readonly<Record<string, ErrorKind>> = {
  UNAUTHENTICATED: 'UNAUTHENTICATED', SESSION_EXPIRED: 'UNAUTHENTICATED', INVALID_TOKEN: 'UNAUTHENTICATED',
  SESSION_REVOKED: 'UNAUTHENTICATED', ACCOUNT_TERMINATED: 'UNAUTHENTICATED',
  ACCOUNT_SUSPENDED: 'FORBIDDEN', FORBIDDEN: 'FORBIDDEN', PERMISSION_DENIED: 'FORBIDDEN',
  CONFIRMATION_REQUIRED: 'FORBIDDEN', COUNTRY_NOT_AVAILABLE: 'FORBIDDEN', FEATURE_DISABLED: 'FORBIDDEN',
  COMMUNICATION_NOT_ALLOWED: 'COMMUNICATION_NOT_ALLOWED',
  NOT_FOUND: 'NOT_FOUND', RESOURCE_NOT_FOUND: 'NOT_FOUND', GONE: 'NOT_FOUND',
  BAD_REQUEST: 'VALIDATION', VALIDATION_FAILED: 'VALIDATION', BUSINESS_RULE_VIOLATION: 'VALIDATION',
  PAYLOAD_TOO_LARGE: 'VALIDATION', UNSUPPORTED_MEDIA_TYPE: 'VALIDATION',
  CONFLICT: 'CONFLICT', DUPLICATE_RESOURCE: 'CONFLICT', INVALID_STATE: 'CONFLICT',
  RATE_LIMITED: 'RATE_LIMITED', TOO_MANY_ATTEMPTS: 'RATE_LIMITED', QUOTA_EXCEEDED: 'RATE_LIMITED',
  DEPENDENCY_UNAVAILABLE: 'SERVER', INTERNAL_ERROR: 'SERVER'
}

export interface ApiErrorBody {
  success: false
  errorCode?: string
  message?: string
  reference?: string
  details?: Record<string, string>
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly kind: ErrorKind,
    readonly code: string | null,
    readonly status: number | null,
    readonly reference: string | null,
    readonly details?: Record<string, string>
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

const statusToKind = (status: number): ErrorKind => {
  if (status === 401) return 'UNAUTHENTICATED'
  if (status === 403) return 'FORBIDDEN'
  if (status === 404 || status === 410) return 'NOT_FOUND'
  if (status === 409) return 'CONFLICT'
  if (status === 429) return 'RATE_LIMITED'
  if (status === 400 || status === 413 || status === 415 || status === 422) return 'VALIDATION'
  return 'SERVER'
}

/** An error whose message is already written for the person (e.g. a translated sign-in message). */
export class UserFacingError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message)
    this.name = 'UserFacingError'
  }
}

/** Builds a typed ApiError from an axios-style error. */
export function toApiError(error: unknown): ApiError | UserFacingError {
  if (error instanceof ApiError || error instanceof UserFacingError) return error
  const e = error as { response?: { status?: number; data?: ApiErrorBody }; message?: string; code?: string; request?: unknown }
  if (!e?.response) {
    // No answer from the server at all. An axios failure (it has a request or an error code) is a network
    // problem: say which kind in plain words — never the raw exception (TC-09 E). Anything else (a bug in
    // our own code before the request was sent) keeps the general sentence.
    const network = !!e?.request || !!e?.code || (!!e?.message && /network|timeout|aborted/i.test(e.message))
    if (!network) return new ApiError(tNow('err.generic'), 'NETWORK', null, null, null)
    const kind = networkFailureKind(safeOffline(), e?.code, e?.message)
    return new ApiError(netNow(kind === 'offline' ? 'net.err.offline' : kind === 'timeout' ? 'net.err.timeout' : 'net.err.unreachable'),
      'NETWORK', null, null, null)
  }
  const status = e.response.status ?? 500
  const body = e.response.data
  const code = body?.errorCode ?? null
  // 29 Dec (two-phone test): a 403 with no ExiWave error code never came from our server — it is the AWS firewall's
  // rate limit in front of it. Treat it as "busy, try again" (retried on a timer), not as a permanent refusal.
  const kind = (code && CODE_TO_KIND[code]) || (status === 403 && !code ? 'RATE_LIMITED' : statusToKind(status))
  const trusted = kind !== 'SERVER' && kind !== 'NETWORK' && code != null
  const message = trusted && body?.message ? body.message : isServerUnavailable(status) && kind === 'SERVER' ? netNow('net.err.server') : defaultMessage(kind)
  return new ApiError(message, kind, code, status, body?.reference ?? null, body?.details)
}

function safeOffline(): boolean {
  try { return isOfflineNow() } catch { return false }
}

/** True when the failure is "no answer from the server" (offline, DNS, timeout, reset) — not a refusal. */
export function isNetworkFailure(error: unknown): boolean {
  return error instanceof ApiError && error.kind === 'NETWORK'
}

function defaultMessage(kind: ErrorKind): string {
  switch (kind) {
    case 'UNAUTHENTICATED': return tNow('err.unauthenticated')
    case 'FORBIDDEN': return tNow('err.forbidden')
    case 'COMMUNICATION_NOT_ALLOWED': return tNow('err.commNotAllowed')
    case 'NOT_FOUND': return tNow('err.notFound')
    case 'VALIDATION': return tNow('err.validation')
    case 'CONFLICT': return tNow('err.conflict')
    case 'RATE_LIMITED': return tNow('err.rateLimited')
    case 'NETWORK': return tNow('err.network')
    default: return tNow('err.generic')
  }
}

/**
 * 3 Dec (owner: "some fields are not valid"): the server's "Some fields are invalid." came without saying which.
 * Its `details` (field → reason) are now listed under it, at most five, in a stable order.
 */
export function validationLines(details: Record<string, string> | undefined): string[] {
  if (!details) return []
  return Object.keys(details).sort().slice(0, 5).map((k) => `• ${k}: ${String(details[k]).slice(0, 120)}`)
}

export function errorMessage(error: unknown, fallback?: string): string {
  if (error instanceof UserFacingError) return error.message
  if (error instanceof ApiError) {
    // A server-side failure carries a reference: show it so the exact request can be found in the logs.
    if (error.kind === 'SERVER' && error.reference) return `${error.message} (ref ${error.reference})`
    const lines = error.kind === 'VALIDATION' ? validationLines(error.details) : []
    return lines.length ? `${error.message}\n${lines.join('\n')}` : error.message
  }
  return fallback ?? tNow('err.generic')
}
