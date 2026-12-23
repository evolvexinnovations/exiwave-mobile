import { Linking, PermissionsAndroid, Platform } from 'react-native'
import { ExiCalls } from '../../../modules/exi-calls'
import { withSystemDialog } from '../security/systemDialogs'
import { telUrl } from './voiceCall'

/**
 * TC-351: a phone-network call from Hey Exi. Android: asks once for "make and manage phone calls" and then
 * places the call on the phone's own call screen; without that permission (or on an older build) the dialer
 * opens with the number filled in. Other platforms: the tel: link. Resolves to how it went; throws only when
 * nothing could be opened.
 */
export async function placePhoneCall(phone: string): Promise<'call' | 'dial'> {
  const url = telUrl(phone)
  if (!url) throw new Error('no number')
  if (Platform.OS === 'android') {
    const perm = PermissionsAndroid.PERMISSIONS.CALL_PHONE
    let granted = false
    try {
      granted = await PermissionsAndroid.check(perm)
      if (!granted) granted = (await withSystemDialog(() => PermissionsAndroid.request(perm))) === PermissionsAndroid.RESULTS.GRANTED
    } catch { granted = false }
    const how = ExiCalls.placePhoneCall(url.slice(4))
    if (how === 'call' || how === 'dial') return how
  }
  await Linking.openURL(url)
  return 'dial'
}
