import { AppState, Platform } from 'react-native'
import { ExiCalls } from '../../../modules/exi-calls'
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio'
import { useAppPrefs } from '../../core/prefs/appPrefs'

/**
 * Conversation tones (WhatsApp-style): a soft "pop" when you send a message and a gentle "ding-dong"
 * when a message arrives in the chat you have open. Short local WAVs (scripts/gen-chat-tones.py),
 * one preloaded player each, only while the app is in the foreground, and switchable in
 * Settings → Notifications → Conversation tones.
 */
const FILES = { sent: require('../../../assets/sounds/sent.wav'), received: require('../../../assets/sounds/received.wav') }
const players: Partial<Record<keyof typeof FILES, AudioPlayer>> = {}
let lastReceived = 0

async function play(kind: keyof typeof FILES) {
  if (!useAppPrefs.getState().chatTones) return
  if (AppState.currentState !== 'active') return
  // 29 Dec (tester row 46: "notification sounds play even when the phone is in Silent mode"): these in-app tones go
  // through the media volume, which Silent mode doesn't mute - so they follow the phone's sound mode themselves.
  if (Platform.OS === 'android') {
    const mode = ExiCalls.ringerMode?.()
    if (mode === 'silent' || mode === 'vibrate') return
  }
  try {
    // 10 Dec (owner): "notification sound should not come when phone is in silent mode" - voice-note and
    // video playback elsewhere put expo-audio's GLOBAL session into playsInSilentMode:true and leave it
    // there, so this in-app tone would otherwise keep sounding through the silent switch too. Reset it
    // just for this ding, every time, so it never inherits that from whatever played last.
    await setAudioModeAsync({ playsInSilentMode: false }).catch(() => {})
    const p = players[kind] ?? (players[kind] = createAudioPlayer(FILES[kind]))
    p.volume = kind === 'sent' ? 0.6 : 0.7
    void p.seekTo(0)
    p.play()
  } catch { /* audio unavailable: stay silent */ }
}

export function playSentTone() { void play('sent') }

/** A burst of messages (sync after reconnect) rings once, not once per message. */
export function playReceivedTone() {
  const now = Date.now()
  if (now - lastReceived < 900) return
  lastReceived = now
  void play('received')
}
