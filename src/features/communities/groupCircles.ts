import { useMemo } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { circlesApi } from '../../modules/circles'
import { groupCircleMap } from './groupCircleMap'

/**
 * 28 Dec (tester row 24 + owner's picture): which circle each of my groups belongs to, so the Groups tab can show
 * "Evolve X Innovations ›" above the group's name. From my circles' group lists (cached 5 min). groupId → circle.
 */
export function useGroupCircles(enabled: boolean): Map<string, { id: string; name: string }> {
  const mine = useQuery({ queryKey: ['circles', 'mine', 'ACTIVE'], queryFn: () => circlesApi.mine('ACTIVE'), staleTime: 5 * 60_000, enabled })
  const circles = (mine.data?.items ?? []).slice(0, 30)
  const lists = useQueries({
    queries: circles.map((c) => ({ queryKey: ['circle', c.id, 'groups'], queryFn: () => circlesApi.groups(c.id), staleTime: 5 * 60_000, enabled }))
  })
  const stamp = lists.map((l) => l.dataUpdatedAt).join(',')
  return useMemo(() => groupCircleMap(circles, lists.map((l) => l.data ?? [])), [mine.data, stamp]) // eslint-disable-line react-hooks/exhaustive-deps
}

export { groupCircleMap }
