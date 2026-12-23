import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Field, Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useMe } from '../../hooks/useMe'
import { usernameApi } from '../../modules/round5'
import { normalizeUsername, usernameIssue } from '../chat/formatting'
import { useParT } from '../../core/i18n/extra/parity'

type Check = { u: string; state: 'checking' | 'free' | 'taken' } | null

/**
 * Editing your @username (shared by Edit Profile and Settings → Username). Live rules check, an availability check
 * as you type, and `save()` which sets it (or removes it when empty). 21 Dec (tester row 13): Edit Profile has it
 * right below Name.
 */
export function useUsernameEdit() {
  const qc = useQueryClient()
  const me = useMe()
  const current = me.data?.username ?? ''
  const [value, setValue] = useState<string | null>(null)
  const [check, setCheck] = useState<Check>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const text = value ?? current
  const u = normalizeUsername(text)
  const issue = u ? usernameIssue(u) : null
  const dirty = u !== current

  function onChange(v: string) {
    setValue(v)
    if (timer.current) clearTimeout(timer.current)
    const n = normalizeUsername(v)
    if (!n || usernameIssue(n) || n === current) { setCheck(null); return }
    setCheck({ u: n, state: 'checking' })
    timer.current = setTimeout(() => {
      usernameApi.available(n).then((r) => setCheck((c) => (c?.u === n ? { u: n, state: r.available ? 'free' : 'taken' } : c))).catch(() => setCheck(null))
    }, 450)
  }
  async function save() {
    await usernameApi.set(u)
    await qc.invalidateQueries({ queryKey: ['me'] })
    setValue(null); setCheck(null)
  }
  const canSave = dirty && (!u || (!issue && check?.state !== 'taken' && check?.state !== 'checking'))
  return { text, u, current, issue, check, dirty, canSave, onChange, save }
}
export type UsernameEdit = ReturnType<typeof useUsernameEdit>

/** Pure: a green tick in the field — your saved @username, or a new one that's free. */
export function usernameOk(e: Pick<UsernameEdit, 'u' | 'issue' | 'dirty' | 'check'>): boolean {
  if (!e.u || e.issue) return false
  return !e.dirty || (e.check?.u === e.u && e.check.state === 'free')
}

/** The field plus its live hints (rules / checking / available / taken). */
export function UsernameField({ edit, label }: { edit: UsernameEdit; label?: string }) {
  const t = useTheme()
  const par = useParT()
  const { issue, check } = edit
  const issueText = issue === 'length' ? par('par.un.ruleLength') : issue === 'chars' ? par('par.un.ruleChars') : issue === 'letter' ? par('par.un.ruleLetter') : issue === 'edges' ? par('par.un.ruleEdges') : null
  return (
    <>
      <Field label={label ?? par('par.un.title')} value={edit.text} onChangeText={edit.onChange} autoCapitalize="none" autoCorrect={false} maxLength={31} placeholder="@yourname"
        trailing={usernameOk(edit) ? <Ionicons name="checkmark-circle" size={22} color={t.colors.success} accessibilityLabel={par('par.un.free')} /> : undefined} />
      {issueText && <Txt size="sm" color={t.colors.danger}>{issueText}</Txt>}
      {check && !issue && <Txt size="sm" color={check.state === 'taken' ? t.colors.danger : check.state === 'free' ? t.colors.success : t.colors.textMuted}>
        {par(check.state === 'checking' ? 'par.un.checking' : check.state === 'free' ? 'par.un.free' : 'par.un.taken')}</Txt>}
    </>
  )
}
