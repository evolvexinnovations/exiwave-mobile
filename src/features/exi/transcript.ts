/**
 * Clean up what the speech engine heard before Exi acts on it. Google's recogniser doesn't know the word
 * "Exi", so "Hey Exi, call Mom" comes back as "sexy call Mom", "hey sexy …", "hey XC …", "hey exit …".
 * A leading wake phrase is never part of the request, so it is removed — only at the very start, and the
 * ambiguous sound-alikes ("exit", "XC", …) only right after "hey", so normal sentences are left alone.
 */
const SEP = '[\\s,.!?:;-]*'
const WITH_HEY = new RegExp(`^\\s*(?:ok(?:ay)?\\s+)?(?:hey|hay|hi|hello|a|ay|eh)[\\s,]+(?:exi|exie|exy|exxy|sexy|sexi|sexie|eksi|eksy|ixi|xi|x\\s?e|x\\s?c|exit|exe|axi|eggsy|eggs\\s?e|excy|ex\\s?e)(?:\\s+wave)?\\b${SEP}`, 'i')
const ALONE = new RegExp(`^\\s*(?:exi|exie|exy|exxy|sexy|sexi|sexie|eksi|eksy)(?:\\s+wave)?\\b${SEP}`, 'i')

export function stripWakePhrase(text: string): string {
  const t = (text ?? '').trim()
  const m = WITH_HEY.exec(t) ?? ALONE.exec(t)
  return m ? t.slice(m[0].length).trim() : t
}

/** Words the recogniser should prefer (Android 13+ / iOS biasing). */
export const EXI_BIAS = ['Exi', 'Hey Exi', 'ExiWave', 'remind me', 'set an alarm', 'call', 'video call', 'YouTube', 'Spotify', 'play']
