package com.evolvex.exiwave.calls

/**
 * NaCl secretbox (XSalsa20-Poly1305), byte-for-byte the same as tweetnacl's nacl.secretbox / secretbox.open:
 * output = 16-byte Poly1305 tag ‖ ciphertext. Exists only for speed (2 Dec, "10-second video takes long"): on the
 * phone, tweetnacl runs in Hermes without a JIT (≈1–3 MB/s) and blocks the screen; here ART compiles it.
 * Same key, nonce and format, so either side can open what the other sealed.
 */
object NaclSecretbox {
    private const val MASK26 = 0x3ffffffL

    private fun le32(b: ByteArray, o: Int): Int =
        (b[o].toInt() and 0xff) or ((b[o + 1].toInt() and 0xff) shl 8) or ((b[o + 2].toInt() and 0xff) shl 16) or ((b[o + 3].toInt() and 0xff) shl 24)

    private fun ule32(b: ByteArray, o: Int): Long = le32(b, o).toLong() and 0xffffffffL

    private fun put32(b: ByteArray, o: Int, v: Int) {
        b[o] = v.toByte(); b[o + 1] = (v ushr 8).toByte(); b[o + 2] = (v ushr 16).toByte(); b[o + 3] = (v ushr 24).toByte()
    }

    /** 20 Salsa20 rounds over x (in place). */
    private fun rounds(x: IntArray) {
        var i = 0
        while (i < 10) {
            x[4] = x[4] xor Integer.rotateLeft(x[0] + x[12], 7); x[8] = x[8] xor Integer.rotateLeft(x[4] + x[0], 9)
            x[12] = x[12] xor Integer.rotateLeft(x[8] + x[4], 13); x[0] = x[0] xor Integer.rotateLeft(x[12] + x[8], 18)
            x[9] = x[9] xor Integer.rotateLeft(x[5] + x[1], 7); x[13] = x[13] xor Integer.rotateLeft(x[9] + x[5], 9)
            x[1] = x[1] xor Integer.rotateLeft(x[13] + x[9], 13); x[5] = x[5] xor Integer.rotateLeft(x[1] + x[13], 18)
            x[14] = x[14] xor Integer.rotateLeft(x[10] + x[6], 7); x[2] = x[2] xor Integer.rotateLeft(x[14] + x[10], 9)
            x[6] = x[6] xor Integer.rotateLeft(x[2] + x[14], 13); x[10] = x[10] xor Integer.rotateLeft(x[6] + x[2], 18)
            x[3] = x[3] xor Integer.rotateLeft(x[15] + x[11], 7); x[7] = x[7] xor Integer.rotateLeft(x[3] + x[15], 9)
            x[11] = x[11] xor Integer.rotateLeft(x[7] + x[3], 13); x[15] = x[15] xor Integer.rotateLeft(x[11] + x[7], 18)
            x[1] = x[1] xor Integer.rotateLeft(x[0] + x[3], 7); x[2] = x[2] xor Integer.rotateLeft(x[1] + x[0], 9)
            x[3] = x[3] xor Integer.rotateLeft(x[2] + x[1], 13); x[0] = x[0] xor Integer.rotateLeft(x[3] + x[2], 18)
            x[6] = x[6] xor Integer.rotateLeft(x[5] + x[4], 7); x[7] = x[7] xor Integer.rotateLeft(x[6] + x[5], 9)
            x[4] = x[4] xor Integer.rotateLeft(x[7] + x[6], 13); x[5] = x[5] xor Integer.rotateLeft(x[4] + x[7], 18)
            x[11] = x[11] xor Integer.rotateLeft(x[10] + x[9], 7); x[8] = x[8] xor Integer.rotateLeft(x[11] + x[10], 9)
            x[9] = x[9] xor Integer.rotateLeft(x[8] + x[11], 13); x[10] = x[10] xor Integer.rotateLeft(x[9] + x[8], 18)
            x[12] = x[12] xor Integer.rotateLeft(x[15] + x[14], 7); x[13] = x[13] xor Integer.rotateLeft(x[12] + x[15], 9)
            x[14] = x[14] xor Integer.rotateLeft(x[13] + x[12], 13); x[15] = x[15] xor Integer.rotateLeft(x[14] + x[13], 18)
            i++
        }
    }

