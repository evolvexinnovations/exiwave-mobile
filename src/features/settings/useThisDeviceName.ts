import { useEffect } from 'react'
import { Platform } from 'react-native'
import * as Device from 'expo-device'
import { devicesApi } from '../../modules/devices'
import { useAuthStore } from '../../core/auth/authStore'
import { queryClient } from '../../core/query'
import { phoneDeviceName, isGenericDeviceName } from './deviceNames'

/** This phone's friendly name, e.g. "Android phone (Pixel 7, Android 14)". */
export function thisDeviceName(): string {
  return phoneDeviceName({
    os: Platform.OS,
    deviceType: Device.deviceType ?? null,
    modelName: Device.modelName,
    manufacturer: Device.manufacturer,
    brand: Device.brand,
    osVersion: Device.osVersion
  })
}

const done = new Set<string>()

/**
 * Sign-in still registers the phone as "android device" (src/core/auth/session.ts deviceName()), so
 * once per signed-in session this renames this device on the server to its model and OS — only when
 * it still has a generic name, never over a name someone chose. Best effort; works with the current
 * server (PATCH /devices/{id} on one's own device).
 */
export function useThisDeviceName(): void {
  const userId = useAuthStore((s) => s.userId)
  const deviceId = useAuthStore((s) => s.deviceId)
  useEffect(() => {
    if (!userId || !deviceId || Platform.OS === 'web') return
    const k = `${userId}:${deviceId}`
    if (done.has(k)) return
    done.add(k)
    let fired = false
    const h = setTimeout(() => {
      fired = true
      void (async () => {
        try {
          const list = await devicesApi.list()
          const me = list.find((d) => d.current) ?? list.find((d) => d.id === deviceId)
          const want = thisDeviceName()
          if (!me || me.name === want || !isGenericDeviceName(me.name)) return
          await devicesApi.rename(me.id, want)
          void queryClient.invalidateQueries({ queryKey: ['devices'] })
        } catch { done.delete(k) /* try again next start */ }
      })()
    }, 4000) // after start-up work settles
    return () => { clearTimeout(h); if (!fired) done.delete(k) }
  }, [userId, deviceId])
}
