/**
 * Pure: the sentence a person reads when voice recognition can't run (TC-87 D). Never the raw engine code
 * or a stack trace. Used by the Exi tab, the floating Hey Exi panel and the "Hey Exi" switch.
 *
 * Engine codes come from expo-speech-recognition (Android SpeechRecognizer) and from the wake service's
 * micState (ExiWakeService): permission | busy | unsupported | interrupted.
 */
export type VoiceProblem = 'permission' | 'micUnavailable' | 'init' | 'interrupted' | 'network' | 'language'

export function voiceProblem(code: string | null | undefined): VoiceProblem {
  switch (code) {
    case 'not-allowed': case 'service-not-allowed': case 'permission': return 'permission'
    case 'audio-capture': case 'busy': return 'micUnavailable'
    case 'interrupted': return 'interrupted'
    case 'network': return 'network'
    case 'language-not-supported': return 'language'
    default: return 'init'   // client, unknown, unsupported, bad-grammar, anything new
  }
}

/** Pure: what the wake service's micState means for the person, or null when all is well. */
export function wakeMicProblem(state: string | null | undefined): VoiceProblem | null {
  if (!state || state === 'ok') return null
  if (state === 'permission') return 'permission'
  if (state === 'busy') return 'micUnavailable'
  if (state === 'interrupted') return null   // retrying on its own; nothing to say
  return 'init'
}
