import { useEffect, useRef, useState } from 'react'
import { View, Pressable, Alert } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { File } from 'expo-file-system'
import { useAudioRecorder, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync } from 'expo-audio'
import { Txt } from '../../ui/components'
import { useParT } from '../../core/i18n/extra/parity'
import { dbToLevel, packWaveform } from '../chat/voiceWave'
import { formatDuration } from '../chat/attachments'

export const MAX_VOICE_STATUS_MS = 30_000

/** Voice status: tap to record (up to 30 s), tap again to stop; hands back the clip + its waveform. */
export function VoiceStatusRecorder({ onRecorded }: { onRecorded: (d: { bytes: Uint8Array; uri: string; durationMs: number; wave: number[] }) => void }) {
  const par = useParT()
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true })
  const [rec, setRec] = useState(false)
  const [ms, setMs] = useState(0)
  const [levels, setLevels] = useState<number[]>([])
  const all = useRef<number[]>([])
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)
  const stopRef = useRef<() => void>(() => {})

  async function start() {
    const p = await requestRecordingPermissionsAsync()
    if (!p.granted) { Alert.alert(par('par.vs.micNeeded')); return }
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })
    await recorder.prepareToRecordAsync()
    recorder.record()
    all.current = []; setLevels([]); setMs(0); setRec(true)
    timer.current = setInterval(() => {
      let st: ReturnType<typeof recorder.getStatus> | null = null
      try { st = recorder.getStatus() } catch { st = null }
      if (!st) return
      setMs(st.durationMillis)
      all.current.push(dbToLevel(st.metering)); setLevels(all.current.slice(-40))
      if (st.durationMillis >= MAX_VOICE_STATUS_MS) stopRef.current()
    }, 100)
  }
  async function stop() {
    if (timer.current) { clearInterval(timer.current); timer.current = null }
    setRec(false)
    let durationMs = ms
    try { durationMs = recorder.getStatus().durationMillis || ms } catch { /* keep */ }
    await recorder.stop()
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {})
    const uri = recorder.uri
    if (!uri) return
    const bytes = await new File(uri).bytes()
    if (bytes.length) onRecorded({ bytes, uri, durationMs: Math.min(durationMs, MAX_VOICE_STATUS_MS), wave: packWaveform(all.current) })
  }
  useEffect(() => { stopRef.current = () => { void stop() } })
  useEffect(() => () => { if (timer.current) clearInterval(timer.current) }, [])

  return (
    <View style={{ alignItems: 'center', gap: 18 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 60 }}>
        {(levels.length ? levels : Array.from({ length: 24 }, () => 0.05)).map((l, i) => <View key={i} style={{ width: 4, height: Math.round(6 + l * 54), borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.9)' }} />)}
      </View>
      <Txt color="#fff" weight="800" size="xl">{formatDuration(ms)} / 0:30</Txt>
      <Pressable onPress={() => void (rec ? stop() : start())} accessibilityRole="button" accessibilityLabel={par(rec ? 'par.vn.preview' : 'par.vs.record')}
        style={({ pressed }) => [{ width: 88, height: 88, borderRadius: 44, backgroundColor: rec ? '#EF4444' : 'rgba(255,255,255,0.95)', alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.8 }]}>
        <Ionicons name={rec ? 'stop' : 'mic'} size={40} color={rec ? '#fff' : '#0F172A'} />
      </Pressable>
      <Txt color="rgba(255,255,255,0.85)" size="sm">{par(rec ? 'par.vs.tapStop' : 'par.vs.tapRecord')}</Txt>
    </View>
  )
}
