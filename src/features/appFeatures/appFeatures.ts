import { useQuery } from '@tanstack/react-query'
import { appFeaturesApi } from '../../modules/appFeatures'
import { queryClient } from '../../core/query'
import { businessesOn } from './appFeaturesModel'

export { businessesOn }

export const APP_FEATURES_KEY = ['app-features'] as const

export function useAppFeatures() {
  return useQuery({ queryKey: APP_FEATURES_KEY, queryFn: appFeaturesApi.get, staleTime: 5 * 60_000, refetchOnWindowFocus: true })
}

export function useBusinessesOn(): boolean {
  return businessesOn(useAppFeatures().data)
}

/** Outside React (e.g. the share-sheet handler): the last answer the app has. */
export function businessesOnNow(): boolean {
  return businessesOn(queryClient.getQueryData<Record<string, boolean>>(APP_FEATURES_KEY))
}
