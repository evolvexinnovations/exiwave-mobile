/**
 * 28 Dec (owner's AI spec: "daily usage display such as 8/20 messages used" + "daily limit reached state"): what the
 * Exi screens show about today's questions. Pure: no React Native.
 */
export interface ExiQuestionAllowance { limit: number; used: number; remaining: number }

export type ExiUsage = { kind: 'none' } | { kind: 'count'; used: number; limit: number } | { kind: 'reached'; limit: number }

/** No limit (0) or not known yet → nothing shown; otherwise "8/20 today", or "limit reached" at the limit. */
export function exiUsageOf(a: ExiQuestionAllowance | null | undefined): ExiUsage {
  if (!a || !(a.limit > 0)) return { kind: 'none' }
  const used = Math.max(0, Math.min(a.limit, a.used))
  if (used >= a.limit) return { kind: 'reached', limit: a.limit }
  return { kind: 'count', used, limit: a.limit }
}