    private val SIGMA = intArrayOf(0x61707865, 0x3320646e, 0x79622d32, 0x6b206574)

    private fun setup(state: IntArray, key: ByteArray, n0: Int, n1: Int, n2: Int, n3: Int) {
        state[0] = SIGMA[0]; state[5] = SIGMA[1]; state[10] = SIGMA[2]; state[15] = SIGMA[3]
        for (i in 0 until 4) { state[1 + i] = le32(key, 4 * i); state[11 + i] = le32(key, 16 + 4 * i) }
        state[6] = n0; state[7] = n1; state[8] = n2; state[9] = n3
    }

    /** HSalsa20(key, nonce[0..16)) → the XSalsa20 subkey. */
    private fun subkey(key: ByteArray, nonce: ByteArray): ByteArray {
        val x = IntArray(16)
        setup(x, key, le32(nonce, 0), le32(nonce, 4), le32(nonce, 8), le32(nonce, 12))
        rounds(x)
        val out = ByteArray(32)
        intArrayOf(x[0], x[5], x[10], x[15], x[6], x[7], x[8], x[9]).forEachIndexed { i, v -> put32(out, 4 * i, v) }
        return out
    }

    /**
     * XOR the XSalsa20 stream over (32 zero bytes ‖ data) and return the first 32 stream bytes (the Poly1305 key);
     * data[from, from+len) is transformed into out[outAt, …).
     */
    private fun stream(key: ByteArray, nonce: ByteArray, data: ByteArray, from: Int, len: Int, out: ByteArray, outAt: Int): ByteArray {
        val sk = subkey(key, nonce)
        val input = IntArray(16)
        setup(input, sk, le32(nonce, 16), le32(nonce, 20), 0, 0)
        val x = IntArray(16)
        val block = ByteArray(64)
        val polyKey = ByteArray(32)
        val total = 32 + len
        var pos = 0
        var counter = 0L
        while (pos < total) {
            input[8] = counter.toInt(); input[9] = (counter ushr 32).toInt()
            System.arraycopy(input, 0, x, 0, 16)
            rounds(x)
            for (i in 0 until 16) put32(block, 4 * i, x[i] + input[i])
            val n = minOf(64, total - pos)
            for (i in 0 until n) {
                val v = pos + i
                if (v < 32) polyKey[v] = block[i]
                else { val d = v - 32; out[outAt + d] = (data[from + d].toInt() xor block[i].toInt()).toByte() }
            }
            pos += n
            counter++
        }
        return polyKey
    }

