// Pure (no React Native) so it can be unit-tested.
/** 28 Dec: at most this many acks per socket frame (~4 KB; the server's WebSocket text frames were limited to 8 KB). */
export const ACK_FRAME = 50
/** The server takes at most this many acks per REST request (@Size(max = 500)). */
export const ACK_REQUEST = 500
/** Split acks into groups of at most `n`. */
export function ackChunks<T>(acks: readonly T[], n: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < acks.length; i += n) out.push(acks.slice(i, i + n))
  return out
}
