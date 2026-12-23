import { isAdvancedPrivacy } from './chatPrefs'

/**
 * Advanced chat privacy for media (contract §5): which chat an attachment belongs to, and whether that
 * chat has it on (then nothing downloads or goes to the gallery by itself). The message store is read
 * lazily so the gallery/local-media modules don't import it at load time (it imports them).
 */
export function conversationOfTransfer(transferId: string): string | null {
  try {
    const { useMessageStore } = require('./messageStore') as typeof import('./messageStore') // eslint-disable-line @typescript-eslint/no-require-imports
    for (const [key, msgs] of Object.entries(useMessageStore.getState().byConversation)) {
      if (msgs.some((m) => m.body.transferId === transferId)) return key
    }
  } catch { /* store not loaded */ }
  return null
}

export function transferIsPrivate(transferId: string | undefined): boolean {
  return !!transferId && isAdvancedPrivacy(conversationOfTransfer(transferId))
}
