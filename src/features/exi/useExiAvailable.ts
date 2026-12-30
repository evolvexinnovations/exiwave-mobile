import { useQuery } from '@tanstack/react-query'
import { assistantApi } from '../../modules/assistant'
import { queryClient } from '../../core/query'
import { EXI_ALLOWANCE_KEY } from './useExiAllowance'
import { exiDenied, exiShown, type ExiAllowanceLike } from './exiAccessModel'

/** Whether this person has Exi (see exiAccessModel). Shares the allowance query with the usage line. */
export function useExiAvailable(): { shown: boolean; denied: boolean } {
  const q = useQuery({ queryKey: EXI_ALLOWANCE_KEY, queryFn: () => assistantApi.allowances(), staleTime: 5 * 60_000 })
  const d = q.data as ExiAllowanceLike
  return { shown: exiShown(d), denied: exiDenied(d) }
}

/** Outside React (Hey Exi service, panel openers): the last answer the app has. */
export function exiDeniedNow(): boolean {
  return exiDenied(queryClient.getQueryData(EXI_ALLOWANCE_KEY) as ExiAllowanceLike)
}
