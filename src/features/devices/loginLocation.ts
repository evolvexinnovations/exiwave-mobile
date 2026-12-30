import { Alert, Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as Location from 'expo-location'
import { securityApi } from '../../modules/security'
import { secNow } from '../../core/i18n/extra/security1203'
import { loginLocationKey, roundCoord, validFix } from './loginLocationModel'

/**
 * 3 Dec: the location of this sign-in, once, with consent. ExiWave explains why first ("Allow" / "Not now"); only then
 * does Android ask for location. One position is sent for the sign-in record — nothing runs in the background.
 */
export async function askLoginLocationOnce(deviceId: string | null | undefined): Promise<void> {
  if (!deviceId || Platform.OS === 'web') return
  const key = loginLocationKey(deviceId)
  try { if (await AsyncStorage.getItem(key)) return } catch { return }
  try { await AsyncStorage.setItem(key, new Date().toISOString()) } catch { return }   // asked once, whatever the answer
  const yes = await new Promise<boolean>((resolve) => {
    Alert.alert(secNow('sec.loc.title'), secNow('sec.loc.body'), [
      { text: secNow('sec.loc.notNow'), style: 'cancel', onPress: () => resolve(false) },
      { text: secNow('sec.loc.allow'), onPress: () => resolve(true) }
    ], { cancelable: true, onDismiss: () => resolve(false) })
  })
  if (!yes) return
  try {
    const perm = await Location.requestForegroundPermissionsAsync()
    if (perm.status !== 'granted') return
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
    const { latitude, longitude, accuracy } = pos.coords
    if (!validFix(latitude, longitude)) return
    await securityApi.loginLocation(roundCoord(latitude), roundCoord(longitude), accuracy != null && Number.isFinite(accuracy) ? Math.round(accuracy) : null)
  } catch { /* no fix or offline: the sign-in still has its network city */ }
}
