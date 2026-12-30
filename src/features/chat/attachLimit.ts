/** 5 Dec (owner): at most 10 photos/videos/files per send, on the phone as on ExiWave Web — with a clear message. */
export const MAX_MEDIA_PER_SEND = 10
export function capMedia<T>(items: readonly T[]): { kept: T[]; dropped: number } {
  return { kept: items.slice(0, MAX_MEDIA_PER_SEND), dropped: Math.max(0, items.length - MAX_MEDIA_PER_SEND) }
}
