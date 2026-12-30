package com.evolvex.exiwave.calls

import android.app.Notification
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationManagerCompat

/**
 * TC-322: rings an incoming ExiWave call while ExiWave is not on screen — in the background, or after the app was
 * swiped away — as a short foreground service that owns the phone-style call notification.
 *
 * Root cause of "the ringtone plays only when ExiWave is open": the ringtone is played by ExiWave's own process
 * (Ringer). When the call push arrived with the app in the background or closed, the push handler started the
 * ringtone and returned; nothing kept the process running, so Android froze or ended it within seconds (cached-app
 * freezer, OEM task killers) and the ringtone stopped — or never became audible. A foreground service is Android's
 * way to keep a process running for something the person is waiting for; started from a high-priority push it is
 * allowed even from the background. It lives only while the call rings: answered, declined, cancelled by the
 * caller, or 45 s → it stops and the notification goes away.
 *
 * Type "phoneCall" (MANAGE_OWN_CALLS, a normal install-time permission, + FOREGROUND_SERVICE_PHONE_CALL); if a phone
 * refuses that type, "mediaPlayback"; if a foreground service isn't allowed at all, the old way (notification +
 * ringtone, best effort). One call rings at a time: a second start for the same call is ignored, a different call
 * replaces it (the app turns a real second call into "busy" before it gets here).
 */
