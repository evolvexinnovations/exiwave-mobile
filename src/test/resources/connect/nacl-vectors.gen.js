// Generates NaCl/X3DH interop vectors from the mobile app's own e2ee construction (tweetnacl).
const nacl = require('tweetnacl'); const u = require('tweetnacl-util')
const b64 = u.encodeBase64, d64 = u.decodeBase64
const seed = (n) => { const a = new Uint8Array(32); for (let i = 0; i < 32; i++) a[i] = (n * 31 + i * 7) & 255; return a }
const KDF_PREFIX = new Uint8Array(32).fill(0xff)
function kdf(dhs) { let len = 32; for (const d of dhs) len += d.length; const buf = new Uint8Array(len); buf.set(KDF_PREFIX, 0); let o = 32; for (const d of dhs) { buf.set(d, o); o += d.length } return nacl.hash(buf).slice(0, 32) }
function identity(n) { return { box: nacl.box.keyPair.fromSecretKey(seed(n)), sign: nacl.sign.keyPair.fromSeed(seed(n + 1)) } }
function spk(id, n) { const kp = nacl.box.keyPair.fromSecretKey(seed(n)); return { kp, sig: nacl.sign.detached(kp.publicKey, id.sign.secretKey) } }
function bundle(id, s, kv) { return { ikBox: id.box.publicKey, ikSign: id.sign.publicKey, spkPub: s.kp.publicKey, spkSig: s.sig, keyVersion: kv, otkId: null, otkPub: null } }
function sealWith(my, b, plaintext, ephSk, nonce) {
  if (!nacl.sign.detached.verify(b.spkPub, b.spkSig, b.ikSign)) throw new Error('bad spk')
  const eph = nacl.box.keyPair.fromSecretKey(ephSk)
  const dhs = [nacl.scalarMult(my.box.secretKey, b.spkPub), nacl.scalarMult(eph.secretKey, b.ikBox), nacl.scalarMult(eph.secretKey, b.spkPub)]
  const key = kdf(dhs)
  const header = { v: 1, ik: b64(my.box.publicKey), ek: b64(eph.publicKey), otk: b.otkId, kv: b.keyVersion }
  const ct = nacl.secretbox(u.decodeUTF8(plaintext), nonce, key)
  return b64(u.decodeUTF8(JSON.stringify({ ...header, n: b64(nonce), c: b64(ct) })))
}
const agent = identity(10), agentSpk = spk(agent, 12)
const customer = identity(20), customerSpk = spk(customer, 22)
const plaintexts = ['{"text":"Hi","sentAt":"2026-10-29T10:00:00.000Z"}', '{"text":"నమస్కారం 👋 வணக்கம் नमस्ते","sentAt":"2026-10-29T10:00:01.000Z"}', '']
const out = {
  agent: { ikBoxSk: b64(agent.box.secretKey), ikSignSeed: b64(seed(11)), spkSk: b64(seed(12)),
           identityKey: b64(agent.box.publicKey) + '.' + b64(agent.sign.publicKey), signedPrekey: b64(agentSpk.kp.publicKey) + '.' + b64(agentSpk.sig) },
  customer: { identityKey: b64(customer.box.publicKey) + '.' + b64(customer.sign.publicKey), signedPrekey: b64(customerSpk.kp.publicKey) + '.' + b64(customerSpk.sig),
              ikBoxSk: b64(customer.box.secretKey), spkSk: b64(seed(22)) },
  toAgent: plaintexts.map((p, i) => ({ plaintext: p, sealed: sealWith(customer, bundle(agent, agentSpk, 3), p, seed(40 + i), seed(50 + i).slice(0, 24)) })),
  // Agent → customer with fixed ephemeral + nonce: Java must reproduce these strings byte for byte.
  toCustomer: plaintexts.map((p, i) => ({ plaintext: p, ephSk: b64(seed(60 + i)), nonce: b64(seed(70 + i).slice(0, 24)), keyVersion: 1,
                                          sealed: sealWith(agent, bundle(customer, customerSpk, 1), p, seed(60 + i), seed(70 + i).slice(0, 24)) })),
}
// A tampered ciphertext must fail to open.
const t = JSON.parse(u.encodeUTF8(d64(out.toAgent[0].sealed))); const c = d64(t.c); c[c.length - 1] ^= 1; t.c = b64(c)
out.tampered = b64(u.decodeUTF8(JSON.stringify(t)))
process.stdout.write(JSON.stringify(out, null, 2))
