import { useQuery, useQueryClient } from '@tanstack/react-query'
import { assistantApi } from '../../modules/assistant'
import { exiUsageOf, type ExiUsage } from './exiAllowanceModel'
import { useT28 } from '../../core/i18n/extra/tester1228'

export const EXI_ALLOWANCE_KEY = ['exi', 'allowances'] as const

/** Today's Exi questions ("8/20 today" / "Daily limit reached"); refreshed after every answer via {@link useRefreshExiAllowance}. */
export function useExiUsage(enabled = true): { usage: ExiUsage; label: string | null } {
  const t28 = useT28()
  const q = useQuery({ queryKey: EXI_ALLOWANCE_KEY, queryFn: () => assistantApi.allowances(), enabled, staleTime: 30_000 })
  const usage = exiUsageOf(q.data?.questions)
  const label = usage.kind === 'count' ? t28('t28.exi.usage', { used: usage.used, limit: usage.limit })
    : usage.kind === 'reached' ? t28('t28.exi.reached', { limit: usage.limit }) : null
  return { usage, label }
}

export function useRefreshExiAllowance() {
  const qc = useQueryClient()
  return () => { void qc.invalidateQueries({ queryKey: EXI_ALLOWANCE_KEY }) }
}
