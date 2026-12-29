package com.evolvex.exiwave.wake

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** JS bridge for the always-on "Hey Exi" service (see ExiWakeService). */
class ExiWakeModule : Module() {
    private val context: Context
        get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

    override fun definition() = ModuleDefinition {
        Name("ExiWake")

        Function("isSupported") { true }
        /**
         * 11 Dec (security test): while App lock is on, the recent-apps view must not show ExiWave's last screen.
         * Android 13+ can drop just that preview (Activity.setRecentsScreenshotEnabled) without blocking screenshots
         * anywhere else. Returns false on older Android so the app can fall back to FLAG_SECURE.
         */
        Function("setRecentsHidden") { hidden: Boolean ->
            if (Build.VERSION.SDK_INT < 33) return@Function false
            val a = appContext.currentActivity ?: return@Function false
            a.runOnUiThread { try { a.setRecentsScreenshotEnabled(!hidden) } catch (_: Throwable) {} }
            true
        }
        Function("isRunning") { ExiWakeService.running }
        /** Why wake listening isn't running: ok | permission | busy | unsupported | interrupted (TC-87). */
        Function("micState") { ExiWakeService.micState }
        Function("isModelReady") { ExiWakeService.modelReady(context) }
        Function("modelDownloadProgress") { ExiWakeService.modelDownloadProgress }

        AsyncFunction("downloadModel") { promise: Promise ->
            Thread {
                try { ExiWakeService.ensureModel(context); promise.resolve(true) }
                catch (t: Throwable) { promise.reject("E_MODEL", t.message ?: "download failed", t) }
            }.start()
        }

        Function("start") {
            if (!ExiWakeService.modelReady(context)) throw IllegalStateException("Model not downloaded")
            // Never start a microphone service without the permission (it would only stop again).
            if (!SafeSpeechService.hasMicPermission(context)) {
                ExiWakeService.micState = "permission"
                false
            } else {
                ExiWakeService.micState = "ok"
                ExiWakeService.start(context)
                true
            }
        }
        Function("stop") { ExiWakeService.stop(context) }
        // The app taking the microphone itself: the pause is now the app's, the service must not undo it.
        Function("pause") { ExiWakeService.pausedByWake = false; ExiWakeService.paused = true; ExiWakeService.instance?.setPaused(true) }
        Function("resume") { ExiWakeService.paused = false; ExiWakeService.instance?.setPaused(false) }

        /** The request captured right after "Hey Exi": state idle | listening | done | error | unavailable. */
        Function("wakeSpeech") {
            mapOf("state" to ExiWakeService.cmdState, "partial" to ExiWakeService.cmdPartial, "text" to ExiWakeService.cmdText)
        }
        Function("ackWakeSpeech") { ExiWakeService.cmdState = "idle"; ExiWakeService.cmdText = ""; ExiWakeService.cmdPartial = "" }
        /** BCP-47 tag for that capture, e.g. "te-IN" (the app's language). */
        Function("setLanguage") { lang: String ->
            context.getSharedPreferences(ExiWakeService.PREFS, Context.MODE_PRIVATE).edit().putString("lang", lang).apply()
        }

        /** True while the app is forward because of the wake phrase (cleared by finishWakeSession / going to background). */
        Function("consumeWake") { ExiWakeService.pendingWake }

        Function("canDrawOverlays") { Settings.canDrawOverlays(context) }
        Function("openOverlaySettings") {
            val i = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(i)
        }
        Function("isIgnoringBatteryOptimizations") {
            val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
            pm.isIgnoringBatteryOptimizations(context.packageName)
        }
        Function("requestIgnoreBatteryOptimizations") {
            try {
                @Suppress("BatteryLife")
                val i = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(i)
            } catch (_: Throwable) {
                context.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
        }

        /** Done talking over the lock screen: drop the show-when-locked flags and hide the app again. */
        Function("finishWakeSession") {
            ExiWakeService.pendingWake = false
            val a = appContext.currentActivity
            if (a != null) a.runOnUiThread {
                setLockFlags(a, false)
                try { a.moveTaskToBack(true) } catch (_: Throwable) {}
            }
        }

        // MainActivity is declared show-when-locked (app.plugin.js) so a wake can light the screen and
        // appear over the keyguard. Every ordinary foreground (no pending wake) clears those flags again,
        // so locking the phone while using the app hides it like any other app.
        OnCreate { applyLockFlags() }
        OnNewIntent { ExiWakeService.lastForegroundAt = System.currentTimeMillis(); applyLockFlags() }
        OnActivityEntersForeground {
            ExiWakeService.lastForegroundAt = System.currentTimeMillis()
            // The app is open now: the "Tap to talk to Exi" fallback notification has done its job.
            try { (context.getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager).cancel(ExiWakeService.WAKE_NOTIF_ID) } catch (_: Throwable) {}
            applyLockFlags()
        }
        OnActivityEntersBackground {
            ExiWakeService.pendingWake = false
            if (!callWantsLockScreen()) appContext.currentActivity?.let { a -> a.runOnUiThread { setLockFlags(a, false) } }
        }
    }

    private fun applyLockFlags() {
        val a = appContext.currentActivity ?: return
        // 29 Dec (tester: "incoming video call on a locked phone keeps switching between the call screen and the
        // wallpaper"): a ringing / ongoing call keeps ExiWave over the lock screen (exi-calls' AppVisibility). This
        // module used to clear the same flags on every foreground, which hid the screen behind the keyguard; the call
        // side then showed it again, and so on - a loop. While a call wants the lock screen, leave the flags alone.
        if (callWantsLockScreen()) return
        val on = ExiWakeService.pendingWake
        a.runOnUiThread { setLockFlags(a, on) }
    }

    /** Set by exi-calls' AppVisibility (a JVM-wide property, so the two modules need no link and survive minifying). */
    private fun callWantsLockScreen(): Boolean = System.getProperty("exiwave.callOverLock") == "true"

    private fun setLockFlags(a: Activity, on: Boolean) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) { a.setShowWhenLocked(on); a.setTurnScreenOn(on) }
            else {
                @Suppress("DEPRECATION")
                val flags = android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or android.view.WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                if (on) a.window.addFlags(flags) else a.window.clearFlags(flags)
            }
        } catch (_: Throwable) {}
    }
}
