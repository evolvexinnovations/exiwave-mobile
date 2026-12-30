import nacl from 'tweetnacl'
import { secretboxAsync, secretboxOpenAsync, nativeSealFile, nativeOpenFile } from '../../core/crypto/secretboxCore'
import { encodeBase64, decodeBase64 } from 'tweetnacl-util'

/**
 * End-to-end encryption for chat attachments (photos, videos, voice notes, files).
 *
 * The bytes are sealed on the phone with a fresh random XSalsa20-Poly1305 key (TweetNaCl secretbox,
 * the same primitive messages and status media use). Only the ciphertext goes to the relay, under a
 * neutral name and type, so the server never sees the content, the real file name or the real type.
 * The key and nonce travel inside the message body, which is already end-to-end encrypted to each
 * recipient device. Messages without a key (sent by older app versions) are read as before.
 */
// The secure random source is installed once for the app by core/crypto/keystore (expo-crypto);
// keeping this module free of native imports lets it run in unit tests.

export type MediaSeal = { cipher: Uint8Array; mediaKey: string; mediaNonce: string }

/** Name and type the relay sees for every encrypted attachment. */
export const SEALED_NAME = 'attachment.bin'
export const SEALED_TYPE = 'application/octet-stream'

export function sealMedia(plain: Uint8Array): MediaSeal {
  const key = nacl.randomBytes(nacl.secretbox.keyLength)
  const nonce = nacl.randomBytes(nacl.secretbox.nonceLength)
  return { cipher: nacl.secretbox(plain, nonce, key), mediaKey: encodeBase64(key), mediaNonce: encodeBase64(nonce) }
}

/** sealMedia off the JS thread (native when available): for anything large, e.g. videos. */
export async function sealMediaAsync(plain: Uint8Array): Promise<MediaSeal> {
  const key = nacl.randomBytes(nacl.secretbox.keyLength)
  const nonce = nacl.randomBytes(nacl.secretbox.nonceLength)
  return { cipher: await secretboxAsync(plain, nonce, key), mediaKey: encodeBase64(key), mediaNonce: encodeBase64(nonce) }
}

/** openMediaBytes off the JS thread (native when available). */
export async function openMediaBytesAsync(cipher: Uint8Array, mediaKey: string, mediaNonce: string): Promise<Uint8Array | null> {
  try { return await secretboxOpenAsync(cipher, decodeBase64(mediaNonce), decodeBase64(mediaKey)) } catch { return null }
}

/** null if the key is wrong or the bytes were tampered with. */
export function openMediaBytes(cipher: Uint8Array, mediaKey: string, mediaNonce: string): Uint8Array | null {
  try {
    const key = decodeBase64(mediaKey), nonce = decodeBase64(mediaNonce)
    if (key.length !== nacl.secretbox.keyLength || nonce.length !== nacl.secretbox.nonceLength) return null
    return nacl.secretbox.open(cipher, nonce, key)
  } catch { return null }
}

/**
 * 21 Dec (file/PDF crash: out of memory). Large attachments never go through memory whole: sealed file → file by
 * the app's native code (same format as sealMediaAsync). null = this build has no native file sealing.
 */
export async function sealFileAsync(srcUri: string, outUri: string): Promise<{ size: number; mediaKey: string; mediaNonce: string } | null> {
  const fn = nativeSealFile()
  if (typeof fn !== 'function') return null
  const key = nacl.randomBytes(nacl.secretbox.keyLength)
  const nonce = nacl.randomBytes(nacl.secretbox.nonceLength)
  const size = await fn(srcUri, outUri, nonce, key)
  return { size, mediaKey: encodeBase64(key), mediaNonce: encodeBase64(nonce) }
}

/** Open a sealed file into another file. true = opened; false = wrong key / changed bytes; null = not available. */
export async function openFileAsync(cipherUri: string, outUri: string, mediaKey: string, mediaNonce: string): Promise<boolean | null> {
  const fn = nativeOpenFile()
  if (typeof fn !== 'function') return null
  try {
    const key = decodeBase64(mediaKey), nonce = decodeBase64(mediaNonce)
    if (key.length !== nacl.secretbox.keyLength || nonce.length !== nacl.secretbox.nonceLength) return false
    return await fn(cipherUri, outUri, nonce, key)
  } catch { return false }
}

export function hasNativeFileOpen(): boolean { return typeof nativeOpenFile() === 'function' }
