package com.evolvex.exiwave.wake

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Handler
import android.os.Looper
import android.util.Log
import org.vosk.Recognizer
import org.vosk.android.RecognitionListener

/**
 * Microphone → Vosk loop for the "Hey Exi" wake word (TC-87).
 *
 * Replaces org.vosk.android.SpeechService, whose recognizer thread throws
 * RuntimeException("error reading audio buffer") when AudioRecord.read() returns an error (the microphone
 * taken by the in-app Exi listener, a call or another app; permission revoked). That exception is thrown
 * on its own thread, can't be caught from outside and closed the whole app. Here every audio failure ends
 * the loop quietly and reports WHY through [onAudioLost]; the service decides whether and when to retry.
 *
 * Rules kept here:
 *  - Permission is checked before the microphone is opened.
 *  - The buffer is never smaller than AudioRecord.getMinBufferSize(); an unsupported format is reported,
 *    never opened.
 *  - read(): negative = error → stop; 0 = nothing yet → short wait (no busy loop, gives up after ~2 s of
 *    nothing); partial reads use only the samples actually read.
 *  - One loop at a time. The Vosk recognizer is only touched by this loop's thread (a reset is requested
 *    with [requestReset] and done between two reads) — two threads in the native recognizer at once can
 *    crash the process.
 *  - [stop] waits for the loop to end; [isAlive] tells the owner when the recognizer can safely be closed.
 */
class SafeSpeechService(
    private val context: Context,
    private val recognizer: Recognizer,
    private val sampleRate: Int,
    private val onAudioLost: (Failure) -> Unit
) {
    enum class Failure { NO_PERMISSION, UNSUPPORTED, BUSY, INTERRUPTED }
    sealed class Start {
        object Ok : Start()
        data class Failed(val why: Failure) : Start()
    }

    private val main = Handler(Looper.getMainLooper())
    @Volatile private var thread: Thread? = null
    @Volatile private var stopped = false
    @Volatile private var resetRequested = false

    fun startListening(listener: RecognitionListener): Start {
        synchronized(this) {
            if (thread != null) return Start.Ok   // already listening: never a second loop
            if (!hasMicPermission(context)) return Start.Failed(Failure.NO_PERMISSION)
            val min = AudioRecord.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
            if (min == AudioRecord.ERROR_BAD_VALUE || min == AudioRecord.ERROR || min <= 0) {
                Log.w(TAG, "$sampleRate Hz mono 16-bit not supported here (min buffer $min)")
                return Start.Failed(Failure.UNSUPPORTED)
            }
            val bytes = bufferBytes(min, sampleRate)
            val rec = try {
                AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, sampleRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, bytes)
            } catch (t: SecurityException) {
                return Start.Failed(Failure.NO_PERMISSION)
            } catch (t: Throwable) {
                Log.w(TAG, "microphone unavailable: ${t.message}"); return Start.Failed(Failure.BUSY)
            }
            if (rec.state != AudioRecord.STATE_INITIALIZED) {
                try { rec.release() } catch (_: Throwable) {}
                return Start.Failed(Failure.BUSY)
            }
            stopped = false
            resetRequested = false
            val t = Thread({ loop(rec, listener, readSamples(bytes, sampleRate)) }, "exi-wake-audio")
            thread = t
            t.start()
            return Start.Ok
        }
    }

    /** Ask the loop to reset the recognizer between two reads (never from another thread directly). */
    fun requestReset() { resetRequested = true }

    private fun loop(rec: AudioRecord, listener: RecognitionListener, samples: Int) {
        var why: Failure? = null
        try {
            try { rec.startRecording() } catch (t: Throwable) { why = Failure.BUSY; return }
            if (rec.recordingState != AudioRecord.RECORDSTATE_RECORDING) { why = Failure.BUSY; return }
            val buf = ShortArray(samples)
            var empty = 0
            while (!stopped && !Thread.currentThread().isInterrupted) {
                if (resetRequested) { resetRequested = false; try { recognizer.reset() } catch (_: Throwable) {} }
                val n = rec.read(buf, 0, buf.size)
                when (readOutcome(n)) {
                    ReadOutcome.ERROR -> { Log.w(TAG, "audio read error $n"); why = Failure.INTERRUPTED; return }
                    ReadOutcome.EMPTY -> {
                        // Nothing yet: don't spin. Two seconds of nothing = the microphone is gone.
                        if (++empty >= MAX_EMPTY_READS) { why = Failure.INTERRUPTED; return }
                        try { Thread.sleep(20) } catch (_: InterruptedException) { return }
                        continue
                    }
                    ReadOutcome.DATA -> empty = 0
                }
                val count = minOf(n, buf.size)
                if (recognizer.acceptWaveForm(buf, count)) {
                    val r = recognizer.result
                    main.post { if (!stopped) listener.onResult(r) }
                } else {
                    val p = recognizer.partialResult
                    main.post { if (!stopped) listener.onPartialResult(p) }
                }
            }
        } catch (t: Throwable) {
            Log.w(TAG, "wake listening stopped: ${t.message ?: t.javaClass.simpleName}")
            why = Failure.INTERRUPTED
        } finally {
            try { rec.stop() } catch (_: Throwable) {}
            try { rec.release() } catch (_: Throwable) {}
            synchronized(this) { if (thread === Thread.currentThread()) thread = null }
            val w = why
            if (w != null && !stopped) main.post { onAudioLost(w) }
        }
    }

    /** Stop listening and wait (up to 2 s) for the loop to let go of the microphone. */
    fun stop() {
        stopped = true
        val t = synchronized(this) { thread }
        if (t != null && t !== Thread.currentThread()) {
            try { t.join(2000) } catch (_: Throwable) {}
        }
    }

    /** True while the loop thread still runs (the recognizer must not be closed then). */
    fun isAlive(): Boolean = synchronized(this) { thread }?.isAlive == true

    fun shutdown() = stop()

    enum class ReadOutcome { DATA, EMPTY, ERROR }

    companion object {
        private const val TAG = "ExiWake"
        /** 100 reads × 20 ms ≈ 2 s without a single sample. */
        const val MAX_EMPTY_READS = 100

        fun hasMicPermission(ctx: Context): Boolean =
            ctx.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

        /** AudioRecord buffer in bytes: at least the device minimum, and at least 0.4 s of audio. */
        fun bufferBytes(minBytes: Int, sampleRate: Int): Int = maxOf(minBytes, (sampleRate * 0.4f).toInt() * 2)

        /** Samples per read: 0.2 s of audio, never more than half the AudioRecord buffer. */
        fun readSamples(bufferBytes: Int, sampleRate: Int): Int = maxOf(1, minOf((sampleRate * 0.2f).toInt(), bufferBytes / 4))

        /** What one AudioRecord.read() result means: <0 an error code (dead object, invalid operation…), 0 nothing. */
        fun readOutcome(n: Int): ReadOutcome = when {
            n < 0 -> ReadOutcome.ERROR
            n == 0 -> ReadOutcome.EMPTY
            else -> ReadOutcome.DATA
        }
    }
}
