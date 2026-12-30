package com.evolvex.exiwave.calls

import android.content.Context
import android.app.NotificationManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.Ringtone
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import android.util.Log

/**
 * Plays the incoming-call ringtone (the phone's own ringtone) and vibrates, like a phone call.
 *
 * Replaces react-native-incall-manager's ringtone, which stayed silent on many phones (it plays the
 * ringtone file directly, which fails without storage access when the ringtone is a custom song).
 * android.media.Ringtone falls back to the system player in that case. If even that doesn't sound,
 * ExiWave's own bundled ringtone is used. Follows the ringer switch: silent = nothing,
 * vibrate = vibration only. Stops by itself after [MAX_MS].
 *
 * TC-322: also follows Do Not Disturb (no sound or vibration unless the person's DND lets any caller through, or
 * they let ExiWave's call notifications override DND), takes transient audio focus while it rings (music pauses
 * or ducks, and comes back after) and gives it back when it stops. Only one ringtone plays at a time: every start
 * stops the previous one first.
 */
object Ringer {
    private const val TAG = "ExiRinger"
    private const val MAX_MS = 60_000L
    private val main = Handler(Looper.getMainLooper())
    private val attrs: AudioAttributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()
    private var ringtone: Ringtone? = null
    private var player: MediaPlayer? = null
    private var vibrator: Vibrator? = null
    private var silentChecks = 0
    private var focus: Any? = null
    @Volatile var ringing = false
        private set

    /**
     * [tone]: "default" = the phone's ringtone, "bundled" = ExiWave's own ringtone, "none" = no sound
     * (per-contact setting, row 50 of 23 Nov). [vibrate] false = no vibration for this caller.
     */
    fun start(context: Context, maxMs: Long = MAX_MS, tone: String = "default", vibrate: Boolean = true) {
        val ctx = context.applicationContext
        main.post {
            stopNow()
            appCtx = ctx
            ringing = true
            val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val mode = am.ringerMode
            val dndQuiet = dndSilences(ctx)
            if (mode != AudioManager.RINGER_MODE_SILENT && vibrate && !dndQuiet) vibrate(ctx)
            if (tone != "none" && !dndQuiet && mode == AudioManager.RINGER_MODE_NORMAL && am.getStreamVolume(AudioManager.STREAM_RING) > 0) {
                takeFocus(am)
                if (tone == "bundled") playBundled(ctx) else playSystem(ctx)
                silentChecks = 0
                keeper = keepRinging(ctx).also { main.postDelayed(it, 1500) }
            }
            main.postDelayed(autoStop, maxMs)
        }
    }

    fun stop() { main.post { stopNow() } }

    private val autoStop = Runnable { stopNow() }
    /** The running "keep ringing" check (so a stop removes only the ringer's own timers). */
    private var keeper: Runnable? = null

    /** Pre-Android 9 ringtones don't loop: replay. If the system ringtone never sounds, use ours. */
    private fun keepRinging(ctx: Context): Runnable = object : Runnable {
        override fun run() {
            if (!ringing) return
            if (player == null) {
                val r = ringtone
                if (r == null || !r.isPlaying) {
                    silentChecks++
                    if (r == null || silentChecks >= 2) { try { r?.stop() } catch (_: Throwable) {}; ringtone = null; playBundled(ctx) }
                    else try { r.play() } catch (_: Throwable) {}
                }
            }
            main.postDelayed(this, 1500)
        }
    }

    private fun playSystem(ctx: Context) {
        try {
            val uri: Uri = RingtoneManager.getActualDefaultRingtoneUri(ctx, RingtoneManager.TYPE_RINGTONE) ?: Settings.System.DEFAULT_RINGTONE_URI
            val r = RingtoneManager.getRingtone(ctx, uri) ?: return playBundled(ctx)
            r.audioAttributes = attrs
            if (Build.VERSION.SDK_INT >= 28) r.isLooping = true
            r.play()
            ringtone = r
        } catch (t: Throwable) {
            Log.w(TAG, "system ringtone failed: ${t.message}")
            playBundled(ctx)
        }
    }

    private fun playBundled(ctx: Context) {
        if (player != null) return
        try {
            val res = ctx.resources.getIdentifier("ringtone", "raw", ctx.packageName)
            if (res == 0) return
            val afd = ctx.resources.openRawResourceFd(res) ?: return
            val mp = MediaPlayer()
            mp.setAudioAttributes(attrs)
            afd.use { mp.setDataSource(it.fileDescriptor, it.startOffset, it.length) }
            mp.isLooping = true
            mp.prepare()
            mp.start()
            player = mp
        } catch (t: Throwable) { Log.w(TAG, "bundled ringtone failed: ${t.message}") }
    }

    @Suppress("DEPRECATION")
    private fun vibrate(ctx: Context) {
        try {
            val v: Vibrator = if (Build.VERSION.SDK_INT >= 31) (ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
                    else ctx.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
            if (!v.hasVibrator()) return
            val pattern = longArrayOf(0, 800, 600)
            if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createWaveform(pattern, 0), attrs)
            else v.vibrate(pattern, 0, attrs)
            vibrator = v
        } catch (t: Throwable) { Log.w(TAG, "vibration failed: ${t.message}") }
    }

