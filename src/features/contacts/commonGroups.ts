import { useQuery } from '@tanstack/react-query'
import { apiGet } from '../../core/http/client'
import type { CommonGroup } from './contactInfoModel'

export type { CommonGroup }

/** GET /contacts/{userId}/common-groups — groups you and they are both in (server: CommonGroupsService). */
export function fetchCommonGroups(userId: string): Promise<CommonGroup[]> {
  return apiGet<{ groups: CommonGroup[] }>(`/contacts/${userId}/common-groups`).then((r) => r.groups ?? [])
}

/** Groups in common with this person (null while loading; [] on error or none). */
export function useCommonGroups(userId: string | null | undefined): { groups: CommonGroup[] | null; loading: boolean } {
  const q = useQuery({
    queryKey: ['common-groups', userId],
    queryFn: () => fetchCommonGroups(userId!),
    enabled: !!userId,
    staleTime: 5 * 60_000,
    retry: 1
  })
  return { groups: q.data ?? (q.isError ? [] : null), loading: q.isLoading }
}
