package com.evolvex.exiwave.wake

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioManager
import android.media.ToneGenerator
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import org.json.JSONObject
import org.vosk.LibVosk
import org.vosk.LogLevel
import org.vosk.Model
import org.vosk.Recognizer
import org.vosk.android.RecognitionListener
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.zip.ZipInputStream

/**
 * Always-on "Hey Exi". A microphone foreground service runs Vosk (offline keyword spotting) with a
 * tiny grammar, so nothing leaves the phone until the wake phrase is heard. On a match it turns the
 * screen on and opens the app on the Exi tab already listening (exiwave://exi?listen=1).
 *
 * Android rules this works within:
 *  - must be started while the app is in the foreground (we start it from the Settings toggle and
 *    again every time the app opens — after a reboot the user has to open ExiWave once);
 *  - shows a persistent "listening" notification (required for any mic foreground service);
 *  - opening the app from the background needs "Display over other apps"; without it we fall back
 *    to a full-screen notification (which some Android 14+ phones show only as a banner).
 */
class ExiWakeService : Service(), RecognitionListener {
    companion object {
        private const val TAG = "ExiWake"
        const val CHANNEL = "exi-wake"
        const val WAKE_CHANNEL = "exi-wake-alert"
        const val NOTIF_ID = 7411
        const val WAKE_NOTIF_ID = 7412
        const val ACTION_STOP = "com.evolvex.exiwave.wake.STOP"
        const val MODEL_URL = "https://alphacephei.com/vosk/models/vosk-model-small-en-in-0.4.zip"
        const val MODEL_DIR = "vosk-model-small-en-in-0.4"

        @Volatile var running = false
        @Volatile var paused = false
        /** Set when the wake phrase fired; the module reads it when the activity comes forward. */
        @Volatile var pendingWake = false
        @Volatile var lastWakeAt = 0L
        @Volatile var instance: ExiWakeService? = null
        /**
         * 15 Dec: the wake listener is paused because the service itself is capturing the request after
         * "Hey Exi" (not because the app or a call asked). Only then may the service resume on its own —
         * before this, a wake whose app screen never came forward (no overlay permission, a phone that
         * blocks background starts, the app still booting) left the listener paused for good, so
         * "Hey Exi" stopped answering until the app was killed.
         */
        @Volatile var pausedByWake = false
        /** When an ExiWave screen last came forward (set by the module); tells a wake whether the app opened. */
        @Volatile var lastForegroundAt = 0L
        /** Longest the listener stays off after a wake when nobody takes over (ms). */
        const val WAKE_RESUME_MS = 15_000L
        @Volatile var modelDownloadProgress = -1 // -1 idle, 0..100 downloading, 100 done

        // What was said right after "Hey Exi", captured here in the service (not after the app has opened)
        // so the first words are never lost. The app polls these while it shows "Listening…".
        @Volatile var cmdState = "idle"   // idle | listening | done | error | unavailable
        @Volatile var cmdPartial = ""
        @Volatile var cmdText = ""
        const val PREFS = "exiwake"

        /**
         * Why wake listening is not running right now (read by the app to explain it): "ok" | "permission"
         * (microphone permission missing/revoked) | "busy" (another app or a call has the microphone) |
         * "unsupported" (this phone can't record 16 kHz mono) | "interrupted" (recording stopped, retrying).
         */
        @Volatile var micState = "ok"

        /** Wait before the next try after the microphone was lost: 3 s, 6 s, 12 s … at most 60 s. */
        fun retryDelayMs(attempt: Int): Long = minOf(60_000L, 3_000L shl minOf(attempt, 5))

        // Vosk only recognises words in the model's vocabulary; "Exi" isn't one, so we list the ways the
        // Indian-English model actually hears it and match any of them.
        private val GRAMMAR = listOf("hey exi", "hey exit", "hey x e", "hey x", "hey ex", "hey axi", "hey ex e", "hey a x e", "hey eggs e", "hey x c", "hey excy", "hey sexy", "hey xi", "a exi", "[unk]")
        private val MATCH = Regex("""\b(hey|a)\s+(exi|exit|x e|x|ex|axi|ex e|a x e|eggs e|x c|excy|sexy|xi)\b""")

        fun modelRoot(ctx: Context): File = File(ctx.filesDir, "vosk")
        fun modelDir(ctx: Context): File = File(modelRoot(ctx), MODEL_DIR)
        fun modelReady(ctx: Context): Boolean = File(modelDir(ctx), "am/final.mdl").exists() || File(modelDir(ctx), "conf/model.conf").exists()

        /** Blocking download + unzip of the small model (~40 MB). Called off the main thread by the module. */
        @Synchronized
        fun ensureModel(ctx: Context) {
            if (modelReady(ctx)) { modelDownloadProgress = 100; return }
            val root = modelRoot(ctx).apply { mkdirs() }
            val tmp = File(root, "model.zip.part")
            modelDownloadProgress = 0
            try {
                val conn = (URL(MODEL_URL).openConnection() as HttpURLConnection).apply { connectTimeout = 20_000; readTimeout = 60_000 }
                val total = conn.contentLengthLong
                conn.inputStream.use { input -> FileOutputStream(tmp).use { out ->
                    val buf = ByteArray(64 * 1024); var read: Int; var done = 0L
                    while (input.read(buf).also { read = it } > 0) { out.write(buf, 0, read); done += read; if (total > 0) modelDownloadProgress = (done * 95 / total).toInt() }
                } }
                ZipInputStream(tmp.inputStream().buffered()).use { zip ->
                    var e = zip.nextEntry
                    while (e != null) {
                        val outFile = File(root, e.name)
                        if (!outFile.canonicalPath.startsWith(root.canonicalPath)) throw SecurityException("bad zip entry")
                        if (e.isDirectory) outFile.mkdirs() else { outFile.parentFile?.mkdirs(); FileOutputStream(outFile).use { zip.copyTo(it) } }
                        e = zip.nextEntry
                    }
                }
                modelDownloadProgress = 100
            } catch (t: Throwable) {
                modelDownloadProgress = -1
                modelDir(ctx).deleteRecursively()
                throw t
            } finally { tmp.delete() }
        }

        fun start(ctx: Context) {
            val i = Intent(ctx, ExiWakeService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.startForegroundService(i) else ctx.startService(i)
        }
        fun stop(ctx: Context) { ctx.startService(Intent(ctx, ExiWakeService::class.java).setAction(ACTION_STOP)) }
    }

    private var model: Model? = null
    private var recognizer: Recognizer? = null
    @Volatile private var speech: SafeSpeechService? = null
    private val main = Handler(Looper.getMainLooper())
    private var command: SpeechRecognizer? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        instance = this
        LibVosk.setLogLevel(LogLevel.WARNINGS)
        createChannels()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) { stopSelf(); return START_NOT_STICKY }
        // A (re)start never inherits a pause left over from an earlier wake.
        if (pausedByWake) { pausedByWake = false; paused = false }
        try {
            val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0
            ServiceCompat.startForeground(this, NOTIF_ID, buildNotification(), type)
        } catch (t: Throwable) {
            // Android 14+: a mic service can't be started from the background (e.g. after reboot). The app
            // will start us again next time it comes forward.
            Log.w(TAG, "startForeground refused: ${t.message}")
            stopSelf(); return START_NOT_STICKY
        }
        running = true
        Log.i(TAG, "service started (paused=$paused)")
        startListen()
        return START_STICKY
    }

    private val lock = Any()
    /** A listen() is setting up right now (guards against two loops on the same recognizer). */
    private var starting = false
    private var lostAttempts = 0

    /** Start one listen() on a worker thread unless one is running or setting up already. */
    private fun startListen() {
        synchronized(lock) {
            if (!running || paused || speech != null || starting) return
            starting = true
        }
        Thread({ try { listen() } finally { synchronized(lock) { starting = false } } }, "exi-wake-start").start()
    }

    private fun listen() {
        try {
            if (!modelReady(this)) { Log.w(TAG, "model missing"); stopSelf(); return }
            if (!SafeSpeechService.hasMicPermission(this)) { micState = "permission"; Log.w(TAG, "no microphone permission"); stopSelf(); return }
            // The previous loop must be fully gone before the recognizer is reused (one thread inside Vosk).
            val old = synchronized(lock) { speech }
            if (old != null) return
            val m = model ?: Model(modelDir(this).absolutePath).also { model = it }
            val grammar = JSONObject().put("grammar", org.json.JSONArray(GRAMMAR)).getJSONArray("grammar").toString()
            val r = recognizer ?: Recognizer(m, 16000f, grammar).also { recognizer = it }
            if (lastLoop?.isAlive() == true) { main.postDelayed({ startListen() }, 500); return }
            try { r.reset() } catch (_: Throwable) {}
            if (paused || !running) return // a call / Exi listening owns the mic right now; resume() re-enters
            val s = SafeSpeechService(this, r, 16000) { why -> onAudioLost(s = null, why = why) }
            when (val res = s.startListening(this)) {
                is SafeSpeechService.Start.Ok -> {
                    synchronized(lock) { speech = s }
                    lastLoop = s
                    micState = "ok"; lostAttempts = 0
                    Log.i(TAG, "listening for \"Hey Exi\"")
                    // Paused / stopped while we were opening the microphone: let go again at once.
                    if (paused || !running) {
                        val x = synchronized(lock) { val y = speech; speech = null; y }
                        try { x?.stop() } catch (_: Throwable) {}
                    }
                }
                is SafeSpeechService.Start.Failed -> onAudioLost(s, res.why)
            }
        } catch (t: Throwable) {
            Log.e(TAG, "listen failed", t); micState = "unsupported"; stopSelf()
        }
    }

    /** The loop that last held the recognizer (to know when it is safe to reuse or close it). */
    @Volatile private var lastLoop: SafeSpeechService? = null

    /**
    * Pause = RELEASE the microphone (SpeechService.setPause only stops decoding but keeps the
     * AudioRecord open, which starves the call's own capture → silent calls). Resume re-opens it.
     */
    fun setPaused(p: Boolean) {
        paused = p
        if (!p) pausedByWake = false
        if (p) {
            val s = synchronized(lock) { val x = speech; speech = null; x }
            try { s?.stop() } catch (_: Throwable) {}
        } else {
            lostAttempts = 0
            startListen()
        }
    }

    /**
     * The microphone was taken (Exi listening, a call, another app), stopped delivering audio, or couldn't
     * open. Release everything and try again later with a growing wait; never retry without permission.
     */
    private fun onAudioLost(s: SafeSpeechService?, why: SafeSpeechService.Failure) {
        synchronized(lock) { if (s == null || speech === s) speech = null }
        micState = when (why) {
            SafeSpeechService.Failure.NO_PERMISSION -> "permission"
            SafeSpeechService.Failure.UNSUPPORTED -> "unsupported"
            SafeSpeechService.Failure.BUSY -> "busy"
            SafeSpeechService.Failure.INTERRUPTED -> "interrupted"
        }
        if (why == SafeSpeechService.Failure.NO_PERMISSION || why == SafeSpeechService.Failure.UNSUPPORTED) {
            // Retrying can't help: stop the service (and its notification). The app explains it and offers
            // to turn Hey Exi on again once the permission is back.
            main.post { stopSelf() }
            return
        }
        val wait = retryDelayMs(lostAttempts++)
        Log.w(TAG, "microphone lost ($why), retry in ${wait / 1000}s")
        main.postDelayed({ if (running && !paused) startListen() }, wait)
    }

    // ---- RecognitionListener
    override fun onPartialResult(hypothesis: String?) { check(hypothesis, "partial") }
    override fun onResult(hypothesis: String?) { check(hypothesis, "text") }
    override fun onFinalResult(hypothesis: String?) { check(hypothesis, "text") }
    override fun onError(exception: Exception?) { Log.w(TAG, "vosk error ${exception?.message}") }
    override fun onTimeout() {}

    private fun check(json: String?, field: String) {
        if (json == null || paused) return
        val text = try { JSONObject(json).optString(field, "") } catch (_: Throwable) { "" }
        if (text.isBlank()) return
        if (MATCH.containsMatchIn(text.lowercase())) {
            val now = System.currentTimeMillis()
            if (now - lastWakeAt < 4000) return
            lastWakeAt = now
            Log.i(TAG, "wake phrase heard: \"$text\"")
            speech?.requestReset() // done on the audio thread: never two threads inside Vosk
            wake()
        }
    }

    private fun wake() {
        pendingWake = true
        // Like a smart speaker: an instant "I'm listening" tone, then capture the request right here.
        beep()
        captureCommand()
        // Light the screen so the app can show over the lock screen.
        try {
            val pm = getSystemService(POWER_SERVICE) as PowerManager
            @Suppress("DEPRECATION")
            val wl = pm.newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP or PowerManager.ON_AFTER_RELEASE, "exiwave:hey-exi")
            wl.acquire(8000)
        } catch (_: Throwable) {}

        val launch = launchIntent()
        val canStart = Settings.canDrawOverlays(this)
        if (canStart) {
            try {
                val at = System.currentTimeMillis()
                startActivity(launch)
                // Some phones (vivo, Xiaomi, Oppo…) silently drop a background start even with "Display over
                // other apps". If no ExiWave screen came forward, show the tap-to-open notification after all.
                main.postDelayed({ if (lastForegroundAt < at) { Log.w(TAG, "app did not come forward: notification instead"); showWakeNotification(launch) } }, 1500)
                return
            } catch (t: Throwable) { Log.w(TAG, "startActivity failed: ${t.message}") }
        }
        showWakeNotification(launch)
    }

    /** Full-screen notification (opens the app on locked screens where allowed, else a banner). */
    private fun showWakeNotification(launch: Intent) {
        val pi = PendingIntent.getActivity(this, 2, launch, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(this, WAKE_CHANNEL)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("Exi is listening")
            .setContentText("Tap to talk to Exi")
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setAutoCancel(true)
            .setTimeoutAfter(20_000)
            .setFullScreenIntent(pi, true)
            .setContentIntent(pi)
            .build()
        (getSystemService(NOTIFICATION_SERVICE) as NotificationManager).notify(WAKE_NOTIF_ID, n)
    }

    private fun launchIntent(): Intent {
        val base = packageManager.getLaunchIntentForPackage(packageName) ?: Intent()
        return base.apply {
            action = Intent.ACTION_VIEW
            data = Uri.parse("exiwave://exi?listen=1&wake=1&native=1&t=${System.currentTimeMillis()}")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            putExtra("exiwake", true)
        }
    }

    private fun beep() {
        try {
            val tg = ToneGenerator(AudioManager.STREAM_MUSIC, 70)
            tg.startTone(ToneGenerator.TONE_PROP_ACK, 160)
            main.postDelayed({ try { tg.release() } catch (_: Throwable) {} }, 500)
        } catch (_: Throwable) {}
    }

    private fun language(): String = getSharedPreferences(PREFS, MODE_PRIVATE).getString("lang", "en-IN") ?: "en-IN"

    /** Listen for the request with the phone's speech recogniser; ends on ~0.8 s of silence. */
    private fun captureCommand() {
        cmdPartial = ""; cmdText = ""
        if (!SpeechRecognizer.isRecognitionAvailable(this)) { cmdState = "unavailable"; Log.w(TAG, "no speech recogniser on this phone"); return }
        cmdState = "listening"
        setPaused(true) // one microphone: release the wake-word listener first
        pausedByWake = true
        main.postDelayed({ startCommandRecognizer() }, 200)
        // Safety net: whatever happens next, never leave "Hey Exi" switched off.
        main.postDelayed({ resumeAfterWake("timeout") }, WAKE_RESUME_MS)
    }

    /**
     * Listen for "Hey Exi" again after a wake — only if the pause is still the wake's own (the app calls
     * pause() when it takes the microphone itself, which clears [pausedByWake]). The captured words stay
     * in cmdText for the app to pick up when it opens.
     */
    private fun resumeAfterWake(why: String) {
        if (!pausedByWake || !paused || !running) return
        if (cmdState == "listening") return // still capturing; finishCommand will call again
        Log.i(TAG, "resuming wake listening ($why)")
        setPaused(false)
    }

    private fun startCommandRecognizer() {
        try {
            try { command?.destroy() } catch (_: Throwable) {}
            val r = SpeechRecognizer.createSpeechRecognizer(this)
            command = r
            r.setRecognitionListener(object : android.speech.RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {}
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {}
                override fun onEvent(eventType: Int, params: Bundle?) {}
                override fun onPartialResults(partialResults: Bundle?) {
                    val t = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
                    if (!t.isNullOrBlank()) cmdPartial = t
                }
                override fun onResults(results: Bundle?) {
                    val t = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
                    finishCommand("done", if (t.isNullOrBlank()) cmdPartial else t)
                }
                override fun onError(error: Int) {
                    Log.w(TAG, "speech recogniser error $error")
                    val quiet = error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT
                    finishCommand(if (quiet || cmdPartial.isNotBlank()) "done" else "error", cmdPartial)
                }
            })
            val i = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, language())
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 800L)
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 600L)
                putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, packageName)
            }
            r.startListening(i)
            // Never hold the microphone for long: stop after 10 s whatever happens.
            main.postDelayed({ if (cmdState == "listening") { try { command?.stopListening() } catch (_: Throwable) {} } }, 10_000)
            main.postDelayed({ if (cmdState == "listening") finishCommand("done", cmdPartial) }, 12_000)
        } catch (t: Throwable) {
            Log.w(TAG, "command capture failed: ${t.message}")
            finishCommand("error", "")
        }
    }

    private fun finishCommand(state: String, text: String) {
        if (cmdState != "listening") return
        cmdText = text.trim()
        cmdState = state
        Log.i(TAG, "request after wake: $state${if (cmdText.isEmpty()) " (nothing heard)" else ""}")
        main.post { try { command?.destroy() } catch (_: Throwable) {}; command = null }
        // The app normally takes over within a moment (it shows the words, then resumes us). If it hasn't
        // — it never opened, or it is still starting — go back to listening for "Hey Exi" ourselves.
        main.postDelayed({ resumeAfterWake("app did not take over") }, 4000)
    }

    private fun createChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(NotificationChannel(CHANNEL, "Hey Exi (always on)", NotificationManager.IMPORTANCE_MIN).apply { setShowBadge(false); description = "Shown while ExiWave listens for \"Hey Exi\"" })
        nm.createNotificationChannel(NotificationChannel(WAKE_CHANNEL, "Hey Exi wake", NotificationManager.IMPORTANCE_HIGH).apply { lockscreenVisibility = Notification.VISIBILITY_PUBLIC })
    }

    private fun buildNotification(): Notification {
        val stop = PendingIntent.getService(this, 1, Intent(this, ExiWakeService::class.java).setAction(ACTION_STOP), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val open = PendingIntent.getActivity(this, 3, launchIntent(), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("Say \"Hey Exi\"")
            .setContentText("ExiWave is listening on this phone. Nothing is sent until you say the wake phrase.")
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setContentIntent(open)
            .addAction(0, "Turn off", stop)
            .build()
    }

    override fun onDestroy() {
        running = false
        try { command?.destroy() } catch (_: Throwable) {}
        command = null
        instance = null
        val s = synchronized(lock) { val x = speech; speech = null; x }
        try { s?.stop() } catch (_: Throwable) {}
        main.removeCallbacksAndMessages(null)
        // Close Vosk only once no audio thread can still be inside it (closing under it crashes natively).
        if (lastLoop?.isAlive() != true) {
            try { recognizer?.close() } catch (_: Throwable) {}
            try { model?.close() } catch (_: Throwable) {}
        }
        recognizer = null; model = null; lastLoop = null
        super.onDestroy()
    }
}
