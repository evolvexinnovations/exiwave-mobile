import { useCallback, useState } from 'react'
import { View } from 'react-native'
import { useRouter, useFocusEffect } from 'expo-router'
import { Txt } from '../../ui/components'
import { useTheme, BRAND } from '../../ui/theme'
import { useSpT } from '../../core/i18n/extra/space1223'
import { useSpacePrefs } from '../../features/spaces/spacePrefs'
import { SpaceScreen, SpaceCard, ValueRow } from '../../features/spaces/SpaceParts'
import { DL_LABEL } from '../../features/spaces/labels'
import { spaceUsage, type SpaceUsage } from '../../features/spaces/spaceStorage'
import { fmtBytes } from '../../features/chat/storageUsage'
import { percentOf } from '../../features/spaces/spaceModel'

/** 23 Dec (owner mockup): Group Settings → Media & Storage (auto-download, group storage, usage by type). */
export default function GroupMedia() {
  const t = useTheme()
  const sp = useSpT()
  const router = useRouter()
  const autoDl = useSpacePrefs((s) => s.groups.autoDl)
  const [u, setU] = useState<SpaceUsage | null>(null)
  useFocusEffect(useCallback(() => { setU(spaceUsage('groups')) }, []))
  const pct = u ? percentOf(u.total, u.storeBytes) : 0
  return (
    <SpaceScreen title={sp('sp.gr.media')} sub={sp('sp.gr.mediaHint')}>
      <SpaceCard><ValueRow icon="download-outline" title={sp('sp.dl.title')} sub={`${sp('sp.gr.dlSub')} · ${sp(DL_LABEL[autoDl])}`} onPress={() => router.push({ pathname: '/settings/space-choice', params: { space: 'groups', field: 'autoDl' } } as never)} /></SpaceCard>
      <SpaceCard><ValueRow icon="server-outline" title={sp('sp.gr.storage')} sub={sp('sp.gr.storageSub')} onPress={() => router.push({ pathname: '/settings/space-storage', params: { space: 'groups' } } as never)} /></SpaceCard>
      {u && (
        <SpaceCard>
          <View style={{ padding: 14, gap: 6 }}>
            <Txt weight="800">{sp('sp.st.usage.groups')}</Txt>
            <Txt size="sm" muted>{sp('sp.st.ofTotalPct', { used: fmtBytes(u.total), total: fmtBytes(u.storeBytes), pct })}</Txt>
            <View style={{ height: 8, borderRadius: 4, backgroundColor: t.colors.border, overflow: 'hidden', marginTop: 4 }} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: pct }}>
              <View style={{ width: `${pct}%`, height: 8, borderRadius: 4, backgroundColor: BRAND.violet }} />
            </View>
          </View>
          <ValueRow icon="image-outline" title={sp('sp.st.photos')} value={fmtBytes(u.photos)} />
          <ValueRow icon="videocam-outline" title={sp('sp.st.videos')} value={fmtBytes(u.videos)} />
          <ValueRow icon="document-text-outline" title={sp('sp.st.documents')} value={fmtBytes(u.documents)} />
          <ValueRow icon="document-outline" title={sp('sp.st.other')} value={fmtBytes(u.other)} />
        </SpaceCard>
      )}
    </SpaceScreen>
  )
}
