import axios, { type AxiosRequestConfig, type AxiosInstance } from 'axios'
import { APP_CONFIG } from '../config'
import { useAuthStore } from '../auth/authStore'
import { toApiError } from '../../shared/errors'
import { reportNoAnswer, reportServerAnswered } from '../network/connectivity'

/**
 * The one HTTP client for /api/v1. Adds `Authorization: Bearer <jwt>` on every call, refreshes once
 * on a 401 and replays, and converts every failure into a typed {@link ApiError} (so screens switch
 * on `error.kind`, never on raw status). The backend's `{ success, message, data }` envelope is
 * unwrapped by {@link unwrap}.
 */
export const http: AxiosInstance = axios.create({
  baseURL: APP_CONFIG.apiV1,
  timeout: 30000,
  headers: { 'X-Client': 'mobile' }
})

// Lazily wired by the session module to avoid an import cycle.
let ensureFresh: () => Promise<void> = async () => {}
let refresh: () => Promise<'refreshed' | 'invalid' | 'unavailable'> = async () => 'unavailable'
export function wireHttpAuth(fns: { ensureFresh: typeof ensureFresh; refresh: typeof refresh }) {
  ensureFresh = fns.ensureFresh
  refresh = fns.refresh
}

http.interceptors.request.use(async (config) => {
  await ensureFresh()
  const { token } = useAuthStore.getState()
  if (token) config.headers.set('Authorization', `Bearer ${token}`)
  return config
})

http.interceptors.response.use(
  (res) => { reportServerAnswered(); return res },
  async (error) => {
    // Every call is evidence for the one connectivity manager: any answer = online, none = maybe offline.
    // (A request cancelled on purpose says nothing either way.)
    if (error?.response) reportServerAnswered()
    else if (error?.code !== 'ERR_CANCELED' && !axios.isCancel(error)) reportNoAnswer()
    const status = error?.response?.status
    const original = error?.config as (AxiosRequestConfig & { _retried?: boolean; _busyRetried?: boolean }) | undefined
    // 503 + Retry-After = the server is momentarily overloaded, not a bad request: wait and try once more.
    const retryAfter = Number(error?.response?.headers?.['retry-after'])
    if (status === 503 && retryAfter > 0 && original && !original._busyRetried) {
      original._busyRetried = true
      await new Promise((ok) => setTimeout(ok, Math.min(5, retryAfter) * 1000))
      return http(original)
    }
    if (status === 401 && original && !original._retried) {
      original._retried = true
      if ((await refresh()) === 'refreshed') {
        const { token } = useAuthStore.getState()
        original.headers = { ...(original.headers as object), Authorization: `Bearer ${token}` }
        return http(original)
      }
    }
    return Promise.reject(toApiError(error))
  }
)

/** Pulls `data` out of the backend envelope. */
export function unwrap<T>(body: { data: T } | T): T {
  if (body && typeof body === 'object') {
    if ('data' in (body as object)) return (body as { data: T }).data
    // The server drops null fields, so "no result" ({ data: null }) arrives as { success: true, message: "OK" }.
    // That envelope must read as null — returning it made e.g. "no group call" look like a call in progress.
    if ('success' in (body as object) && 'message' in (body as object)) return null as T
  }
  return body as T
}

/** GET → data. */
export async function apiGet<T>(path: string, config?: AxiosRequestConfig): Promise<T> {
  return unwrap((await http.get<{ data: T }>(path, config)).data)
}
export async function apiPost<T>(path: string, body?: unknown, config?: AxiosRequestConfig): Promise<T> {
  return unwrap((await http.post<{ data: T }>(path, body ?? {}, config)).data)
}
export async function apiPut<T>(path: string, body?: unknown, config?: AxiosRequestConfig): Promise<T> {
  return unwrap((await http.put<{ data: T }>(path, body ?? {}, config)).data)
}
export async function apiPatch<T>(path: string, body?: unknown, config?: AxiosRequestConfig): Promise<T> {
  return unwrap((await http.patch<{ data: T }>(path, body ?? {}, config)).data)
}
export async function apiDelete<T>(path: string, config?: AxiosRequestConfig): Promise<T> {
  return unwrap((await http.delete<{ data: T }>(path, config)).data)
}
