/**
 * The Super Admin's switches as this phone last heard them (EXI-SIP). No network code here, so screens that
 * promise to send nothing (ExiScan) can still follow the switches. sipClient refreshes it.
 */
export type ClientPolicy = {
  maxChatsPerForward: number; fingerprints: boolean; urlCheck: boolean; urlWarnSuspicious: boolean; urlBlockMalicious: boolean
  sensitiveInfoWarning: boolean; blockExecutables: boolean; scamPhraseWarning: boolean
  /** 4 Dec (pm): own switches for QR links, unknown-sender warnings and unsafe received files (absent on older servers = on). */
  qrCheck: boolean; unknownSenderWarning: boolean; unsafeFileWarning: boolean
}

const DEFAULT_POLICY: ClientPolicy = {
  maxChatsPerForward: 5, fingerprints: true, urlCheck: true, urlWarnSuspicious: true, urlBlockMalicious: false,
  sensitiveInfoWarning: true, blockExecutables: true, scamPhraseWarning: true,
  qrCheck: true, unknownSenderWarning: true, unsafeFileWarning: true,
}

let current: { at: number; v: ClientPolicy } | null = null

export function cachedPolicy(): ClientPolicy { return current?.v ?? DEFAULT_POLICY }
export function cachedPolicyEntry(): { at: number; v: ClientPolicy } | null { return current }
export function setCachedPolicy(v: Partial<ClientPolicy>): ClientPolicy {
  current = { at: Date.now(), v: { ...DEFAULT_POLICY, ...v } }
  return current.v
}
export function resetCachedPolicy(): void { current = null }
