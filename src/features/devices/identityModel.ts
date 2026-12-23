/**
 * 2 Dec: which phone an account signs in from. Android 10+ does not let apps read the IMEI, so this is the
 * Android ID (per app + phone, survives reinstalls of the same signed app) or iOS identifierForVendor, plus
 * model / maker / OS / app version. Sent once per sign-in (device row) and again only when something changes.
 */
export type DeviceIdentity = { hardwareId: string | null; model: string | null; manufacturer: string | null; osVersion: string | null; appVersion: string | null }

const cut = (v: string | null | undefined, n: number) => {
  const s = (v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim()
  return s ? s.slice(0, n) : null
}

export function buildIdentity(raw: { hardwareId?: string | null; model?: string | null; manufacturer?: string | null; os?: string | null; osVersion?: string | null; appVersion?: string | null }): DeviceIdentity {
  const os = [raw.os, raw.osVersion].filter(Boolean).join(' ')
  return { hardwareId: cut(raw.hardwareId, 64), model: cut(raw.model, 64), manufacturer: cut(raw.manufacturer, 64), osVersion: cut(os, 32), appVersion: cut(raw.appVersion, 32) }
}

/** Stored per server device so a new sign-in (new device row) always reports again. */
export const identitySentKey = (deviceId: string) => `exiwave.identity.sent.${deviceId}`
export const identityFingerprint = (i: DeviceIdentity) => [i.hardwareId, i.model, i.manufacturer, i.osVersion, i.appVersion].join('|')
