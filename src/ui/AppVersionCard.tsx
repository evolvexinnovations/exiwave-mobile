import { View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Card, Row, Txt } from './components'
import { useTheme } from './theme'
import { APP_CONFIG } from '../core/config'
import { baseVersion, updatedLabel } from '../core/version/versionLabel'
import { useRMiscT } from '../core/i18n/extra/r1116Misc'

/**
 * "App version 1.1.0 · Updated 16 Nov 2026, 9:15 PM" — shown on Settings, Profile and Accounts so a
 * tester can always say which build they have. Text is selectable (long-press to copy).
 */
export function AppVersionCard() {
  const t = useTheme()
  const rm = useRMiscT()
  const updated = updatedLabel(APP_CONFIG.buildTime)
  return (
    <Card style={{ paddingVertical: 12 }}>
      <Row gap={12}>
        <Ionicons name="information-circle-outline" size={22} color={t.colors.primary} />
        <View style={{ flex: 1 }}>
          <Txt weight="700" selectable>{`${rm('rmisc.version.title')} ${baseVersion(APP_CONFIG.appVersion)}`}</Txt>
          {!!updated && <Txt size="sm" muted selectable>{rm('rmisc.version.updated').replace('{date}', updated)}</Txt>}
        </View>
      </Row>
    </Card>
  )
}
