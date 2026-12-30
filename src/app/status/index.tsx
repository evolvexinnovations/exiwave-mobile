import { useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { useScreenGuard } from '../../core/screenGuard'
import { Screen, Header, IconButton, Row } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useT } from '../../core/i18n'
import { StatusList } from '../../features/status/StatusList'
import { ComposeStatus, type ComposeMode } from '../../features/status/ComposeStatus'
import { StatusMenuButton } from '../../features/status/StatusMenu'

/** Status feed: my story (tap to view, + to add), contacts' stories grouped by person; privacy + archive in the ⋮ menu — WhatsApp-style. */
export default function StatusFeed() {
  const t = useTheme()
  const tr = useT()
  useScreenGuard('status')
  const router = useRouter()
  const qc = useQueryClient()
  const [compose, setCompose] = useState(false)
  const [composeMode, setComposeMode] = useState<ComposeMode>('text')
  const openCompose = (m: ComposeMode = 'text') => { setComposeMode(m); setCompose(true) }

  return (
    <Screen>
      <Header
        title={tr('more.shareExplore')}
        onBack={() => router.back()}
        right={
          <Row gap={4}>
            <IconButton name="add-circle" color={t.colors.primary} onPress={() => openCompose('text')} />
            {/* Status privacy + Status archive (WhatsApp ⋮), not rows on the screen. */}
            <StatusMenuButton />
          </Row>
        }
      />
      <View style={{ flex: 1 }}>
        <StatusList onCompose={openCompose} menu="none" />
      </View>
      <ComposeStatus visible={compose} initialMode={composeMode} onClose={() => setCompose(false)} onPosted={() => { setCompose(false); void qc.invalidateQueries({ queryKey: ['status'] }) }} />
    </Screen>
  )
}
