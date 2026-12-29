import { QueryClient, onlineManager, focusManager } from '@tanstack/react-query'
import { AppState, Platform } from 'react-native'
import { ApiError } from '../shared/errors'
import { isOfflineNow, onConnectivityChange } from './network/connectivity'

// React Query follows the one connectivity manager (TC-09): when the connection comes back, every screen's
// stale or failed data refetches on its own (refetchOnReconnect) — no pull-to-refresh, no restart.
onlineManager.setEventListener((setOnline) => onConnectivityChange((s) => setOnline(s === 'online')))

// 29 Dec (two-phone test: a missed call didn't show in the chat until Calls was opened): React Native has no
// window focus, so coming back to ExiWave never refreshed stale data. Coming to the foreground now counts as focus.
focusManager.setEventListener((setFocused) => {
  if (Platform.OS === 'web') return undefined
  const sub = AppState.addEventListener('change', (s) => setFocused(s === 'active'))
  return () => sub.remove()
})

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Requests still run while offline and fail at once with "No internet connection" (no endless
      // spinner waiting for the network); they are not paused, so screens never hang in "loading".
      networkMode: 'always',
      retry: (count, error) => {
        // Don't retry client errors; retry server/network a couple of times — but not while offline,
        // where it would only repeat the same failure (the reconnect refetch takes over).
        if (error instanceof ApiError && ['UNAUTHENTICATED', 'FORBIDDEN', 'NOT_FOUND', 'VALIDATION', 'COMMUNICATION_NOT_ALLOWED'].includes(error.kind)) return false
        if (error instanceof ApiError && error.kind === 'NETWORK' && isOfflineNow()) return false
        return count < 2
      }
    },
    mutations: { retry: false, networkMode: 'always' }
  }
})