    /** Poly1305 one-time authenticator (poly1305-donna, 26-bit limbs). */
    fun poly1305(m: ByteArray, off: Int, len: Int, k: ByteArray): ByteArray {
        val r0 = ule32(k, 0) and 0x3ffffffL
        val r1 = (ule32(k, 3) ushr 2) and 0x3ffff03L
        val r2 = (ule32(k, 6) ushr 4) and 0x3ffc0ffL
        val r3 = (ule32(k, 9) ushr 6) and 0x3f03fffL
        val r4 = (ule32(k, 12) ushr 8) and 0x00fffffL
        val s1 = r1 * 5; val s2 = r2 * 5; val s3 = r3 * 5; val s4 = r4 * 5
        var h0 = 0L; var h1 = 0L; var h2 = 0L; var h3 = 0L; var h4 = 0L
        val tail = ByteArray(16)
        var p = 0
        while (p < len) {
            val b: ByteArray; val o: Int; val hibit: Long
            if (len - p >= 16) { b = m; o = off + p; hibit = 1L shl 24 }
            else {
                java.util.Arrays.fill(tail, 0.toByte())
                val n = len - p
                System.arraycopy(m, off + p, tail, 0, n)
                tail[n] = 1
                b = tail; o = 0; hibit = 0L
            }
            h0 += ule32(b, o) and MASK26
            h1 += (ule32(b, o + 3) ushr 2) and MASK26
            h2 += (ule32(b, o + 6) ushr 4) and MASK26
            h3 += (ule32(b, o + 9) ushr 6) and MASK26
            h4 += (ule32(b, o + 12) ushr 8) or hibit
            val d0 = h0 * r0 + h1 * s4 + h2 * s3 + h3 * s2 + h4 * s1
            var d1 = h0 * r1 + h1 * r0 + h2 * s4 + h3 * s3 + h4 * s2
            var d2 = h0 * r2 + h1 * r1 + h2 * r0 + h3 * s4 + h4 * s3
            var d3 = h0 * r3 + h1 * r2 + h2 * r1 + h3 * r0 + h4 * s4
            var d4 = h0 * r4 + h1 * r3 + h2 * r2 + h3 * r1 + h4 * r0
            var c = d0 ushr 26; h0 = d0 and MASK26
            d1 += c; c = d1 ushr 26; h1 = d1 and MASK26
            d2 += c; c = d2 ushr 26; h2 = d2 and MASK26
            d3 += c; c = d3 ushr 26; h3 = d3 and MASK26
            d4 += c; c = d4 ushr 26; h4 = d4 and MASK26
            h0 += c * 5; c = h0 ushr 26; h0 = h0 and MASK26; h1 += c
            p += 16
        }
        var c = h1 ushr 26; h1 = h1 and MASK26
        h2 += c; c = h2 ushr 26; h2 = h2 and MASK26
        h3 += c; c = h3 ushr 26; h3 = h3 and MASK26
        h4 += c; c = h4 ushr 26; h4 = h4 and MASK26
        h0 += c * 5; c = h0 ushr 26; h0 = h0 and MASK26; h1 += c
        var g0 = h0 + 5; c = g0 ushr 26; g0 = g0 and MASK26
        var g1 = h1 + c; c = g1 ushr 26; g1 = g1 and MASK26
        var g2 = h2 + c; c = g2 ushr 26; g2 = g2 and MASK26
        var g3 = h3 + c; c = g3 ushr 26; g3 = g3 and MASK26
        val g4 = h4 + c - (1L shl 26)
        if (g4 >= 0) { h0 = g0; h1 = g1; h2 = g2; h3 = g3; h4 = g4 }
        val w0 = (h0 or (h1 shl 26)) and 0xffffffffL
        val w1 = ((h1 ushr 6) or (h2 shl 20)) and 0xffffffffL
        val w2 = ((h2 ushr 12) or (h3 shl 14)) and 0xffffffffL
        val w3 = ((h3 ushr 18) or (h4 shl 8)) and 0xffffffffL
        val out = ByteArray(16)
        var f = w0 + ule32(k, 16); put32(out, 0, f.toInt())
        f = w1 + ule32(k, 20) + (f ushr 32); put32(out, 4, f.toInt())
        f = w2 + ule32(k, 24) + (f ushr 32); put32(out, 8, f.toInt())
        f = w3 + ule32(k, 28) + (f ushr 32); put32(out, 12, f.toInt())
        return out
    }

    private fun check(nonce: ByteArray, key: ByteArray) {
        require(key.size == 32) { "key must be 32 bytes" }
        require(nonce.size == 24) { "nonce must be 24 bytes" }
    }

    /** tweetnacl nacl.secretbox(msg, nonce, key). */
    fun seal(msg: ByteArray, nonce: ByteArray, key: ByteArray): ByteArray {
        check(nonce, key)
        val out = ByteArray(16 + msg.size)
        val pk = stream(key, nonce, msg, 0, msg.size, out, 16)
        System.arraycopy(poly1305(out, 16, msg.size, pk), 0, out, 0, 16)
        return out
    }

    /** tweetnacl nacl.secretbox.open(box, nonce, key); null when the tag does not match. */
    fun open(box: ByteArray, nonce: ByteArray, key: ByteArray): ByteArray? {
        check(nonce, key)
        if (box.size < 16) return null
        val len = box.size - 16
        // Poly1305 key = first 32 stream bytes; check the tag before decrypting.
        val pk = stream(key, nonce, box, 16, 0, ByteArray(0), 0)
        val tag = poly1305(box, 16, len, pk)
        var diff = 0
        for (i in 0 until 16) diff = diff or (tag[i].toInt() xor box[i].toInt())
        if (diff != 0) return null
        val out = ByteArray(len)
        stream(key, nonce, box, 16, len, out, 0)
        return out
    }

    // ---------------------------------------------------------------- files (21 Dec: large attachments)
    //
    // The tester's file/PDF crash left an Android "crash" record but no crash report: the app ran out of memory
    // (the recorder itself needs memory to write one). A large document was held in memory several times over —
    // read whole, copied into Kotlin, sealed into another copy, then turned into a base64 string for upload.
    // These seal / open a FILE into another FILE a piece at a time: same format (tag ‖ ciphertext), same bytes
    // as seal()/open(), memory use one small buffer whatever the file size.

