import * as SecureStore from 'expo-secure-store'
import * as AuthSession from 'expo-auth-session'
import * as WebBrowser from 'expo-web-browser'
import * as FS from 'expo-file-system/legacy'
import { File, Paths } from 'expo-file-system'
import { APP_CONFIG } from '../../core/config'
import type { BackupInfo } from '../../modules/backups'
import type { BackupTarget } from './targets'
import { tNow, fill } from '../../core/i18n'
import { UserFacingError } from '../../shared/errors'
import { bk15Now } from '../../core/i18n/extra/backup1215'

/**
 * Google Drive as a backup destination — WhatsApp-style. Backups go into Drive's hidden
 * app-data folder (`appDataFolder`): only ExiWave can see it, it doesn't clutter the user's Drive,
 * and the content is already encrypted on the phone before it gets here. Linking uses OAuth with
 * PKCE and an offline refresh token so scheduled/background backups keep working without
 * re-prompting. Requires a Google OAuth *Android* client ID configured for this build
 * (EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID); without it the option is shown as "not configured".
 */
WebBrowser.maybeCompleteAuthSession()

const SCOPE = 'https://www.googleapis.com/auth/drive.appdata'
const DISCOVERY = {
  authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenEndpoint: 'https://oauth2.googleapis.com/token',
  revocationEndpoint: 'https://oauth2.googleapis.com/revoke'
}
const API = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3'
const MANIFEST_NAME = 'exiwave-backup.exiwb'
const MEDIA_PREFIX = 'exiwave-media--'
const TOKENS_KEY = 'exiwave_gdrive_tokens'
const opts: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }

interface Tokens { accessToken: string; refreshToken: string | null; expiresAt: number; email?: string }

export function isGoogleDriveConfigured(): boolean { return !!APP_CONFIG.googleAndroidClientId }

/** Google's required redirect for Android clients: the client id reversed as a URL scheme. */
export function googleRedirectUri(): string {
  const id = APP_CONFIG.googleAndroidClientId
  const reversed = id.endsWith('.apps.googleusercontent.com') ? `com.googleusercontent.apps.${id.replace('.apps.googleusercontent.com', '')}` : id
  return AuthSession.makeRedirectUri({ native: `${reversed}:/oauth2redirect` })
}

async function loadTokens(): Promise<Tokens | null> {
  try { const raw = await SecureStore.getItemAsync(TOKENS_KEY, opts); return raw ? (JSON.parse(raw) as Tokens) : null } catch { return null }
}
async function saveTokens(t: Tokens): Promise<void> { await SecureStore.setItemAsync(TOKENS_KEY, JSON.stringify(t), opts) }

export async function isGoogleDriveLinked(): Promise<boolean> { return !!(await loadTokens())?.refreshToken }
export async function googleDriveAccount(): Promise<string | null> { return (await loadTokens())?.email ?? null }

/** Interactive: open Google sign-in and store an offline-capable token set. */
export async function linkGoogleDrive(): Promise<void> {
  const clientId = APP_CONFIG.googleAndroidClientId
  if (!clientId) throw new UserFacingError(tNow('backup.err.driveNotConfigured'))
  const redirectUri = googleRedirectUri()
  const request = new AuthSession.AuthRequest({
    // 15 Dec: ONE permission only. Asking for two (Drive + email) makes Google show a checkbox per permission,
    // and people leave the Drive one unticked (→ 403 on every backup). The account email comes from Drive itself.
    clientId, redirectUri, scopes: [SCOPE],
    responseType: AuthSession.ResponseType.Code, usePKCE: true,
    extraParams: { access_type: 'offline', prompt: 'consent' }
  })
  const result = await request.promptAsync(DISCOVERY)
  if (result.type !== 'success' || !result.params.code) throw new UserFacingError(tNow('backup.err.googleCancelled'))
  const tr = await AuthSession.exchangeCodeAsync(
    { clientId, code: result.params.code, redirectUri, extraParams: { code_verifier: request.codeVerifier ?? '' } }, DISCOVERY)
  // 15 Dec: Google's consent screen lets people untick the Drive permission (only email is then granted)
  // and every Drive call fails with 403. Catch it here, give the grant back, and say what to tick.
  if (!hasDriveScope(tr.scope ?? result.params.scope)) {
    try { await AuthSession.revokeAsync({ token: tr.refreshToken ?? tr.accessToken, clientId }, DISCOVERY) } catch { /* best effort */ }
    throw new UserFacingError(bk15Now('bk15.driveScope'))
  }
  let email: string | undefined
  try {
    const me = await fetch(`${API}/about?fields=user(emailAddress)`, { headers: { Authorization: `Bearer ${tr.accessToken}` } })
    if (me.ok) email = ((await me.json()) as { user?: { emailAddress?: string } }).user?.emailAddress
  } catch { /* optional */ }
  await saveTokens({ accessToken: tr.accessToken, refreshToken: tr.refreshToken ?? null, expiresAt: Date.now() + (tr.expiresIn ?? 3600) * 1000, email })
}

