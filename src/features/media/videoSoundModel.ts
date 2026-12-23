/** Pure part of videoSound (unit-tested): what to do with the phone's audio before a video plays with sound. */
export type SoundPlayer = { audioMixingMode: 'auto' | 'mixWithOthers' | 'duckOthers' | 'doNotMix'; volume: number; muted: boolean }

export function soundPlan(callPhase: string | null | undefined): { setMediaMode: boolean; mixing: SoundPlayer['audioMixingMode'] } {
  const inCall = !!callPhase && callPhase !== 'idle' && callPhase !== 'ended'
  return { setMediaMode: !inCall, mixing: inCall ? 'mixWithOthers' : 'doNotMix' }
}

