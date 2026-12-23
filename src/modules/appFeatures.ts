import { apiGet } from '../core/http/client'

/** 13 Dec: app-wide switches a super admin sets in Admin Console → ExiWave App → Feature switches. */
export const appFeaturesApi = {
  get: () => apiGet<Record<string, boolean>>('/app/features')
}
