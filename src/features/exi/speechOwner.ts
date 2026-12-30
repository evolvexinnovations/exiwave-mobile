/**
 * The phone has ONE speech recogniser and its events go to every listener in the app. Whoever
 * started it owns the results: Exi ignores what call captions hear (and vice versa), so a caption
 * can never be taken as an Exi command. 'exiPanel' = the floating "Hey Exi" panel (features/exi/panel).
 */
export type SpeechOwner = 'exi' | 'exiPanel' | 'captions' | null
let owner: SpeechOwner = null
export function claimSpeech(o: Exclude<SpeechOwner, null>): void { owner = o }
export function releaseSpeech(o: Exclude<SpeechOwner, null>): void { if (owner === o) owner = null }
export function speechOwner(): SpeechOwner { return owner }
