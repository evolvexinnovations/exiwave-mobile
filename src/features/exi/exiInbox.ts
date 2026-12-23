import AsyncStorage from '@react-native-async-storage/async-storage'
import type { AssistantResult } from '../../modules/types'
import type { Turn } from './ui/TurnBubble'

/**
 * Hands a Hey Exi panel answer that has something to look at (a created picture) to the Exi chat, so it is
 * kept with the rest of the conversation. The open Exi screen receives it live; otherwise it's appended to
 * the saved conversation (same storage key as the Exi screen) and shows up next time it opens.
 */
export const EXI_TURNS_KEY = 'exiwave.exi.turns'
type Listener = (turns: Turn[]) => void
let listener: Listener | null = null

export function onExiInbox(l: Listener): () => void {
  listener = l
  return () => { if (listener === l) listener = null }
}

export async function deliverToExiChat(question: string, result: AssistantResult): Promise<void> {
  const now = Date.now()
  const id = () => Math.random().toString(36).slice(2)
  const turns: Turn[] = [
    { id: id(), from: 'me', text: question, at: now },
    { id: id(), from: 'exi', text: result.message || '', at: now + 1, result: { ...result, confirmationId: null } }
  ]
  if (listener) { listener(turns); return }
  try {
    const raw = await AsyncStorage.getItem(EXI_TURNS_KEY)
    const saved = raw ? (JSON.parse(raw) as Turn[]) : []
    await AsyncStorage.setItem(EXI_TURNS_KEY, JSON.stringify([...(Array.isArray(saved) ? saved : []), ...turns].slice(-40)))
  } catch { /* storage unavailable: the picture is still in the app folder */ }
}
