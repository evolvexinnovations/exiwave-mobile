import { useState } from 'react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useSpT } from '../../core/i18n/extra/space1223'
import { channelsApi } from '../../modules/round5'
import { errorMessage } from '../../shared/errors'
import { useSpacePrefs } from '../../features/spaces/spacePrefs'
import { ownedPrivacy } from '../../features/spaces/spaceModel'
import { SpaceScreen, OptionCard, SaveBar, type Option } from '../../features/spaces/SpaceParts'

type Find = 'EVERYONE' | 'CONTACTS' | 'NOBODY'
type Follow = 'EVERYONE' | 'CONTACTS' | 'INVITE'

/**
 * 23 Dec (owner mockups): Who can find my channel / Who can follow my channel. Saved for every channel I own (server)
 * and remembered for the channels I create later.
 */
export default function ChannelWho() {
  const t = useTheme()
  const sp = useSpT()
  const router = useRouter()
  const qc = useQueryClient()
  const { kind: raw } = useLocalSearchParams<{ kind?: string }>()
  const kind = raw === 'follow' ? 'follow' : 'find'
  const saved = useSpacePrefs((s) => s.channels)
  const set = useSpacePrefs((s) => s.set)
  const mine = useQuery({ queryKey: ['channels', 'mine'], queryFn: channelsApi.mine })
  const owned = (mine.data ?? []).filter((c) => c.myRole === 'OWNER' && !c.closedAt)
  const current = ownedPrivacy(mine.data ?? [], saved)[kind]
  const [picked, setPicked] = useState<string | null>(null)
  const value = picked ?? current
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const options: Option<string>[] = kind === 'find'
    ? (['EVERYONE', 'CONTACTS', 'NOBODY'] as Find[]).map((k) => ({ key: k, icon: k === 'EVERYONE' ? 'globe-outline' : k === 'CONTACTS' ? 'lock-closed-outline' : 'eye-off-outline', title: sp(`sp.ch.find.${k}`), sub: sp(`sp.ch.find.${k}Sub`) }))
    : (['EVERYONE', 'CONTACTS', 'INVITE'] as Follow[]).map((k) => ({ key: k, icon: k === 'EVERYONE' ? 'globe-outline' : k === 'CONTACTS' ? 'lock-closed-outline' : 'link-outline', title: sp(`sp.ch.follow.${k}`), sub: sp(`sp.ch.follow.${k}Sub`) }))
  async function save() {
    setBusy(true); setErr(null)
    try {
      for (const c of owned) await channelsApi.setPrivacy(c.id, kind === 'find' ? { discoverable: value as Find } : { followPolicy: value as Follow })
      set('channels', kind === 'find' ? { find: value as Find } : { follow: value as Follow })
      void qc.invalidateQueries({ queryKey: ['channels'] })
      router.back()
    } catch (e) { setErr(errorMessage(e, sp('sp.saveFailed'))) } finally { setBusy(false) }
  }
  const note = owned.length === 0 ? sp('sp.ch.appliesNone') : owned.length === 1 ? sp('sp.ch.applies1') : sp('sp.ch.appliesN', { n: owned.length })
  return (
    <SpaceScreen title={sp(kind === 'find' ? 'sp.ch.find' : 'sp.ch.follow')} footer={<SaveBar onPress={() => void save()} busy={busy} disabled={mine.isLoading} />}>
      <OptionCard options={options} value={value} onChange={setPicked} />
      <Txt size="sm" muted style={{ marginHorizontal: 4 }}>{note}</Txt>
      {!!err && <Txt size="sm" color={t.colors.danger}>{err}</Txt>}
    </SpaceScreen>
  )
}