    /** XSalsa20 keystream from position 0, handed out in order. */
    private class XStream(key: ByteArray, nonce: ByteArray) {
        private val input = IntArray(16)
        private val x = IntArray(16)
        private val block = ByteArray(64)
        private var used = 64
        private var counter = 0L
        init { setup(input, subkey(key, nonce), le32(nonce, 16), le32(nonce, 20), 0, 0) }
        private fun refill() {
            input[8] = counter.toInt(); input[9] = (counter ushr 32).toInt()
            System.arraycopy(input, 0, x, 0, 16)
            rounds(x)
            for (i in 0 until 16) put32(block, 4 * i, x[i] + input[i])
            counter++; used = 0
        }
        fun next(): Byte { if (used == 64) refill(); return block[used++] }
        fun xor(src: ByteArray, len: Int, dst: ByteArray) { for (i in 0 until len) dst[i] = (src[i].toInt() xor next().toInt()).toByte() }
    }

    /** Poly1305 fed in pieces; gives the same tag as poly1305() over the whole message. */
    private class Poly(private val k: ByteArray) {
        private val buf = ByteArray(16)
        private var have = 0
        private var r0 = 0L; private var r1 = 0L; private var r2 = 0L; private var r3 = 0L; private var r4 = 0L
        private var h0 = 0L; private var h1 = 0L; private var h2 = 0L; private var h3 = 0L; private var h4 = 0L
        init {
            r0 = ule32(k, 0) and 0x3ffffffL; r1 = (ule32(k, 3) ushr 2) and 0x3ffff03L; r2 = (ule32(k, 6) ushr 4) and 0x3ffc0ffL
            r3 = (ule32(k, 9) ushr 6) and 0x3f03fffL; r4 = (ule32(k, 12) ushr 8) and 0x00fffffL
        }
        private fun block(b: ByteArray, o: Int, hibit: Long) {
            val s1 = r1 * 5; val s2 = r2 * 5; val s3 = r3 * 5; val s4 = r4 * 5
            h0 += ule32(b, o) and MASK26
            h1 += (ule32(b, o + 3) ushr 2) and MASK26
            h2 += (ule32(b, o + 6) ushr 4) and MASK26
            h3 += (ule32(b, o + 9) ushr 6) and MASK26
            h4 += (ule32(b, o + 12) ushr 8) or hibit
            val d0 = h0 * r0 + h1 * s4 + h2 * s3 + h3 * s2 + h4 * s1
            var d1 = h0 * r1 + h1 * r0 + h2 * s4 + h3 * s3 + h4 * s2
            var d2 = h0 * r2 + h1 * r1 + h2 * r0 + h3 * s4 + h4 * s3
            var d3 = h0 * r3 + h1 * r2 + h2 * r1 + h3 * r0 + h4 * s4
            var d4 = h0 * r4 + h1 * r3 + h2 * r2 + h3 * r1 + h4 * r0
            var c = d0 ushr 26; h0 = d0 and MASK26
            d1 += c; c = d1 ushr 26; h1 = d1 and MASK26
            d2 += c; c = d2 ushr 26; h2 = d2 and MASK26
            d3 += c; c = d3 ushr 26; h3 = d3 and MASK26
            d4 += c; c = d4 ushr 26; h4 = d4 and MASK26
            h0 += c * 5; c = h0 ushr 26; h0 = h0 and MASK26; h1 += c
        }
        fun update(m: ByteArray, off: Int, len: Int) {
            var p = off; val end = off + len
            if (have > 0) {
                val n = minOf(16 - have, end - p)
                System.arraycopy(m, p, buf, have, n); have += n; p += n
                if (have == 16) { block(buf, 0, 1L shl 24); have = 0 }
            }
            while (end - p >= 16) { block(m, p, 1L shl 24); p += 16 }
            if (p < end) { System.arraycopy(m, p, buf, 0, end - p); have = end - p }
        }
        fun finish(): ByteArray {
            if (have > 0) {
                java.util.Arrays.fill(buf, have, 16, 0.toByte()); buf[have] = 1
                block(buf, 0, 0L); have = 0
            }
            var c = h1 ushr 26; h1 = h1 and MASK26
            h2 += c; c = h2 ushr 26; h2 = h2 and MASK26
            h3 += c; c = h3 ushr 26; h3 = h3 and MASK26
            h4 += c; c = h4 ushr 26; h4 = h4 and MASK26
            h0 += c * 5; c = h0 ushr 26; h0 = h0 and MASK26; h1 += c
            var g0 = h0 + 5; c = g0 ushr 26; g0 = g0 and MASK26
            var g1 = h1 + c; c = g1 ushr 26; g1 = g1 and MASK26
            var g2 = h2 + c; c = g2 ushr 26; g2 = g2 and MASK26
            var g3 = h3 + c; c = g3 ushr 26; g3 = g3 and MASK26
            val g4 = h4 + c - (1L shl 26)
            if (g4 >= 0) { h0 = g0; h1 = g1; h2 = g2; h3 = g3; h4 = g4 }
            val w0 = (h0 or (h1 shl 26)) and 0xffffffffL
            val w1 = ((h1 ushr 6) or (h2 shl 20)) and 0xffffffffL
            val w2 = ((h2 ushr 12) or (h3 shl 14)) and 0xffffffffL
            val w3 = ((h3 ushr 18) or (h4 shl 8)) and 0xffffffffL
            val out = ByteArray(16)
            var f = w0 + ule32(k, 16); put32(out, 0, f.toInt())
            f = w1 + ule32(k, 20) + (f ushr 32); put32(out, 4, f.toInt())
            f = w2 + ule32(k, 24) + (f ushr 32); put32(out, 8, f.toInt())
            f = w3 + ule32(k, 28) + (f ushr 32); put32(out, 12, f.toInt())
            return out
        }
    }

