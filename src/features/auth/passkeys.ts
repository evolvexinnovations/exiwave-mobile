import { Platform } from 'react-native'
import { passkeysApi } from '../../modules/round6'

/**
 * Passkeys (WhatsApp): sign in with your fingerprint, face or screen lock instead of waiting for an SMS
 * code. The private key never leaves the phone's password manager; the server only keeps the public key.
 * Needs the app's Digital Asset Links on exiwave.org (see the setup notes).
 */
export function passkeySupported(): boolean {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return false
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Passkey } = require('react-native-passkey') as typeof import('react-native-passkey')
    return Passkey.isSupported()
  } catch { return false }
}

/** Create a passkey for the signed-in account and save it on the server. */
export async function createPasskey(name: string): Promise<void> {
  const { Passkey } = await import('react-native-passkey')
  const opts = await passkeysApi.registerOptions()
  const credential = await Passkey.create(opts.publicKey as never)
  await passkeysApi.register(opts.challengeId, credential, name)
}
