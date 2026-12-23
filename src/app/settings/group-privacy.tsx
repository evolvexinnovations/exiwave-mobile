import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { useSpT } from '../../core/i18n/extra/space1223'
import { useMe } from '../../hooks/useMe'
import { groupsApi } from '../../modules/groups'
import { groupAddChoice } from '../../features/spaces/spaceModel'
import { SpaceScreen, SpaceCard, ValueRow, Illustration } from '../../features/spaces/SpaceParts'

/** 23 Dec (owner mockup): Group Settings → Privacy & Invitations (who can add me, group invites). */
export default function GroupPrivacy() {
  const sp = useSpT()
  const router = useRouter()
  const me = useMe()
  const ex = useQuery({ queryKey: ['groupAddExceptions'], queryFn: groupsApi.addExceptions, staleTime: 60_000 })
  const invites = useQuery({ queryKey: ['groupInvites'], queryFn: async () => (await groupsApi.myInvites(0, 50)).items, staleTime: 60_000 })
  const choice = groupAddChoice(me.data?.groupAddVisibility, ex.data?.length ?? 0)
  const value = choice === 'CONTACTS_EXCEPT' ? sp('sp.gr.add.CONTACTS_EXCEPTN', { n: ex.data?.length ?? 0 }) : sp(`sp.gr.add.${choice}`)
  const n = invites.data?.length ?? 0
  return (
    <SpaceScreen title={sp('sp.gr.priv')} sub={sp('sp.gr.privHint')}>
      <SpaceCard><ValueRow icon="person-add-outline" title={sp('sp.gr.whoAdd')} sub={`${sp('sp.gr.whoAddSub')} · ${value}`} onPress={() => router.push('/settings/group-add' as never)} /></SpaceCard>
      <SpaceCard><ValueRow icon="mail-outline" title={sp('sp.gr.invites')} sub={n > 0 ? `${sp('sp.gr.invitesSub')} · ${sp('sp.gr.pending', { n })}` : sp('sp.gr.invitesSub')} onPress={() => router.push('/group-invites')} /></SpaceCard>
      <Illustration icon="shield" check />
    </SpaceScreen>
  )
}
