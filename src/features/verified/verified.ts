import { useQuery } from '@tanstack/react-query'
import { apiGet } from '../../core/http/client'
import { toVerifiedSet, isVerifiedIn } from './verifiedModel'

/**
 * 11 Dec: the blue verified badge. Which accounts are verified comes ONLY from the server
 * (GET /verified-accounts, written solely by a super admin - see AccountVerificationService); nothing on
 * the phone can grant it. Refreshed every few minutes and whenever the app comes to the foreground, so a
 * grant or revoke shows up without an app update.
 */
export const VERIFIED_QUERY_KEY = ['verified-accounts'] as const
const EMPTY: ReadonlySet<string> = new Set()

export function useVerifiedIds(): ReadonlySet<string> {
  const q = useQuery({
    queryKey: VERIFIED_QUERY_KEY,
    queryFn: async () => toVerifiedSet(await apiGet<{ ids: string[]; version: string }>('/verified-accounts')),
    staleTime: 2 * 60_000,
    refetchInterval: 5 * 60_000,
    gcTime: Infinity,
    retry: 1,
  })
  // 29 Dec (two-phone test: the firewall blocked the testers' IP): every badge on screen used to add its own
  // "came to the foreground" listener that restarted this request, so 50 rows × each return to the app = 50
  // requests (hundreds while the incoming-call screen flickered). Coming back to the app is now one refetch for
  // the whole app (focusManager in core/query.ts), and only once the list is older than staleTime.
  return q.data ?? EMPTY
}

export function useIsVerified(userId: string | null | undefined): boolean {
  return isVerifiedIn(useVerifiedIds(), userId)
}
