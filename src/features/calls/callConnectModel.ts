/**
 * Pure rules for getting a 1:1 call from "accepted" to "connected" and for the caller's
 * "Calling…" → "Ringing" switch. No React Native here, so it is unit-tested (test/qa1109-call.test.ts).
 */

// ---------------------------------------------------------------- video: camera publishing

/** One way to publish the camera; tried in order until one works. */
export interface CameraAttempt { resolution: 'h720' | 'h360'; simulcast: boolean }

/**
 * Full quality first (720p + simulcast layers); if the phone's camera/encoder or the network refuses
 * that, a plain 360p single layer. When both fail the call carries on with voice only — a camera
 * problem must never take the whole call down (it used to: see LiveKitSession.connect).
 */
export function cameraAttempts(): CameraAttempt[] {
  return [{ resolution: 'h720', simulcast: true }, { resolution: 'h360', simulcast: false }]
}

/** P2P fallback: what getUserMedia asks for, in order (video calls fall back to voice). */
/**
 * 18 Dec (owner: "video clarity is missing"): ask the camera for 720p at 30 fps (it used to take the default,
 * 640×480), then the default, then voice only.
 */
export const P2P_HD_VIDEO = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: 'user' } as const
export function p2pMediaAttempts(media: 'AUDIO' | 'VIDEO'): { audio: true; video: boolean | typeof P2P_HD_VIDEO }[] {
  return media === 'VIDEO' ? [{ audio: true, video: P2P_HD_VIDEO }, { audio: true, video: true }, { audio: true, video: false }] : [{ audio: true, video: false }]
}

/** 18 Dec: ExiWave's screen shows over the lock screen while a call rings, dials or is on. */
export function callShowsOverLock(phase: string): boolean {
  return phase === 'incoming' || phase === 'outgoing' || phase === 'active'
}

/** Which video layer to receive: full quality for a 1:1 call or a shared screen, medium when 3+ people show. */
export function videoQualityFor(remoteCount: number, screenShare: boolean): 'high' | 'medium' {
  return screenShare || remoteCount <= 1 ? 'high' : 'medium'
}

/**
 * The phone that joins the LiveKit room second (the callee) never gets a ParticipantConnected event
 * for the caller, who is already there. It must count the caller as joined straight after the room
 * connects — not after its own microphone and camera are published, which for video takes seconds and
 * can fail, leaving the screen on "Connecting…".
 */
export function peerPresentAfterJoin(remoteParticipants: number): boolean { return remoteParticipants > 0 }

/** Joining the call's room failed (network blip, token race): try once more while the call is still up. */
export const JOIN_RETRY_DELAY_MS = 1500
export function shouldRetryJoin(attempt: number, phase: string, sameCall: boolean): boolean {
  return attempt < 1 && sameCall && (phase === 'active' || phase === 'outgoing')
}

// ---------------------------------------------------------------- remote alerting ("Ringing")

/** Callee: report "this phone is ringing" again after these delays if the first report failed. */
export const RINGING_RETRY_MS = [2000, 5000] as const

/** A failed ringing report is worth retrying (network / server error), not when the call is gone. */
export function retryRingingReport(status: number | null | undefined): boolean {
  if (status === null || status === undefined) return true // no response: network
  return status >= 500 || status === 408 || status === 429
}

/** Caller: switch "Calling…" to "Ringing" from a poll of the call (when the socket frame was missed). */
export function alertingFromPoll(s: { phase: string; alerting: boolean; sameCall: boolean; alertedAt: string | null | undefined }): boolean {
  return s.phase === 'outgoing' && s.sameCall && !s.alerting && !!s.alertedAt
}

/** Caller polls while on "Calling…": soon after dialling, then every few seconds until it rings or ends. */
export const ALERT_POLL_FIRST_MS = 2500
export const ALERT_POLL_EVERY_MS = 4000
export const ALERT_POLL_MAX = 10
