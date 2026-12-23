import { Platform } from 'react-native'
import * as Speech from 'expo-speech'
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition'
import { supportsLang, sttPlan, type SttPlan } from './captionPolicy'

/**
 * What THIS phone can actually do, checked at runtime (results cached for the app session):
 *  - speech recognition for a language — asked of the recogniser captions really use (the phone's default
 *    speech service, online + offline languages), not only the offline one (TC-127: that reported Telugu
 *    and Hindi as missing on phones where Google recognises them fine online),
 *  - which languages are installed for offline use (those can run continuously with punctuation),
 *  - a text-to-speech voice for a language.
 */
type SttInfo = { all: string[] | null; onDevice: string[] | null }
let stt: Promise<SttInfo> | null = null
let ttsLangs: Promise<string[]> | null = null

function loadStt(): Promise<SttInfo> {
  if (!stt) stt = (async () => {
    try {
      if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) return { all: [], onDevice: [] }
      let pkg = ''
      try { pkg = ExpoSpeechRecognitionModule.getDefaultRecognitionService().packageName } catch { pkg = '' }
      // The default service (usually Google): online + offline languages.
      const service = pkg
        ? await ExpoSpeechRecognitionModule.getSupportedLocales({ androidRecognitionServicePackage: pkg }).catch(() => null)
        : null
      // The on-device recogniser: what is installed offline.
      const local = await ExpoSpeechRecognitionModule.getSupportedLocales({}).catch(() => null)
      const all = [...(service?.locales ?? []), ...(local?.locales ?? [])]
      const onDevice = local ? [...local.installedLocales, ...(service?.installedLocales ?? [])] : null
      // Empty = the phone can't tell us (Android 12 and older, or the service didn't answer): unknown, try.
      return { all: all.length ? all : null, onDevice }
    } catch { return { all: null, onDevice: null } }
  })()
  return stt
}

/** true / false, or null when the phone can't tell us (we'll try and report errors honestly). */
export async function canRecognise(lang: string): Promise<boolean | null> {
  const info = await loadStt()
  if (info.all === null) return null
  return supportsLang(info.all, lang)
}

/** How to run the recogniser for this language on this phone. */
export async function planFor(lang: string, forceClassic = false): Promise<SttPlan> {
  if (Platform.OS !== 'android') return { ...sttPlan(lang, null, 0), continuous: true, punctuation: true } // iOS: as before
  const info = await loadStt()
  return sttPlan(lang, info.onDevice, Number(Platform.Version), forceClassic)
}

export async function canSpeak(lang: string): Promise<boolean> {
  if (!ttsLangs) ttsLangs = Speech.getAvailableVoicesAsync().then((v) => v.map((x) => x.language.toLowerCase())).catch(() => [])
  const list = await ttsLangs
  return list.some((l) => l.split(/[-_]/)[0] === lang)
}