/** Drop this phone's Drive sign-in without revoking it (another account is signing in here). */
export async function forgetGoogleDriveLocally(): Promise<void> {
  try { await SecureStore.deleteItemAsync(TOKENS_KEY, opts) } catch { /* ignore */ }
}

export async function unlinkGoogleDrive(): Promise<void> {
  const t = await loadTokens()
  try { if (t?.refreshToken) await AuthSession.revokeAsync({ token: t.refreshToken, clientId: APP_CONFIG.googleAndroidClientId }, DISCOVERY) } catch { /* best effort */ }
  try { await SecureStore.deleteItemAsync(TOKENS_KEY, opts) } catch { /* ignore */ }
}

/** A valid access token, silently refreshed when expired (what makes background backups possible). */
async function accessToken(): Promise<string> {
  const t = await loadTokens()
  if (!t) throw new UserFacingError(tNow('backup.err.driveNotLinked'))
  if (Date.now() < t.expiresAt - 60_000) return t.accessToken
  if (!t.refreshToken) throw new UserFacingError(tNow('backup.err.driveExpired'))
  const r = await AuthSession.refreshAsync({ clientId: APP_CONFIG.googleAndroidClientId, refreshToken: t.refreshToken }, DISCOVERY)
  const next: Tokens = { ...t, accessToken: r.accessToken, refreshToken: r.refreshToken ?? t.refreshToken, expiresAt: Date.now() + (r.expiresIn ?? 3600) * 1000 }
  await saveTokens(next)
  return next.accessToken
}

/** True when the granted scopes include Drive's app-data folder (unknown = assume yes). */
export function hasDriveScope(granted: string | undefined | null): boolean {
  if (!granted) return true
  return granted.split(/[\s,]+/).includes(SCOPE)
}

/**
 * What a Drive error means for the person (15 Dec): 403 "insufficient scope" = the Drive permission wasn't
 * ticked; 403 "API not enabled" = the Google Cloud project hasn't turned the Drive API on. Anything else
 * keeps the generic "Google Drive error (status)".
 */
export function driveErrorMessage(status: number, body: string): string {
  if (status === 403 || status === 401) {
    if (/insufficient(Permissions|_?scope)|ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficient authentication scopes/i.test(body)) return bk15Now('bk15.driveScope')
    if (/accessNotConfigured|SERVICE_DISABLED|has not been used in project|is disabled/i.test(body)) return bk15Now('bk15.driveApiOff')
  }
  return fill(tNow('backup.err.driveError'), { status })
}

// ---------------------------------------------------------------- Drive REST helpers

