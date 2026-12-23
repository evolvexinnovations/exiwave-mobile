import { useEffect } from 'react'
import { AppState } from 'react-native'
import { useQuery, useQueryClient } from '@tanstack/react-query'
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
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: VERIFIED_QUERY_KEY,
    queryFn: async () => toVerifiedSet(await apiGet<{ ids: string[]; version: string }>('/verified-accounts')),
    staleTime: 2 * 60_000,
    refetchInterval: 5 * 60_000,
    gcTime: Infinity,
    retry: 1,
  })
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void qc.invalidateQueries({ queryKey: VERIFIED_QUERY_KEY }) })
    return () => sub.remove()
  }, [qc])
  return q.data ?? EMPTY
}

export function useIsVerified(userId: string | null | undefined): boolean {
  return isVerifiedIn(useVerifiedIds(), userId)
}
