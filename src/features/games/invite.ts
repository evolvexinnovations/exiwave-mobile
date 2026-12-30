import { Share } from 'react-native'
import { APP_CONFIG } from '../../core/config'

/**
 * Friends-only games: people who are not on ExiWave cannot be invited to a room, so every contact picker offers
 * "Invite to ExiWave" instead — the system share sheet with the app's invite link (same link the chat and
 * find-contacts screens share).
 */
export async function shareExiwaveInvite(message: string): Promise<void> {
  try { await Share.share({ message: `${message} ${APP_CONFIG.inviteUrl}` }) } catch { /* user dismissed the share sheet */ }
}
