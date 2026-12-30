import { Alert, Linking, type AlertButton } from 'react-native'
import { rConNow } from '../../core/i18n/extra/r1123Contacts'
import { outcomeLines, phoneSyncFailed, type SaveOutcome } from './phoneSyncModel'

/**
 * Tell the user what happened on BOTH sides after saving a contact: saved in ExiWave, and whether the
 * phone's contacts were updated — with a clear "phone sync failed" (and a Settings shortcut) when the
 * contacts permission was denied (row 124). `extra` buttons (e.g. "Message") are added after Done.
 */
export function showSaveOutcome(o: SaveOutcome, opts: { onDone?: () => void; extra?: AlertButton[] } = {}): void {
  const lines = outcomeLines(o).map((k) => rConNow(k).replace('{name}', o.name))
  const title = o.exi === 'failed' ? rConNow('rcon.out.titleFail') : phoneSyncFailed(o.phone) ? rConNow('rcon.out.titleWarn') : rConNow('rcon.out.titleOk')
  const buttons: AlertButton[] = []
  if (o.phone === 'denied') buttons.push({ text: rConNow('rcon.out.openSettings'), onPress: () => { void Linking.openSettings().catch(() => {}); opts.onDone?.() } })
  buttons.push(...(opts.extra ?? []))
  buttons.push({ text: rConNow('rcon.out.done'), onPress: () => opts.onDone?.() })
  // A short delay: when called as a sheet/modal closes, iOS drops an alert raised during the dismissal.
  setTimeout(() => Alert.alert(title, lines.join('\n\n'), buttons, { cancelable: false }), 350)
}