    private const val CHUNK = 256 * 1024

    private fun polyKey(s: XStream): ByteArray = ByteArray(32).also { for (i in 0 until 32) it[i] = s.next() }

    /** seal(file) → file: out = tag ‖ ciphertext. Returns the sealed size. */
    fun sealFile(input: java.io.File, output: java.io.File, nonce: ByteArray, key: ByteArray): Long {
        check(nonce, key)
        val s = XStream(key, nonce)
        val poly = Poly(polyKey(s))
        val plain = ByteArray(CHUNK); val cipher = ByteArray(CHUNK)
        var total = 16L
        java.io.RandomAccessFile(output, "rw").use { out ->
            out.setLength(0)
            out.write(ByteArray(16)) // the tag goes here at the end
            java.io.FileInputStream(input).use { inp ->
                while (true) {
                    val n = inp.read(plain)
                    if (n < 0) break
                    if (n == 0) continue
                    s.xor(plain, n, cipher)
                    poly.update(cipher, 0, n)
                    out.write(cipher, 0, n)
                    total += n
                }
            }
            out.seek(0)
            out.write(poly.finish())
        }
        return total
    }

    /** open(file) → file. The tag is checked over the whole file BEFORE anything is written; false = wrong key / changed bytes. */
    fun openFile(input: java.io.File, output: java.io.File, nonce: ByteArray, key: ByteArray): Boolean {
        check(nonce, key)
        if (input.length() < 16) return false
        val tag = ByteArray(16)
        val buf = ByteArray(CHUNK)
        val poly = Poly(polyKey(XStream(key, nonce)))
        java.io.FileInputStream(input).use { inp ->
            var got = 0
            while (got < 16) { val n = inp.read(tag, got, 16 - got); if (n < 0) return false; got += n }
            while (true) { val n = inp.read(buf); if (n < 0) break; poly.update(buf, 0, n) }
        }
        val mac = poly.finish()
        var diff = 0
        for (i in 0 until 16) diff = diff or (mac[i].toInt() xor tag[i].toInt())
        if (diff != 0) return false
        val s = XStream(key, nonce)
        polyKey(s) // skip the 32 Poly1305-key bytes
        val plain = ByteArray(CHUNK)
        java.io.FileInputStream(input).use { inp ->
            java.io.FileOutputStream(output).use { out ->
                var skip = 16L
                while (skip > 0) skip -= inp.skip(skip)
                while (true) {
                    val n = inp.read(buf)
                    if (n < 0) break
                    if (n == 0) continue
                    s.xor(buf, n, plain)
                    out.write(plain, 0, n)
                }
            }
        }
        return true
    }
}
