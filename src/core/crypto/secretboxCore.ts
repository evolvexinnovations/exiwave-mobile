import nacl from 'tweetnacl'

/**
 * tweetnacl secretbox (XSalsa20-Poly1305) for media, off the JS thread when the app's native code has it
 * (2 Dec: on the phone tweetnacl runs in Hermes without a JIT — ≈1–3 MB/s — so a 10-second video froze the
 * screen for seconds while it was sealed or opened). The native version (NaclSecretbox.kt) gives the same bytes;
 * small inputs, older app builds and any native error use tweetnacl as before.
 */
export const NATIVE_MIN_BYTES = 64 * 1024

export type SecretboxNative = {
  seal?: (m: Uint8Array, n: Uint8Array, k: Uint8Array) => Promise<Uint8Array>
  open?: (b: Uint8Array, n: Uint8Array, k: Uint8Array) => Promise<Uint8Array | null>
  /** 21 Dec: file → file (file:// URIs), a piece at a time — large attachments never sit in memory whole. */
  sealFile?: (input: string, output: string, n: Uint8Array, k: Uint8Array) => Promise<number>
  openFile?: (input: string, output: string, n: Uint8Array, k: Uint8Array) => Promise<boolean>
}
let provider: () => SecretboxNative = () => ({})
/** Set once at start-up (secretboxFast.ts) — and by tests. */
export function setSecretboxNative(p: () => SecretboxNative) { provider = p }
const nativeSeal = () => provider().seal
const nativeOpen = () => provider().open
export const nativeSealFile = () => provider().sealFile
export const nativeOpenFile = () => provider().openFile

export async function secretboxAsync(msg: Uint8Array, nonce: Uint8Array, key: Uint8Array): Promise<Uint8Array> {
  const seal = msg.length >= NATIVE_MIN_BYTES ? nativeSeal() : undefined
  if (seal) {
    try {
      const out = await seal(msg, nonce, key)
      if (out instanceof Uint8Array && out.length === msg.length + nacl.secretbox.overheadLength) return out
    } catch { /* fall back below */ }
  }
  return nacl.secretbox(msg, nonce, key)
}

/** null when the key is wrong or the bytes were changed. */
export async function secretboxOpenAsync(box: Uint8Array, nonce: Uint8Array, key: Uint8Array): Promise<Uint8Array | null> {
  if (key.length !== nacl.secretbox.keyLength || nonce.length !== nacl.secretbox.nonceLength) return null
  const open = box.length >= NATIVE_MIN_BYTES ? nativeOpen() : undefined
  if (open) {
    try {
      const out = await open(box, nonce, key)
      if (out === null) return null // authentic failure: tweetnacl would refuse it too
      if (out instanceof Uint8Array && out.length === box.length - nacl.secretbox.overheadLength) return out
    } catch { /* fall back below */ }
  }
  try { return nacl.secretbox.open(box, nonce, key) } catch { return null }
}
