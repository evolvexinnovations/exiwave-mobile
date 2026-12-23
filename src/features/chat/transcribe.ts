import { Platform } from 'react-native'
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { useRound8Store } from './round8Store'
import { joinTranscript, transcriptErrorKind } from './round8Model'

/**
 * Voice message transcripts, made ON THIS PHONE with the system speech recogniser reading the saved
 * voice-note file (on-device recognition; nothing is uploaded by ExiWave). Cached per message id.
 * Android needs 13+ and the language's offline speech model; otherwise the result is "not supported
 * on this phone". One transcript at a time (the recogniser is shared with Exi and call captions).
 */
let busy = false
const LOCALES: Record<string, string> = { en: 'en-US', te: 'te-IN', ta: 'ta-IN', hi: 'hi-IN' }

export function transcriptionBusy(): boolean { return busy }

export async function transcribeVoiceNote(messageId: string, fileUri: string): Promise<void> {
  const st = useRound8Store.getState()
  if (busy) throw new Error('busy')
  busy = true
  st.setTranscript(messageId, { status: 'working' })
  const finish = (t: Parameters<typeof st.setTranscript>[1]) => { busy = false; useRound8Store.getState().setTranscript(messageId, t) }
  try {
    if (!ExpoSpeechRecognitionModule.isRecognitionAvailable() || (Platform.OS === 'android' && Number(Platform.Version) < 33)) { finish({ status: 'unsupported' }); return }
    const onDevice = ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()
    if (!onDevice) { finish({ status: 'unsupported' }); return }
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync()
    if (!perm.granted) { finish({ status: 'denied' }); return }
    const lang = LOCALES[useAppPrefs.getState().language] ?? 'en-US'
    const text = await new Promise<string>((resolve, reject) => {
      const finals: string[] = []
      let latest = ''
      const subs = [
        ExpoSpeechRecognitionModule.addListener('result', (ev) => {
          const t = ev.results[0]?.transcript ?? ''
          if (ev.isFinal) finals.push(t); else latest = t
        }),
        ExpoSpeechRecognitionModule.addListener('error', (ev) => { cleanup(); reject(new Error(ev.error)) }),
        ExpoSpeechRecognitionModule.addListener('end', () => { cleanup(); resolve(joinTranscript(finals.length ? finals : [latest])) })
      ]
      const timer = setTimeout(() => { try { ExpoSpeechRecognitionModule.stop() } catch { /* ignore */ } }, 3 * 60_000)
      function cleanup() { clearTimeout(timer); for (const s of subs) s.remove() }
      try {
        ExpoSpeechRecognitionModule.start({
          lang,
          interimResults: true,
          continuous: true,
          addsPunctuation: true,
          requiresOnDeviceRecognition: true,
          audioSource: { uri: fileUri }
        })
      } catch (e) { cleanup(); reject(e instanceof Error ? e : new Error('failed')) }
    })
    finish(text ? { status: 'done', text } : { status: 'empty' })
  } catch (e) {
    finish({ status: transcriptErrorKind(e instanceof Error ? e.message : undefined) })
  }
}
