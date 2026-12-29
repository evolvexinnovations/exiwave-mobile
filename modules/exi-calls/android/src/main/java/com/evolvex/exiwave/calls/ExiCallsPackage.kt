package com.evolvex.exiwave.calls

import android.app.Application
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Log
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Crash recorder. Installed as early as Android allows (a content provider starts before the
 * Application and before React Native), it writes any crash that closes the app to:
 *   - the app's own storage (the app offers to share it on the next launch), and
 *   - Downloads/ExiWave-crash-<time>.txt, so it can be read with the Files app even when
 *     ExiWave closes before showing anything.
 */
class ExiCallsPackage : Package {
    override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
        listOf(object : ApplicationLifecycleListener {
            override fun onCreate(application: Application) {
                CrashRecorder.install(application)
                // Force Stop (Settings → Apps → ExiWave) makes Android delete every alarm the app had set, and
                // nothing tells the app. Re-arm the saved reminder alarms whenever the process starts — the same
                // step as after a reboot (idempotent: an alarm that is still set is simply replaced). Off the
                // main thread so start-up is not slowed. (QA TC-04, 30 Nov.)
                Thread({ try { ReminderAlarm.rescheduleAll(application) } catch (_: Throwable) {} }, "exi-rearm").start()
            }
        })
}

/** Starts before everything else in the app process (see the manifest's initOrder). */
class CrashRecorderProvider : ContentProvider() {
    override fun onCreate(): Boolean {
        context?.let { CrashRecorder.install(it.applicationContext) }
        // 18 Dec (owner): know whether an ExiWave screen is really on show (see AppVisibility).
        (context?.applicationContext as? android.app.Application)?.let { AppVisibility.install(it) }
        return true
    }
    override fun query(uri: Uri, p: Array<out String>?, s: String?, a: Array<out String>?, o: String?): Cursor? = null
    override fun getType(uri: Uri): String? = null
    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun delete(uri: Uri, s: String?, a: Array<out String>?): Int = 0
    override fun update(uri: Uri, values: ContentValues?, s: String?, a: Array<out String>?): Int = 0
}

/**
 * 18 Dec (owner: "outside ExiWave the call came as 'Someone is calling you' and opening it didn't ring"): whether an
 * ExiWave screen is actually showing. Android's process "importance" alone said FOREGROUND while ExiWave was in
 * the background on some phones (e.g. while "Hey Exi" or another ExiWave service runs), so the call push was left to
 * the plain notification instead of ringing. Counted from the activities' own resume / pause.
 */
object AppVisibility : android.app.Application.ActivityLifecycleCallbacks {
    @Volatile private var installed = false
    @Volatile private var resumed = 0
    val visible: Boolean get() = resumed > 0

    fun install(app: android.app.Application) {
        if (installed) return
        installed = true
        app.registerActivityLifecycleCallbacks(this)
    }

    /**
     * 18 Dec (owner: "a call should open ExiWave and show in the app like WhatsApp"): while a call rings or is on,
     * ExiWave's screen shows over the lock screen and turns the screen on (set by the app via setCallOverLock,
     * and straight away for a screen opened by the call notification, before the app's JS is running).
     */
    @Volatile var callOverLock = false
        private set
    @Volatile private var top: java.lang.ref.WeakReference<android.app.Activity>? = null

    fun setCallOverLock(on: Boolean) {
        callOverLock = on
        try { System.setProperty("exiwave.callOverLock", on.toString()) } catch (_: Throwable) {}
        top?.get()?.let { a -> a.runOnUiThread { applyLock(a, on) } }
    }

    private fun applyLock(a: android.app.Activity, on: Boolean) {
        // 29 Dec: tell exi-wake a call owns the lock-screen flags, so it doesn't clear them on every foreground (flicker).
        try { System.setProperty("exiwave.callOverLock", on.toString()) } catch (_: Throwable) {}
        try {
            if (android.os.Build.VERSION.SDK_INT >= 27) { a.setShowWhenLocked(on); a.setTurnScreenOn(on) }
            else {
                @Suppress("DEPRECATION")
                val f = android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or android.view.WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                if (on) a.window.addFlags(f) else a.window.clearFlags(f)
            }
        } catch (_: Throwable) {}
    }

    private fun openedForCall(a: android.app.Activity): Boolean =
        a.intent?.dataString?.contains("call-action") == true || IncomingCallService.ringing

    override fun onActivityResumed(a: android.app.Activity) {
        resumed++
        top = java.lang.ref.WeakReference(a)
        if (callOverLock || openedForCall(a)) applyLock(a, true)
    }
    override fun onActivityPaused(a: android.app.Activity) { resumed = maxOf(0, resumed - 1) }
    override fun onActivityCreated(a: android.app.Activity, b: android.os.Bundle?) {
        if (openedForCall(a)) applyLock(a, true)
    }
    override fun onActivityStarted(a: android.app.Activity) {}
    override fun onActivityStopped(a: android.app.Activity) {}
    override fun onActivitySaveInstanceState(a: android.app.Activity, b: android.os.Bundle) {}
    override fun onActivityDestroyed(a: android.app.Activity) {}
}

object CrashRecorder {
    const val FILE = "exi-last-crash.txt"
    @Volatile private var installed = false

