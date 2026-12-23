/**
 * Friendly device names for Linked devices / Devices & sessions (pure, unit-tested in
 * test/r1116-settings.test.ts).
 *
 * - This phone registers itself as e.g. "Android phone (Pixel 7, Android 14)" or "iPhone 15 Pro (iOS 18.1)".
 * - A browser's user agent becomes "Chrome on Windows", "Safari on Mac", "Edge on Windows"… — the
 *   server should store that for linked web sessions (it currently stores the fixed "ExiWave Web");
 *   the same rules are given to the backend (see the report). If a raw user agent ever reaches the
 *   app as a name, it is turned into the friendly form here too.
 * - Old generic names ("ExiWave Web", "android device") fall back to a label for the platform.
 */

export type DevicePlatform = 'ANDROID' | 'IOS' | 'WEB' | 'OTHER' | string

export interface PhoneInfo {
  os: 'android' | 'ios' | string
  /** expo-device DeviceType: 1 phone, 2 tablet, 3 desktop, 4 TV, 0 unknown. */
  deviceType?: number | null
  modelName?: string | null
  manufacturer?: string | null
  brand?: string | null
  osVersion?: string | null
}

const MAX_NAME = 80

function cap(s: string): string {
  return s.length ? s[0].toUpperCase() + s.slice(1) : s
}

/** "Pixel 7", "Samsung SM-S911B" — the manufacturer is added only when the model doesn't already say it. */
function modelLabel(p: PhoneInfo): string | null {
  const model = (p.modelName ?? '').trim()
  if (!model) return null
  const maker = (p.brand || p.manufacturer || '').trim()
  if (!maker || /^google$/i.test(maker) || model.toLowerCase().includes(maker.toLowerCase())) return model
  return `${cap(maker.toLowerCase())} ${model}`
}

/** The name this phone registers with the server (≤ 80 characters, the server's limit). */
export function phoneDeviceName(p: PhoneInfo): string {
  const v = (p.osVersion ?? '').trim()
  let name: string
  if (p.os === 'ios') {
    const model = (p.modelName ?? '').trim()
    const kind = p.deviceType === 2 ? 'iPad' : 'iPhone'
    const os = p.deviceType === 2 ? 'iPadOS' : 'iOS'
    name = model ? `${model}${v ? ` (${os} ${v})` : ''}` : `${kind}${v ? ` (${os} ${v})` : ''}`
  } else if (p.os === 'android') {
    const kind = p.deviceType === 2 ? 'Android tablet' : 'Android phone'
    const model = modelLabel(p)
    const details = [model, v ? `Android ${v}` : null].filter(Boolean).join(', ')
    name = details ? `${kind} (${details})` : kind
  } else {
    name = cap(String(p.os || 'device'))
  }
  return name.length > MAX_NAME ? name.slice(0, MAX_NAME - 1) + '…' : name
}

/** Names the app or server gave before devices were named properly: replaced, never a person's own rename. */
export function isGenericDeviceName(name: string | null | undefined): boolean {
  const n = (name ?? '').trim().toLowerCase()
  return !n || n === 'exiwave web' || /^(android|ios|web|windows|macos|other) device$/.test(n) || /^(android|ios|web|other)$/.test(n)
}

export function looksLikeUserAgent(s: string | null | undefined): boolean {
  return !!s && /Mozilla\/\d|AppleWebKit|Gecko\/|Chrome\/\d/.test(s)
}

/** "Chrome on Windows" from a browser's User-Agent header. */
export function friendlyNameFromUserAgent(ua: string): string {
  const browser =
    /Edg(e|A|iOS)?\//.test(ua) ? 'Edge'
      : /OPR\/|Opera/.test(ua) ? 'Opera'
        : /SamsungBrowser\//.test(ua) ? 'Samsung Internet'
          : /Firefox\/|FxiOS\//.test(ua) ? 'Firefox'
            : /Chrome\/|CriOS\//.test(ua) ? 'Chrome'
              : /Safari\//.test(ua) ? 'Safari'
                : 'Browser'
  const os =
    /iPad/.test(ua) ? 'iPad'
      : /iPhone|iPod/.test(ua) ? 'iPhone'
        : /Android/.test(ua) ? 'Android'
          : /CrOS/.test(ua) ? 'ChromeOS'
            : /Windows/.test(ua) ? 'Windows'
              : /Mac OS X|Macintosh/.test(ua) ? 'Mac'
                : /Linux/.test(ua) ? 'Linux'
                  : null
  return os ? `${browser} on ${os}` : browser
}

export type DeviceKind = 'phone' | 'tablet' | 'laptop' | 'web' | 'other'

/** Which icon a device gets. */
export function deviceKind(name: string, platform: DevicePlatform): DeviceKind {
  const n = name.toLowerCase()
  if (/tablet|ipad/.test(n)) return 'tablet'
  if (platform === 'ANDROID' || platform === 'IOS' || /phone|iphone|android/.test(n)) return 'phone'
  if (/windows|mac|linux|chromeos|laptop|desktop|computer/.test(n)) return 'laptop'
  if (platform === 'WEB') return 'web'
  return 'other'
}

/** Label keys for the fallbacks, so the screen can translate them. */
export type FallbackLabel = 'web' | 'androidPhone' | 'iphone' | 'device'

/** What to show for a device: its real name, a friendly form of a user agent, or a platform fallback. */
export function displayDeviceName(name: string | null | undefined, platform: DevicePlatform): { text: string } | { fallback: FallbackLabel } {
  const n = (name ?? '').trim()
  if (looksLikeUserAgent(n)) return { text: friendlyNameFromUserAgent(n) }
  if (!isGenericDeviceName(n)) return { text: n }
  return { fallback: platform === 'WEB' ? 'web' : platform === 'ANDROID' ? 'androidPhone' : platform === 'IOS' ? 'iphone' : 'device' }
}

/** "Active now" within two minutes, otherwise the last-active time. */
export function isActiveNow(lastSeenAt: string | null | undefined, now: number): boolean {
  if (!lastSeenAt) return false
  const t = Date.parse(lastSeenAt)
  return Number.isFinite(t) && now - t < 2 * 60_000 && now - t > -5 * 60_000
}
