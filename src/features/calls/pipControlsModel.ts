/**
 * 22 Dec (owner): "Mini Screen" on a video call shrinks the call into Android's floating window over the
 * home screen and other apps (WhatsApp-style), with Mute / Camera / End buttons on the window itself.
 * Where the floating window can't be used (not supported, or switched off for ExiWave) it falls back to the
 * small window inside ExiWave.
 */
export type MiniTarget = 'system' | 'inApp'

export function miniScreenTarget(p: { android: boolean; pipSupported: boolean; pipAllowed: boolean }): MiniTarget {
  return p.android && p.pipSupported && p.pipAllowed ? 'system' : 'inApp'
}

export type PipAction = 'mute' | 'video' | 'end'
export type PipCallControls = { toggleMute: () => unknown; toggleCamera: () => unknown; hangUp: () => unknown }

/** What a tap on one of the floating window's buttons does. Unknown values do nothing. */
export function runPipAction(action: string | null | undefined, call: PipCallControls): PipAction | null {
  if (action === 'mute') { void call.toggleMute(); return 'mute' }
  if (action === 'video') { void call.toggleCamera(); return 'video' }
  if (action === 'end') { void call.hangUp(); return 'end' }
  return null
}
