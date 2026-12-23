import { Alert } from 'react-native'
import { guardNow } from '../../core/i18n/extra/guard1204'
import { fileRisk } from './fileRisk'
import { cachedPolicy } from './sipClient'

export { fileRisk } from './fileRisk'

/** Resolves true to open. No question for ordinary files. */
export function confirmOpenFile(fileName: string | null | undefined, mime?: string | null): Promise<boolean> {
  const r = cachedPolicy().unsafeFileWarning ? fileRisk(fileName, mime) : null
  if (!r) return Promise.resolve(true)
  return new Promise((resolve) => {
    Alert.alert(guardNow('af.title'), guardNow(`af.${r.kind}`, { ext: r.ext }) + '\n\n' + guardNow('af.ask'), [
      { text: guardNow('af.dontOpen'), style: 'cancel', onPress: () => resolve(false) },
      { text: guardNow('af.openAnyway'), style: 'destructive', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) })
  })
}
