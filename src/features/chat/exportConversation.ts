import { Alert } from 'react-native'
import { useMessageStore } from './messageStore'
import { useChatPrefs } from './chatPrefs'
import { chatToText } from './formatting'
import { shareChatExport } from './exportChat'
import { tNow } from '../../core/i18n'
import { parNow } from '../../core/i18n/extra/parity'
import { r8Now } from '../../core/i18n/extra/round8chat'
import { errorMessage } from '../../shared/errors'

/**
 * 5 Dec (owner): "Export chat" moved from the chat's ⋮ menu to Contact info / Group info. Same export as before:
 * readable messages only (not view-once, not unreadable), refused while Advanced chat privacy is on.
 */
export async function exportConversation(key: string, title: string, nameOfSender: (senderId: string) => string): Promise<void> {
  if (useChatPrefs.getState().advancedPrivacy.includes(key)) { Alert.alert(r8Now('r8.acp.title'), r8Now('r8.acp.exportBlocked')); return }
  const messages = (useMessageStore.getState().byConversation[key] ?? []).filter((m) => !m.undecryptable && !m.body.viewOnce)
  const text = chatToText(title, messages, (m) => (m.fromMe ? tNow('common.you') : nameOfSender(m.senderId)),
    { deleted: tNow('chat.deletedMsg'), media: tNow('chat.attachment') })
  try { await shareChatExport(title, text) } catch (e) { Alert.alert(parNow('par.export'), errorMessage(e, tNow('common.tryAgainLater'))) }
}
