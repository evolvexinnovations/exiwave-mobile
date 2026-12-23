import { useCallback } from 'react'
import type { Ionicons } from '@expo/vector-icons'
import { useRsetT, type RsetKey } from '../../core/i18n/extra/r1116Settings'
import { shortTime } from '../../shared/time'
import { displayDeviceName, deviceKind, isActiveNow, type DevicePlatform, type FallbackLabel } from './deviceNames'

const FALLBACK_KEY: Record<FallbackLabel, RsetKey> = { web: 'rset.dev.web', androidPhone: 'rset.dev.androidPhone', iphone: 'rset.dev.iphone', device: 'rset.dev.device' }
const KIND_ICON: Record<ReturnType<typeof deviceKind>, keyof typeof Ionicons.glyphMap> = {
  phone: 'phone-portrait-outline', tablet: 'tablet-portrait-outline', laptop: 'laptop-outline', web: 'globe-outline', other: 'hardware-chip-outline'
}

/** Name, icon and "last active" line for a device row (Linked devices, Devices & sessions). */
export function useDeviceLabels() {
  const rs = useRsetT()
  const nameOf = useCallback((d: { name: string | null; platform: DevicePlatform }) => {
    const r = displayDeviceName(d.name, d.platform)
    return 'text' in r ? r.text : rs(FALLBACK_KEY[r.fallback])
  }, [rs])
  const iconOf = useCallback((d: { name: string | null; platform: DevicePlatform }) => KIND_ICON[deviceKind(nameOf(d), d.platform)], [nameOf])
  const activeOf = useCallback((lastSeenAt: string | null | undefined) =>
    isActiveNow(lastSeenAt, Date.now()) ? rs('rset.dev.activeNow') : lastSeenAt ? rs('rset.dev.lastActive', { time: shortTime(lastSeenAt) }) : '', [rs])
  return { nameOf, iconOf, activeOf, rs }
}
