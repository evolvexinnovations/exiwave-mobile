import { setAudioModeAsync } from 'expo-audio'
import { soundPlan, type SoundPlayer } from './videoSoundModel'
export { soundPlan, type SoundPlayer }

/**
 * QA TC-151 B (30 Nov): "the video preview plays without audible audio".
 *
 * Root cause: expo-video players never touch the phone's audio mode. After a call, a voice note / voice
 * status recording, Hey Exi or captions, Android is often still in communication mode (call volume,
 * possibly the earpiece) with ExiWave not holding media audio focus — the preview then plays "silently"
 * (very low on the call stream or through the earpiece). Video notes already fixed this for themselves;
 * this is the shared version for the status editor preview and the status viewer:
 *  - not in a call: normal loudspeaker media playback, and the player takes audio focus (other apps' music
 *    pauses, like any video player);
 *  - in a call: nothing is changed (the call keeps its audio), the video only mixes in.
 */
export async function prepareVideoSound(p: SoundPlayer, callPhase: string | null | undefined): Promise<void> {
  const plan = soundPlan(callPhase)
  if (plan.setMediaMode) {
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, shouldRouteThroughEarpiece: false }).catch(() => {})
  }
  try {
    p.audioMixingMode = plan.mixing
    if (!p.muted && p.volume <= 0) p.volume = 1
  } catch { /* player released */ }
}
