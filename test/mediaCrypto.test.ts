import assert from 'node:assert'
import { sealMedia, openMediaBytes, SEALED_NAME, SEALED_TYPE } from '../src/features/chat/mediaCrypto'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

const plain = new Uint8Array(4096).map((_, i) => (i * 31) % 251)
const s = sealMedia(plain)
assert.notDeepStrictEqual(Buffer.from(s.cipher.subarray(0, plain.length)), Buffer.from(plain)); ok('the relay copy is not the plain bytes')
assert.strictEqual(s.cipher.length, plain.length + 16); ok('ciphertext = plaintext + 16-byte tag (declared size must use this)')
assert.deepStrictEqual(openMediaBytes(s.cipher, s.mediaKey, s.mediaNonce), plain); ok('the key in the message opens it')
const tampered = s.cipher.slice(); tampered[10] ^= 1
assert.strictEqual(openMediaBytes(tampered, s.mediaKey, s.mediaNonce), null); ok('a tampered file is refused')
const other = sealMedia(plain)
assert.strictEqual(openMediaBytes(s.cipher, other.mediaKey, s.mediaNonce), null); ok('a different key cannot open it')
assert.notStrictEqual(other.mediaKey, s.mediaKey); ok('every attachment gets a fresh key')
assert.strictEqual(openMediaBytes(s.cipher, 'bad', 'bad'), null); ok('junk keys are refused, never thrown')
assert.strictEqual(SEALED_NAME, 'attachment.bin'); assert.strictEqual(SEALED_TYPE, 'application/octet-stream'); ok('the relay sees a neutral name and type')
console.log(`attachment encryption: ${n} checks passed`)
