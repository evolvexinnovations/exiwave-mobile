import { Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as Device from 'expo-device'
import * as Application from 'expo-application'
import { apiPut } from '../../core/http/client'

import { buildIdentity, identityFingerprint, identitySentKey, type DeviceIdentity } from './identityModel'
export { buildIdentity, identityFingerprint, identitySentKey, type DeviceIdentity }

async function readIdentity(): Promise<DeviceIdentity> {
  let hardwareId: string | null = null
  try {
    hardwareId = Platform.OS === 'android' ? Application.getAndroidId() : Platform.OS === 'ios' ? await Application.getIosIdForVendorAsync() : null
  } catch { hardwareId = null }
  return buildIdentity({ hardwareId, model: Device.modelName, manufacturer: Device.manufacturer, os: Device.osName, osVersion: Device.osVersion, appVersion: Application.nativeApplicationVersion })
}

export async function reportDeviceIdentity(deviceId: string | null | undefined): Promise<void> {
  if (!deviceId || Platform.OS === 'web') return
  const id = await readIdentity()
  const fp = identityFingerprint(id)
  const key = identitySentKey(deviceId)
  try { if ((await AsyncStorage.getItem(key)) === fp) return } catch { /* send anyway */ }
  await apiPut('/devices/me/identity', id)
  try { await AsyncStorage.setItem(key, fp) } catch { /* next start retries */ }
}