type DriveFile = { id: string; name: string; size?: string; modifiedTime?: string }

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await accessToken()
  const res = await fetch(`${API}${path}`, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` } })
  if (!res.ok) {
    let body = ''
    try { body = await res.text() } catch { /* ignore */ }
    if (__DEV__ || res.status === 403) console.warn(`[drive] ${res.status} ${path.split('?')[0]}: ${body.slice(0, 300)}`)
    throw new UserFacingError(driveErrorMessage(res.status, body))
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T)
}

async function listAll(): Promise<DriveFile[]> {
  const out: DriveFile[] = []
  let pageToken: string | undefined
  do {
    const q = new URLSearchParams({ spaces: 'appDataFolder', fields: 'nextPageToken,files(id,name,size,modifiedTime)', pageSize: '1000', ...(pageToken ? { pageToken } : {}) })
    const page = await api<{ files: DriveFile[]; nextPageToken?: string }>(`/files?${q.toString()}`)
    out.push(...(page.files ?? []))
    pageToken = page.nextPageToken
  } while (pageToken)
  return out
}

async function findByName(name: string): Promise<DriveFile | null> {
  const q = new URLSearchParams({ spaces: 'appDataFolder', q: `name = '${name.replace(/'/g, "\\'")}'`, fields: 'files(id,name,size,modifiedTime)', pageSize: '1' })
  const r = await api<{ files: DriveFile[] }>(`/files?${q.toString()}`)
  return r.files?.[0] ?? null
}

/** Create-or-replace a file's bytes. Streams from a temp file so large media never sits in JS memory twice. */
async function putFile(name: string, bytes: Uint8Array): Promise<void> {
  let file = await findByName(name)
  if (!file) file = await api<DriveFile>('/files', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, parents: ['appDataFolder'] }) })
  const tmp = new File(Paths.cache, `gdrive-up-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  try {
    try { tmp.create() } catch { /* exists */ }
    tmp.write(bytes)
    const token = await accessToken()
    const res = await FS.uploadAsync(`${UPLOAD}/files/${file.id}?uploadType=media`, tmp.uri, {
      httpMethod: 'PATCH', uploadType: FS.FileSystemUploadType.BINARY_CONTENT,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' }
    })
    if (res.status < 200 || res.status >= 300) throw new Error(fill(tNow('backup.err.driveUpload'), { status: res.status }))
  } finally { try { if (tmp.exists) tmp.delete() } catch { /* ignore */ } }
}

async function getFile(id: string): Promise<Uint8Array> {
  const token = await accessToken()
  const tmp = new File(Paths.cache, `gdrive-dl-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  try {
    const res = await FS.downloadAsync(`${API}/files/${id}?alt=media`, tmp.uri, { headers: { Authorization: `Bearer ${token}` } })
    if (res.status < 200 || res.status >= 300) throw new Error(fill(tNow('backup.err.driveDownload'), { status: res.status }))
    return await new File(res.uri).bytes()
  } finally { try { if (tmp.exists) tmp.delete() } catch { /* ignore */ } }
}

// ---------------------------------------------------------------- the target

export const driveTarget: BackupTarget = {
  kind: 'drive',
  async info(): Promise<BackupInfo> {
    const files = await listAll()
    const manifest = files.find((f) => f.name === MANIFEST_NAME)
    const media = files.filter((f) => f.name.startsWith(MEDIA_PREFIX))
    return {
      exists: !!manifest,
      updatedAt: manifest?.modifiedTime ?? null,
      sizeBytes: Number(manifest?.size ?? 0),
      mediaCount: media.length,
      mediaBytes: media.reduce((n, f) => n + Number(f.size ?? 0), 0)
    }
  },
  uploadManifest: (bytes) => putFile(MANIFEST_NAME, bytes),
  async downloadManifest() {
    const f = await findByName(MANIFEST_NAME)
    if (!f) throw new UserFacingError(tNow('backup.err.noDriveBackup'))
    return getFile(f.id)
  },
  async remove() {
    for (const f of await listAll()) await api(`/files/${f.id}`, { method: 'DELETE' })
  },
  async mediaIds() {
    return (await listAll()).filter((f) => f.name.startsWith(MEDIA_PREFIX)).map((f) => f.name.slice(MEDIA_PREFIX.length))
  },
  uploadMedia: (id, bytes) => putFile(MEDIA_PREFIX + id, bytes),
  async downloadMedia(id) {
    const f = await findByName(MEDIA_PREFIX + id)
    if (!f) throw new UserFacingError(tNow('backup.err.mediaNotInDrive'))
    return getFile(f.id)
  }
}
