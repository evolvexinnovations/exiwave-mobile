import { useState } from 'react'
import { useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useSpT } from '../../core/i18n/extra/space1223'
import { useMe } from '../../hooks/useMe'
import { groupsApi } from '../../modules/groups'
import { privacyExtraApi } from '../../modules/parity'
import { errorMessage } from '../../shared/errors'
import { ContactMultiPicker } from '../../features/games/ContactMultiPicker'
import { groupAddChoice, type GroupAddChoice } from '../../features/spaces/spaceModel'
import { useSpacePrefs } from '../../features/spaces/spacePrefs'
import { SpaceScreen, OptionCard, SaveBar, type Option } from '../../features/spaces/SpaceParts'

/**
 * 23 Dec (owner mockup): Who Can Add Me to Groups — Everyone / My Contacts / My Contacts Except… (pick the contacts
 * left out) / Nobody. Saved on the server: someone not allowed can only send you an invite.
 */
export default function GroupAdd() {
  const t = useTheme()
  const sp = useSpT()
  const router = useRouter()
  const qc = useQueryClient()
  const me = useMe()
  const ex = useQuery({ queryKey: ['groupAddExceptions'], queryFn: groupsApi.addExceptions })
  const [choice, setChoice] = useState<GroupAddChoice>('EVERYONE')
  const [except, setExcept] = useState<string[]>([])
  const [ready, setReady] = useState(false)
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  // The saved setting, once both parts have loaded (adjusted while rendering).
  if (!ready && me.data && ex.data) {
    setReady(true)
    setChoice(groupAddChoice(me.data.groupAddVisibility, ex.data.length))
    setExcept(ex.data)
  }

  const options: Option<GroupAddChoice>[] = (['EVERYONE', 'CONTACTS', 'CONTACTS_EXCEPT', 'NOBODY'] as const).map((k) => ({
    key: k,
    icon: k === 'EVERYONE' ? 'people' : k === 'NOBODY' ? 'ban-outline' : k === 'CONTACTS' ? 'person-outline' : 'person-remove-outline',
    title: sp(`sp.gr.add.${k}`),
    sub: k === 'CONTACTS_EXCEPT' && except.length > 0 ? sp('sp.gr.add.CONTACTS_EXCEPTN', { n: except.length }) : sp(`sp.gr.add.${k}Sub`),
    onMore: k === 'CONTACTS_EXCEPT' ? () => setPicking(true) : undefined
  }))
  function pick(k: GroupAddChoice) {
    setChoice(k)
    setErr(null)
    if (k === 'CONTACTS_EXCEPT' && except.length === 0) setPicking(true)
  }
  async function save() {
    if (choice === 'CONTACTS_EXCEPT' && except.length === 0) { setErr(sp('sp.gr.add.pickFirst')); return }
    setBusy(true); setErr(null)
    try {
      const visibility = choice === 'CONTACTS_EXCEPT' ? 'CONTACTS' : choice
      const next = await privacyExtraApi.update({ groupAddVisibility: visibility })
      qc.setQueryData(['me'], next)
      const list = await groupsApi.setAddExceptions(choice === 'CONTACTS_EXCEPT' ? except : [])
      qc.setQueryData(['groupAddExceptions'], list)
      useSpacePrefs.setState({ savedAt: Date.now() })
      router.back()
    } catch (e) { setErr(errorMessage(e, sp('sp.saveFailed'))) } finally { setBusy(false) }
  }
  return (
    <SpaceScreen title={sp('sp.gr.whoAdd')} sub={sp('sp.gr.whoAddHint')} footer={<SaveBar onPress={() => void save()} busy={busy} disabled={!ready} />}>
      <OptionCard options={options} value={choice} onChange={pick} />
      {!!err && <Txt size="sm" color={t.colors.danger}>{err}</Txt>}
      <ContactMultiPicker visible={picking} onClose={() => setPicking(false)} title={sp('sp.gr.add.pick')} initial={except} max={500} allowEmpty hideInvite doneLabel={sp('sp.save')}
        onDone={(ids) => { setExcept(ids); setPicking(false); if (ids.length > 0) setChoice('CONTACTS_EXCEPT') }} />
    </SpaceScreen>
  )
}
