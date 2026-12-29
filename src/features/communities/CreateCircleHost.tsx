import { useState } from 'react'
import { Alert } from 'react-native'
import { useRouter } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { circlesApi } from '../../modules/circles'
import type { CircleKind } from '../../modules/types'
import { useCmT } from '../../core/i18n/extra/community1130'
import { CommunityForm, uploadCommunityImages, failAlert, type FormResult } from './CommunityUi'

/**
 * 24 Dec (owner): the Circles tab's "+" opens the Create circle form right there — it used to open another
 * Circles screen first. Same form and steps as the Circles screen (create, upload photo/cover, open the new circle).
 */
export function useCreateCircle(): { open: (kind?: string) => void; form: React.ReactElement } {
  const cm = useCmT()
  const router = useRouter()
  const qc = useQueryClient()
  const [kind, setKind] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  async function create(r: FormResult) {
    setSubmitting(true); setProgress(cm('cm.creating'))
    try {
      const k: CircleKind = kind === 'FAMILY' || kind === 'FRIENDS' ? kind : 'OTHER'
      const c = await circlesApi.create({ ...r.details, kind: k })
      const failed = await uploadCommunityImages(c.id, r, setProgress, cm)
      await qc.invalidateQueries({ queryKey: ['circles'] })
      setKind(null)
      if (failed.length) Alert.alert(cm('cm.new'), cm('cm.imageFailed'))
      router.push({ pathname: '/circle/[id]', params: { id: c.id } })
    } catch (e) { failAlert(cm, e) } finally { setSubmitting(false); setProgress(null) }
  }
  const form = <CommunityForm visible={kind !== null} onClose={() => { if (!submitting) setKind(null) }} onSubmit={(r) => void create(r)} submitting={submitting} progress={progress} />
  return { open: (k?: string) => setKind(k ?? 'OTHER'), form }
}
