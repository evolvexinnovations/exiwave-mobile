import { ScrollView } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Screen, Txt, Header } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { usePrivacyRows, PrivacyRowsCard } from '../../features/privacy/privacyRows'
import { usePrivacy1215T } from '../../core/i18n/extra/privacy1215'

/** 15 Dec: Privacy & Contact Control → Chats / Groups. */
export default function PrivacySection() {
  const t = useTheme()
  const router = useRouter()
  const p15 = usePrivacy1215T()
  const { cat } = useLocalSearchParams<{ cat?: string }>()
  const rows = usePrivacyRows()
  const groups = cat === 'groups'
  return (
    <Screen>
      <Header title={p15(groups ? 'pv15.groups' : 'pv15.chats')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }}>
        <PrivacyRowsCard rows={groups ? rows.groups : rows.chats} />
        {groups
          ? <Txt size="xs" muted style={{ paddingHorizontal: 4 }}>{p15('pv15.groupsNote')}</Txt>
          : <>
            <Txt weight="700" muted size="sm" style={{ paddingHorizontal: 4 }}>{p15('pv15.more')}</Txt>
            <PrivacyRowsCard rows={rows.chatsMore} />
          </>}
      </ScrollView>
    </Screen>
  )
}
