import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { useSpT } from '../../core/i18n/extra/space1223'
import { channelsApi } from '../../modules/round5'
import { useSpacePrefs } from '../../features/spaces/spacePrefs'
import { ownedPrivacy } from '../../features/spaces/spaceModel'
import { SpaceScreen, SpaceCard, ValueRow } from '../../features/spaces/SpaceParts'

/** 23 Dec (owner mockup): Channels Settings → Privacy (who can find / follow my channel, blocked channels). */
export default function ChannelPrivacy() {
  const sp = useSpT()
  const router = useRouter()
  const saved = useSpacePrefs((s) => s.channels)
  const mine = useQuery({ queryKey: ['channels', 'mine'], queryFn: channelsApi.mine })
  const blocked = useQuery({ queryKey: ['channels', 'blocked'], queryFn: channelsApi.blocked })
  const p = ownedPrivacy(mine.data ?? [], saved)
  const go = (kind: 'find' | 'follow') => router.push({ pathname: '/settings/channel-who', params: { kind } } as never)
  const nBlocked = blocked.data?.length ?? 0
  return (
    <SpaceScreen title={sp('sp.ch.priv')}>
      <SpaceCard>
        <ValueRow icon="people-outline" title={sp('sp.ch.find')} sub={sp(`sp.ch.find.${p.find}`)} onPress={() => go('find')} />
        <ValueRow icon="person-add-outline" title={sp('sp.ch.follow')} sub={sp(`sp.ch.follow.${p.follow}`)} onPress={() => go('follow')} />
        <ValueRow icon="ban-outline" title={sp('sp.ch.blocked')} sub={nBlocked > 0 ? `${sp('sp.ch.blockedSub')} · ${nBlocked}` : sp('sp.ch.blockedSub')} onPress={() => router.push('/settings/channel-blocked' as never)} />
      </SpaceCard>
    </SpaceScreen>
  )
}