    /**
     * Do Not Disturb would silence a phone call from this caller: "total silence" or "alarms only", or "priority only"
     * when calls aren't allowed from everyone and ExiWave's call notifications may not override DND.
     */
    private fun dndSilences(ctx: Context): Boolean = try {
        if (Build.VERSION.SDK_INT < 23) false else {
            val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            when (nm.currentInterruptionFilter) {
                NotificationManager.INTERRUPTION_FILTER_NONE, NotificationManager.INTERRUPTION_FILTER_ALARMS -> true
                NotificationManager.INTERRUPTION_FILTER_PRIORITY -> {
                    val p = nm.notificationPolicy
                    val callsFromAnyone = (p.priorityCategories and NotificationManager.Policy.PRIORITY_CATEGORY_CALLS) != 0 &&
                        p.priorityCallSenders == NotificationManager.Policy.PRIORITY_SENDERS_ANY
                    val bypass = Build.VERSION.SDK_INT >= 26 && (nm.getNotificationChannel(CallPush.CHANNEL)?.canBypassDnd() == true)
                    !(callsFromAnyone || bypass)
                }
                else -> false
            }
        }
    } catch (_: Throwable) { false }

    private fun takeFocus(am: AudioManager) {
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(attrs).build()
                am.requestAudioFocus(req)
                focus = req
            } else {
                @Suppress("DEPRECATION") am.requestAudioFocus(null, AudioManager.STREAM_RING, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                focus = true
            }
        } catch (_: Throwable) {}
    }

    private fun releaseFocus(ctx: Context?) {
        val f = focus ?: return
        focus = null
        try {
            val am = (ctx ?: return).getSystemService(Context.AUDIO_SERVICE) as AudioManager
            if (Build.VERSION.SDK_INT >= 26 && f is AudioFocusRequest) am.abandonAudioFocusRequest(f)
            else @Suppress("DEPRECATION") am.abandonAudioFocus(null)
        } catch (_: Throwable) {}
    }

    private var appCtx: Context? = null

    private fun stopNow() {
        releaseFocus(appCtx)
        ringing = false
        // 28 Dec (owner: "tapped the ringing call, ExiWave opened and the ringtone stopped"): only the ringer's own
        // timers. Clearing the whole queue (as before) also threw away a start() queued right after this stop — exactly
        // what tapping the call notification does (stop the notification's ringer, then ring again in the app).
        main.removeCallbacks(autoStop)
        keeper?.let { main.removeCallbacks(it) }
        keeper = null
        try { ringtone?.stop() } catch (_: Throwable) {}
        ringtone = null
        try { player?.stop() } catch (_: Throwable) {}
        try { player?.release() } catch (_: Throwable) {}
        player = null
        try { vibrator?.cancel() } catch (_: Throwable) {}
        vibrator = null
    }
}

/** Is a normal (SIM / carrier) phone call going on? No permission needed: read from the audio mode. */
object PhoneCall {
    /**
     * "offhook" = a normal (SIM / carrier) phone call is connected or dialling, "ringing" = one is
     * ringing, "idle" otherwise (TC-128 / TC-129).
     *
     * Three signals, strongest first — all read-only, no call audio is ever touched:
     *  1. TelephonyManager call state (the system's own answer, SIM 1 and SIM 2). Needs READ_PHONE_STATE on
     *     Android 12+ (asked the first time a call is made / answered); free on older Android.
     *  2. TelecomManager.isInCall (same permission) — also covers carrier calls over Wi-Fi / VoLTE that some
     *     phones don't report through the audio mode.
     *  3. The audio mode (no permission): MODE_IN_CALL while a carrier call owns the audio. Unreliable on
     *     some phones (VoLTE / Wi-Fi calling, or while ExiWave itself holds MODE_IN_COMMUNICATION), which is
     *     why it is only the fallback now — alone it let calls start during a SIM call and missed the hold.
     * ExiWave's own calls are not Telecom calls, so they never count here.
     */
    fun state(context: Context): String {
        val tel = telephonyState(context)
        val mode = modeState(context)
        return combine(tel, mode)
    }

    /** Pure: the strongest of the two answers wins. */
    @JvmStatic fun combine(telephony: String?, mode: String): String = when {
        telephony == "offhook" || mode == "offhook" -> "offhook"
        telephony == "ringing" || mode == "ringing" -> "ringing"
        else -> "idle"
    }

    /** May we read the phone's call state? (Always on Android 11 and older.) */
    fun canReadCallState(context: Context): Boolean =
        Build.VERSION.SDK_INT < 31 || context.checkSelfPermission(android.Manifest.permission.READ_PHONE_STATE) == android.content.pm.PackageManager.PERMISSION_GRANTED

    /** null = can't tell (no permission on Android 12+). */
    fun telephonyState(context: Context): String? {
        if (!canReadCallState(context)) return null
        return try {
            val tm = context.getSystemService(Context.TELEPHONY_SERVICE) as android.telephony.TelephonyManager
            @Suppress("DEPRECATION")
            val st = tm.callState
            var out = when (st) {
                android.telephony.TelephonyManager.CALL_STATE_OFFHOOK -> "offhook"
                android.telephony.TelephonyManager.CALL_STATE_RINGING -> "ringing"
                else -> "idle"
            }
            if (out == "idle" && Build.VERSION.SDK_INT >= 26 && context.checkSelfPermission(android.Manifest.permission.READ_PHONE_STATE) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
                val telecom = context.getSystemService(Context.TELECOM_SERVICE) as android.telecom.TelecomManager
                if (telecom.isInCall) out = "offhook"
            }
            out
        } catch (_: Throwable) { null }
    }

    private fun modeState(context: Context): String = try {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        when (am.mode) {
            AudioManager.MODE_IN_CALL -> "offhook"
            4 /* MODE_CALL_SCREENING, API 30 */, 5 /* MODE_CALL_REDIRECT, API 33 */ -> "offhook"
            AudioManager.MODE_RINGTONE -> if (Ringer.ringing) "idle" else "ringing"
            else -> "idle"
        }
    } catch (_: Throwable) { "idle" }
}