class IncomingCallService : Service() {
    private val main = Handler(Looper.getMainLooper())

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action != ACTION_RING) { finish(); return START_NOT_STICKY }
        val callId = intent.getStringExtra(EXTRA_CALL).orEmpty()
        val n = CallPush.build(this, callId, intent.getStringExtra(EXTRA_NAME) ?: "ExiWave", intent.getBooleanExtra(EXTRA_VIDEO, false), intent.getStringExtra(EXTRA_URL).orEmpty())
        if (callId.isEmpty() || n == null) { goForegroundBriefly(); finish(); return START_NOT_STICKY }
        if (!goForeground(callId.hashCode(), n)) {
            // Not allowed to be a foreground service right now: still show the call and ring (best effort).
            try { NotificationManagerCompat.from(this).notify(callId.hashCode(), n) } catch (_: SecurityException) {}
        }
        if (current != callId) {
            current = callId
            // 29 Dec (two-phone test: locked phone flickering between the call and the lock screen): from the first
            // ring, tell exi-wake that a call owns the lock-screen flags (see AppVisibility).
            try { System.setProperty("exiwave.callOverLock", "true") } catch (_: Throwable) {}
            if (intent.getBooleanExtra(EXTRA_RING, true)) {
                Ringer.start(this, CallPush.RING_MS, intent.getStringExtra(EXTRA_TONE) ?: "bundled", intent.getBooleanExtra(EXTRA_VIBRATE, true))
            }
            main.removeCallbacksAndMessages(null)
            main.postDelayed({ if (current == callId) { CallPush.cancel(this, callId) } }, CallPush.RING_MS)
            watchPhoneCall(callId)
            openCallScreen(intent.getStringExtra(EXTRA_URL).orEmpty())
        }
        return START_NOT_STICKY
    }

    /** 30 Dec: a normal phone call answered while this rings → stop ringing and say "busy" (checked every second). */
    private fun watchPhoneCall(callId: String) {
        main.postDelayed(object : Runnable {
            override fun run() {
                if (current != callId) return
                if (PhoneCall.state(this@IncomingCallService) == "offhook") { CallPush.busyWhileRinging(this@IncomingCallService, callId); return }
                main.postDelayed(this, 1000)
            }
        }, 1000)
    }

    /**
     * 18 Dec (owner: "it should open automatically and show in the app like WhatsApp"): bring ExiWave's call
     * screen up by itself. Locked phone: the full-screen notification already does it (over the lock screen, see
     * AppVisibility). Phone in use: Android only lets an app open itself from the background when it may
     * "Display over other apps" (the app asks for it once); without that the call stays a heads-up banner.
     */
    private fun openCallScreen(url: String) {
        if (url.isEmpty() || AppVisibility.visible) return
        try {
            val km = getSystemService(Context.KEYGUARD_SERVICE) as android.app.KeyguardManager
            if (km.isKeyguardLocked) return // the full-screen intent opens it over the lock screen
            if (Build.VERSION.SDK_INT >= 23 && !android.provider.Settings.canDrawOverlays(this)) return
            val i = Intent(Intent.ACTION_VIEW, android.net.Uri.parse("$url&action=show")).setPackage(packageName)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            startActivity(i)
        } catch (t: Throwable) { Log.w(TAG, "could not open the call screen: ${t.message}") }
    }

    private fun goForeground(id: Int, n: Notification): Boolean {
        if (Build.VERSION.SDK_INT < 29) return try { startForeground(id, n); true } catch (t: Throwable) { Log.w(TAG, "foreground failed", t); false }
        for (type in intArrayOf(ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)) {
            try { startForeground(id, n, type); return true } catch (t: Throwable) { Log.w(TAG, "foreground type $type refused: ${t.message}") }
        }
        return false
    }

    /** Started with startForegroundService but nothing to ring: Android requires startForeground anyway. */
    private fun goForegroundBriefly() {
        try {
            val n = CallPush.build(this, "x", "ExiWave", false, "exiwave://") ?: return
            goForeground(0x5e12, n)
        } catch (_: Throwable) {}
    }

    private fun finish() {
        current = null
        try { System.setProperty("exiwave.callOverLock", AppVisibility.callOverLock.toString()) } catch (_: Throwable) {}
        main.removeCallbacksAndMessages(null)
        try { if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE) else @Suppress("DEPRECATION") stopForeground(true) } catch (_: Throwable) {}
        stopSelf()
    }

    override fun onDestroy() {
        main.removeCallbacksAndMessages(null)
        current = null
        try { System.setProperty("exiwave.callOverLock", AppVisibility.callOverLock.toString()) } catch (_: Throwable) {}
        // (No Ringer.stop() here: destruction comes later than stop(), which already silenced it — by then the app
        // may be ringing the same call itself, and that must not be cut off.)
        super.onDestroy()
    }

    companion object {
        private const val TAG = "ExiIncomingCall"
        const val ACTION_RING = "com.evolvex.exiwave.calls.RING"
        private const val EXTRA_CALL = "callId"
        private const val EXTRA_NAME = "name"
        private const val EXTRA_VIDEO = "video"
        private const val EXTRA_URL = "url"
        private const val EXTRA_TONE = "tone"
        private const val EXTRA_VIBRATE = "vibrate"
        private const val EXTRA_RING = "ring"

        /** A call is ringing through this service now. */
        val ringing: Boolean get() = current != null

        /** The call that is ringing through this service (null = none). */
        @Volatile var current: String? = null
            private set

        /**
         * Ring [callId]: the service shows the call notification and (when [ring]) plays the ringtone. Returns false
         * when Android refuses to start the service — the caller then rings the old way.
         */
        fun start(ctx: Context, callId: String, name: String, isVideo: Boolean, url: String, tone: String, vibrate: Boolean, ring: Boolean = true): Boolean {
            if (current == callId) return true // already ringing for this call: never a second ring
            val i = Intent(ctx, IncomingCallService::class.java).setAction(ACTION_RING)
                .putExtra(EXTRA_CALL, callId).putExtra(EXTRA_NAME, name).putExtra(EXTRA_VIDEO, isVideo).putExtra(EXTRA_URL, url)
                .putExtra(EXTRA_TONE, tone).putExtra(EXTRA_VIBRATE, vibrate).putExtra(EXTRA_RING, ring)
            return try {
                if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i)
                true
            } catch (t: Throwable) { Log.w(TAG, "could not start: ${t.message}"); false }
        }

        /** Stop ringing [callId] (or whatever rings, when null): the notification and the ringtone go away at once. */
        fun stop(ctx: Context, callId: String?) {
            val now = current
            if (callId != null && now != null && now != callId) return
            current = null
            try { System.setProperty("exiwave.callOverLock", AppVisibility.callOverLock.toString()) } catch (_: Throwable) {}
            try { Ringer.stop() } catch (_: Throwable) {}
            try { ctx.stopService(Intent(ctx, IncomingCallService::class.java)) } catch (_: Throwable) {}
        }
    }
}
