import { useQuery } from '@tanstack/react-query'
import { businessApi, type BusinessEntry } from '../../modules/business'
import { ApiError } from '../../shared/errors'

/**
 * The business behind a direct chat, or null for a person. Cached for 30 minutes; a "not a business" answer is
 * cached too, so a person's chat asks at most once per half hour.
 */
export function useBusinessOf(userId: string | null | undefined): BusinessEntry | null {
  const q = useQuery({
    queryKey: ['business-of', userId],
    queryFn: async () => {
      try { return await businessApi.byUser(userId as string) } catch (e) {
        if (e instanceof ApiError && e.kind === 'NOT_FOUND') return null
        throw e
      }
    },
    enabled: !!userId,
    staleTime: 30 * 60_000,
    retry: 1
  })
  return q.data ?? null
}
