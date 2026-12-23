import Constants from 'expo-constants'

/**
 * Environment config, from app.config.ts `extra` (set per build with EXPO_PUBLIC_* / EAS env).
 *
 * - apiBaseUrl: host of the ExiWave backend (ALB/CloudFront). Android emulator against a local
 *   backend: http://10.0.2.2:8080
 * - wsUrl: same host, STOMP endpoint `/ws` (wss:// in prod)
 * - wsOrigin: an origin in the backend's EXIWAVE_ALLOWED_ORIGINS allow-list. React Native's
 *   WebSocket sends an Origin header the backend checks at the handshake.
 */
type Extra = { apiBaseUrl?: string; wsUrl?: string; wsOrigin?: string; easProjectId?: string; inviteUrl?: string; googleAndroidClientId?: string; buildTime?: string }

const extra = (Constants.expoConfig?.extra ?? {}) as Extra
const apiBaseUrl = (extra.apiBaseUrl || 'http://10.0.2.2:8080').replace(/\/+$/, '')

export const APP_CONFIG = {
  apiBaseUrl,
  apiV1: `${apiBaseUrl}/api/v1`,
  wsUrl: extra.wsUrl || apiBaseUrl.replace(/^http/, 'ws') + '/ws',
  wsOrigin: extra.wsOrigin || 'http://localhost:5173',
  easProjectId: extra.easProjectId || (Constants.expoConfig as any)?.extra?.eas?.projectId || '',
  appVersion: Constants.expoConfig?.version ?? '1.0.0',
  /** When this APK was built (UTC ISO), e.g. to check which build a tester has. */
  buildTime: extra.buildTime || '',
  inviteUrl: extra.inviteUrl || 'https://exiwave.org',
  /** Community-verification review happens on the web console (never in the app). */
  reviewUrl: 'https://web.exiwave.org/#/verification',
  /** Google OAuth Android client id for the Google Drive backup option ('' = option not configured). */
  googleAndroidClientId: extra.googleAndroidClientId || ''
}

/** Product switches. Video calling (1:1 and group) is on. */
export const FEATURES = { videoCalls: true } as const