    fun install(context: Context) {
        if (installed) return
        installed = true
        val app = context.applicationContext ?: context
        // A report from an earlier crash that the app never got to show: put a copy in Downloads too.
        try {
            val old = File(app.filesDir, FILE)
            if (old.exists() && !File(app.filesDir, "$FILE.exported").exists()) {
                toDownloads(app, old.readText(), Date())
                File(app.filesDir, "$FILE.exported").writeText("1")
            }
        } catch (_: Throwable) {}
        // Android's own record of how the app last ended (catches native crashes too, and crashes from
        // before this recorder existed). Runs off the main thread; writes only reports not exported yet.
        Thread { try { exportExitReasons(app) } catch (_: Throwable) {} }.start()
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            try { record(app, thread, error) } catch (_: Throwable) { /* never make a crash worse */ }
            previous?.uncaughtException(thread, error)
        }
    }

    private fun record(app: Context, thread: Thread, error: Throwable) {
        val version = try { app.packageManager.getPackageInfo(app.packageName, 0).versionName ?: "?" } catch (_: Throwable) { "?" }
        val now = Date()
        val text = buildString {
            append("ExiWave crash report\n")
            append("version $version · Android ${Build.VERSION.RELEASE} (SDK ${Build.VERSION.SDK_INT}) · ${Build.MANUFACTURER} ${Build.MODEL}\n")
            append(SimpleDateFormat("yyyy-MM-dd HH:mm:ss Z", Locale.US).format(now)).append(" · thread ").append(thread.name).append("\n\n")
            append(Log.getStackTraceString(error).take(16000))
        }
        try { File(app.filesDir, FILE).writeText(text); File(app.filesDir, "$FILE.exported").delete() } catch (_: Throwable) {}
        toDownloads(app, text, now)
        try { File(app.filesDir, "$FILE.exported").writeText("1") } catch (_: Throwable) {}
    }

    private fun exportExitReasons(app: Context) {
        if (Build.VERSION.SDK_INT < 30) return
        val am = app.getSystemService(Context.ACTIVITY_SERVICE) as android.app.ActivityManager
        val marker = File(app.filesDir, "exi-exit-exported.txt")
        val since = try { marker.readText().trim().toLong() } catch (_: Throwable) { 0L }
        val wanted = setOf(android.app.ApplicationExitInfo.REASON_CRASH, android.app.ApplicationExitInfo.REASON_CRASH_NATIVE, android.app.ApplicationExitInfo.REASON_ANR)
        val exits = am.getHistoricalProcessExitReasons(app.packageName, 0, 8).filter { it.timestamp > since && it.reason in wanted }
        if (exits.isEmpty()) return
        val fmt = SimpleDateFormat("yyyy-MM-dd HH:mm:ss Z", Locale.US)
        val version = try { app.packageManager.getPackageInfo(app.packageName, 0).versionName ?: "?" } catch (_: Throwable) { "?" }
        val text = buildString {
            append("ExiWave exit report (from Android)\n")
            append("version $version · Android ${Build.VERSION.RELEASE} (SDK ${Build.VERSION.SDK_INT}) · ${Build.MANUFACTURER} ${Build.MODEL}\n")
            for (e in exits) {
                val kind = when (e.reason) { android.app.ApplicationExitInfo.REASON_CRASH -> "CRASH (Java/Kotlin/JS)"; android.app.ApplicationExitInfo.REASON_CRASH_NATIVE -> "CRASH (native)"; else -> "NOT RESPONDING" }
                append("\n===== ").append(fmt.format(Date(e.timestamp))).append(" · ").append(kind).append(" · ").append(e.processName).append("\n")
                append("description: ").append(e.description ?: "-").append(" · status ").append(e.status).append("\n")
                try {
                    e.traceInputStream?.use { input ->
                        val bytes = input.readBytes()
                        // Native crashes come as a binary tombstone: keep its readable parts (signal, backtrace symbols).
                        val readable = if (e.reason == android.app.ApplicationExitInfo.REASON_CRASH_NATIVE)
                            Regex("[\\x20-\\x7E]{5,}").findAll(String(bytes, Charsets.ISO_8859_1)).map { it.value }.take(400).joinToString("\n")
                        else String(bytes, Charsets.UTF_8)
                        append(readable.take(20000)).append("\n")
                    }
                } catch (_: Throwable) {}
            }
        }
        toDownloads(app, text, Date(), "ExiWave-exit-")
        try { marker.writeText(exits.maxOf { it.timestamp }.toString()) } catch (_: Throwable) {}
    }

    private fun toDownloads(app: Context, text: String, now: Date, prefix: String = "ExiWave-crash-") {
        if (Build.VERSION.SDK_INT >= 29) {
            try {
                val name = prefix + SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(now) + ".txt"
                val values = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                    put(MediaStore.MediaColumns.MIME_TYPE, "text/plain")
                    put(MediaStore.MediaColumns.RELATIVE_PATH, "Download/")
                }
                val uri = app.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                if (uri != null) app.contentResolver.openOutputStream(uri)?.use { it.write(text.toByteArray()) }
            } catch (_: Throwable) {}
        }
    }

    /** Returns the saved report (and deletes it), or null. */
    fun take(context: Context): String? = try {
        val f = File(context.filesDir, FILE)
        if (f.exists()) f.readText().also { f.delete() } else null
    } catch (_: Throwable) { null }
}
