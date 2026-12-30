import AsyncStorage from '@react-native-async-storage/async-storage'
import { messagingApi } from '../../modules/messaging'
import { sealForUsers, E2EE_MARKER, forgetDevices } from '../chat/secureSend'
import { newClientMessageId } from '../../core/crypto/envelope'
import { useAuthStore } from '../../core/auth/authStore'
import { usePhonebook } from './phonebook'
import { PHONEBOOK_TYPE, phonebookFingerprint, phonebookPayload } from './phonebookShareModel'

const SENT_KEY = 'exiwave.phonebook.sharedFp'
let running: Promise<void> | null = null

/**
 * Send my saved names to my other linked devices (end-to-end encrypted, a "message yourself" envelope the
 * server delivers only to my other devices, with no notification). Only when something changed: the names,
 * or which devices I have (so a freshly linked ExiWave Web gets them at once). Best effort, never throws.
 */
export function sharePhonebook(): Promise<void> {
  if (running) return running
  running = (async () => {
    try {
      const { userId, deviceId } = useAuthStore.getState()
      if (!userId) return
      forgetDevices(userId)
      const others = (await messagingApi.keys(userId)).devices.filter((d) => d.deviceId !== deviceId && d.identityKey && d.signedPrekey).map((d) => d.deviceId)
      if (!others.length) return
      const payload = phonebookPayload(usePhonebook.getState().names)
      const fp = phonebookFingerprint(payload, others)
      if ((await AsyncStorage.getItem(SENT_KEY).catch(() => null)) === fp) return
      const body = { phonebook: payload, full: true, to: userId, sentAt: new Date().toISOString() }
      const deviceCiphertexts = await sealForUsers([userId], JSON.stringify(body))
      delete deviceCiphertexts[deviceId ?? '']
      if (!Object.keys(deviceCiphertexts).length) return
      await messagingApi.sendDirect({ recipientUserId: userId, clientMessageId: newClientMessageId(), contentType: PHONEBOOK_TYPE, ciphertext: E2EE_MARKER, deviceCiphertexts })
      await AsyncStorage.setItem(SENT_KEY, fp).catch(() => {})
    } catch { /* offline: tried again on the next sync */ }
  })().finally(() => { running = null })
  return running
}
