package com.evolvex.exiwave.calls

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import expo.modules.kotlin.objects.ObjectDefinitionBuilder
import org.json.JSONObject
import java.text.DateFormat
import java.util.Date

/**
 * Reminders that ring like a call (tester row 106, 16 Nov).
 *
 * At the reminder's time an exact alarm (AlarmManager.setAlarmClock — allowed in Doze, and it lets us
 * start a foreground service from the background) wakes [ReminderAlarmReceiver]. That starts
 * [ReminderRingService], which keeps the app alive while [Ringer] rings (phone ringtone + vibration,
 * following the ringer switch) and shows a full-screen notification: the [ReminderAlertActivity] over
 * the lock screen / other apps, with Snooze 10 min / Dismiss / Open in ExiWave.
 *
 * Without the exact-alarm permission the alarm is set with setAndAllowWhileIdle (may be a few minutes
 * late) and schedule() says "inexact". Everything is wrapped: a reminder must never crash the app.
 * Alarms are kept in SharedPreferences so they survive a reboot (re-set on BOOT_COMPLETED).
 */
object ReminderAlarm {
    private const val TAG = "ExiReminder"
    const val CHANNEL = "reminders-ring-v1"
    const val ACTION_FIRE = "com.evolvex.exiwave.reminder.FIRE"
    const val ACTION_SNOOZE = "com.evolvex.exiwave.reminder.SNOOZE"
    const val ACTION_DISMISS = "com.evolvex.exiwave.reminder.DISMISS"
    const val ACTION_OPEN = "com.evolvex.exiwave.reminder.OPEN"
    /** Stop the ringing but leave the (now quiet) notification. */
    const val ACTION_SILENCE = "com.evolvex.exiwave.reminder.SILENCE"
    const val EXTRA_ID = "reminderAlarmId"
    const val RING_MS = 120_000L
    private const val SNOOZE_MS = 10 * 60_000L
    private const val PREFS = "exi_reminder_alarms"

    /** The reminder ringing right now (one at a time; a newer one replaces it). */
    @Volatile var ringingId: String? = null
        private set

    fun notificationId(id: String) = 0x5E00_0000 or (id.hashCode() and 0x00FF_FFFF)

    private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun entry(ctx: Context, id: String): JSONObject? = try { prefs(ctx).getString(id, null)?.let { JSONObject(it) } } catch (_: Throwable) { null }

    /** Alarms that went off here (id → when), kept apart from [prefs] so they never count as scheduled ones. */
    private fun firedLog(ctx: Context) = ctx.applicationContext.getSharedPreferences("exi_reminder_fired", Context.MODE_PRIVATE)
    private const val HANDLED_MS = 6 * 3600_000L

    /**
     * Does this phone ring Exi reminder [reminderId] itself? Then the server's "reminder.due" / "reminder.alarm"
     * push is a second alert for the same thing (phone, 1 Dec: "check QA — A reminder is due." next to the
     * ringing alarm) and is dropped. True while the alarm is set, ringing or snoozed, and for a few hours after.
     */
    fun ringsHere(context: Context, reminderId: String): Boolean {
        if (reminderId.isEmpty()) return false
        val ctx = context.applicationContext
        val id = "exi:$reminderId"
        if (entry(ctx, id) != null) return true
        return try { System.currentTimeMillis() - firedLog(ctx).getLong(id, 0L) < HANDLED_MS } catch (_: Throwable) { false }
    }

    private fun noteFired(ctx: Context, id: String) {
        try {
            val log = firedLog(ctx)
            val now = System.currentTimeMillis()
            val ed = log.edit().putLong(id, now)
            for ((k, v) in log.all) if (v is Long && now - v > HANDLED_MS) ed.remove(k)
            ed.apply()
        } catch (_: Throwable) {}
    }

    fun canExact(ctx: Context): Boolean = try {
        if (Build.VERSION.SDK_INT < 31) true
        else (ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager).canScheduleExactAlarms()
    } catch (_: Throwable) { false }

    private fun firePending(ctx: Context, id: String, flags: Int): PendingIntent? {
        val i = Intent(ctx, ReminderAlarmReceiver::class.java)
            .setAction(ACTION_FIRE)
            .setData(Uri.parse("exireminder://alarm/${Uri.encode(id)}"))
            .putExtra(EXTRA_ID, id)
        return PendingIntent.getBroadcast(ctx, id.hashCode(), i, flags or PendingIntent.FLAG_IMMUTABLE)
    }

    /** Opens the app (shown by the system for setAlarmClock: tapping the alarm icon). */
    private fun launchPending(ctx: Context): PendingIntent? = try {
        val i = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName) ?: return null
        PendingIntent.getActivity(ctx, 0x5E01, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    } catch (_: Throwable) { null }

    /**
     * Ring at [atMs]. [labelsJson] = {"snooze","dismiss","open","channel","reminder"} in the app's language.
     * Returns "exact", "inexact" or "failed".
     */
    fun schedule(context: Context, id: String, atMs: Long, title: String, body: String, link: String, labelsJson: String): String {
        val ctx = context.applicationContext
        return try {
            val e = JSONObject().put("id", id).put("at", atMs).put("title", title).put("body", body).put("link", link)
                .put("labels", try { JSONObject(labelsJson) } catch (_: Throwable) { JSONObject() })
            prefs(ctx).edit().putString(id, e.toString()).apply()
            setAlarm(ctx, id, atMs)
        } catch (t: Throwable) { Log.w(TAG, "schedule failed", t); "failed" }
    }

    private fun setAlarm(ctx: Context, id: String, atMs: Long): String {
        val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = firePending(ctx, id, PendingIntent.FLAG_UPDATE_CURRENT) ?: return "failed"
        val at = maxOf(atMs, System.currentTimeMillis() + 1000)
        if (canExact(ctx)) {
            try {
                am.setAlarmClock(AlarmManager.AlarmClockInfo(at, launchPending(ctx)), pi)
                return "exact"
            } catch (t: SecurityException) { Log.w(TAG, "exact alarm refused", t) }
        }
        return try {
            if (Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi) else am.set(AlarmManager.RTC_WAKEUP, at, pi)
            "inexact"
        } catch (t: Throwable) { Log.w(TAG, "alarm failed", t); "failed" }
    }

    /**
     * Cancel an alarm that hasn't gone off yet. One that already rang is left alone: the app reconciles
     * with the server right when it opens (where that reminder is now FIRED), and that must not silence
     * or remove the alert the person is looking at — Dismiss / Snooze clear it. A snoozed one is kept too
     * (the server already counts it as fired).
     */
    fun cancel(context: Context, id: String) {
        val ctx = context.applicationContext
        val e = entry(ctx, id)
        if (e != null && (e.optBoolean("fired", false) || e.optBoolean("snoozed", false))) return
        try {
            firePending(ctx, id, PendingIntent.FLAG_NO_CREATE)?.let { pi ->
                (ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager).cancel(pi)
                pi.cancel()
            }
        } catch (_: Throwable) {}
        try { prefs(ctx).edit().remove(id).apply() } catch (_: Throwable) {}
        if (ringingId == id) stopRinging(ctx, id, removeNotification = true)
    }

    /** After a reboot: set every alarm that's still ahead again; ring the ones missed while off. */
    fun rescheduleAll(context: Context) {
        val ctx = context.applicationContext
        try {
            val now = System.currentTimeMillis()
            for ((id, _) in prefs(ctx).all) {
                val e = entry(ctx, id) ?: continue
                val at = e.optLong("at", 0L)
                if (e.optBoolean("fired", false)) { if (now - at > 24 * 3600_000L) prefs(ctx).edit().remove(id).apply(); continue }
                if (at > now) setAlarm(ctx, id, at)
                else if (now - at < 15 * 60_000L) setAlarm(ctx, id, now + 5000)
                else prefs(ctx).edit().remove(id).apply()
            }
        } catch (t: Throwable) { Log.w(TAG, "reschedule failed", t) }
    }

    /** The alarm went off: ring + full-screen alert (through the foreground service when allowed). */
    fun fire(context: Context, id: String) {
        val ctx = context.applicationContext
        val e = entry(ctx, id) ?: return // cancelled meanwhile
        try { prefs(ctx).edit().putString(id, e.put("fired", true).toString()).apply() } catch (_: Throwable) {}
        noteFired(ctx, id)
        ringingId = id
        val svc = Intent(ctx, ReminderRingService::class.java).setAction(ACTION_FIRE).putExtra(EXTRA_ID, id)
        try {
            if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(svc) else ctx.startService(svc)
        } catch (t: Throwable) {
            // Background start refused (no exact-alarm exemption): ring and notify directly.
            Log.w(TAG, "ring service refused, ringing directly", t)
            try { buildNotification(ctx, id)?.let { NotificationManagerCompat.from(ctx).notify(notificationId(id), it) } } catch (_: SecurityException) {} catch (_: Throwable) {}
            try { Ringer.start(ctx, RING_MS) } catch (_: Throwable) {}
        }
    }

    fun snooze(context: Context, id: String) {
        val ctx = context.applicationContext
        stopRinging(ctx, id, removeNotification = true)
        try {
            val e = entry(ctx, id) ?: return
            val at = System.currentTimeMillis() + SNOOZE_MS
            e.put("at", at).put("fired", false).put("snoozed", true)
            prefs(ctx).edit().putString(id, e.toString()).apply()
            setAlarm(ctx, id, at)
        } catch (t: Throwable) { Log.w(TAG, "snooze failed", t) }
    }

    fun dismiss(context: Context, id: String) {
        val ctx = context.applicationContext
        stopRinging(ctx, id, removeNotification = true)
        try { prefs(ctx).edit().remove(id).apply() } catch (_: Throwable) {}
    }

    /** Dismiss and open the reminder in the app (exiwave:// link). Called from an activity, so it may start one. */
    fun open(context: Context, id: String) {
        val link = entry(context, id)?.optString("link", "") ?: ""
        dismiss(context, id)
        try {
            val i = if (link.isNotEmpty()) Intent(Intent.ACTION_VIEW, Uri.parse(link)).setPackage(context.packageName)
                    else context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            context.startActivity(i)
        } catch (t: Throwable) { Log.w(TAG, "open failed", t) }
    }

    fun ringStopped(id: String) { if (ringingId == id) ringingId = null }

    fun stopRinging(context: Context, id: String?, removeNotification: Boolean) {
        val ctx = context.applicationContext
        val was = ringingId
        if (id == null || was == id || was == null) {
            ringingId = null
            try { Ringer.stop() } catch (_: Throwable) {}
            try { ctx.startService(Intent(ctx, ReminderRingService::class.java).setAction(if (removeNotification) ACTION_DISMISS else ACTION_SILENCE).putExtra(EXTRA_ID, id ?: was)) } catch (_: Throwable) {}
        }
        if (removeNotification && id != null) try { NotificationManagerCompat.from(ctx).cancel(notificationId(id)) } catch (_: Throwable) {}
    }

    private fun ensureChannel(ctx: Context, name: String) {
        if (Build.VERSION.SDK_INT < 26) return
        try {
            val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (nm.getNotificationChannel(CHANNEL) == null) {
                nm.createNotificationChannel(NotificationChannel(CHANNEL, name, NotificationManager.IMPORTANCE_HIGH).apply {
                    setSound(null, null) // Ringer rings
                    enableVibration(false)
                    setBypassDnd(true)
                    lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                })
            }
        } catch (_: Throwable) {}
    }

    fun timeText(at: Long): String = try { DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(at)) } catch (_: Throwable) { "" }

    /** [ringing] = the live, full-screen version; false = the quiet "missed reminder" left after the ring time. */
    fun buildNotification(ctx: Context, id: String, ringing: Boolean = true): Notification? {
        val e = entry(ctx, id) ?: return null
        val labels = e.optJSONObject("labels") ?: JSONObject()
        fun label(k: String, def: String) = labels.optString(k, "").ifEmpty { def }
        ensureChannel(ctx, label("channel", "Reminders"))
        val title = e.optString("title", "").ifEmpty { label("reminder", "Reminder") }
        val body = e.optString("body", "").ifEmpty { timeText(e.optLong("at", System.currentTimeMillis())) }
        val req = id.hashCode()
        fun activity(action: String, code: Int): PendingIntent = PendingIntent.getActivity(ctx, req + code,
            Intent(ctx, ReminderAlertActivity::class.java).setAction(action).putExtra(EXTRA_ID, id)
                .setData(Uri.parse("exireminder://alert/${Uri.encode(id)}/$action"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        fun broadcast(action: String, code: Int): PendingIntent = PendingIntent.getBroadcast(ctx, req + code,
            Intent(ctx, ReminderAlarmReceiver::class.java).setAction(action).putExtra(EXTRA_ID, id)
                .setData(Uri.parse("exireminder://action/${Uri.encode(id)}/$action")),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val icon = ctx.resources.getIdentifier("notification_icon", "drawable", ctx.packageName).takeIf { it != 0 } ?: ctx.applicationInfo.icon
        val b = NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(icon)
            .setContentTitle(title)
            .setContentText(body)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(ringing)
            .setAutoCancel(false)
            .setOnlyAlertOnce(true)
            .setShowWhen(true)
            .setWhen(e.optLong("at", System.currentTimeMillis()))
            .setContentIntent(activity("show", 1))
            .setDeleteIntent(broadcast(ACTION_DISMISS, 6))
            .addAction(0, label("snooze", "Snooze 10 min"), broadcast(ACTION_SNOOZE, 3))
            .addAction(0, label("dismiss", "Dismiss"), broadcast(ACTION_DISMISS, 4))
            .addAction(0, label("open", "Open in ExiWave"), activity(ACTION_OPEN, 5))
        if (ringing) b.setFullScreenIntent(activity("show", 2), true)
        return b.build()
    }

    /**
     * Open this app's own page for exact alarms ("exact", Android 12+) or full-screen notifications
     * ("fullScreen", Android 14+), so a reminder made with Hey Exi can ring on time over other apps
     * (tester row 41, 23 Nov). Falls back to the app's info page; false when nothing could open.
     */
    fun openSettings(context: Context, which: String): Boolean {
        val pkg = Uri.parse("package:" + context.packageName)
        val action = when (which) {
            "exact" -> if (Build.VERSION.SDK_INT >= 31) Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM else null
            "fullScreen" -> if (Build.VERSION.SDK_INT >= 34) Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT else null
            else -> null
        }
        val tries = listOfNotNull(action?.let { Intent(it, pkg) }, Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg))
        for (i in tries) {
            try { context.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return true } catch (_: Throwable) {}
        }
        return false
    }

    /** One line in ExiCallsModule's definition registers these for JS (src/features/reminders/nativeAlarm.ts). */
    fun register(builder: ObjectDefinitionBuilder, context: () -> Context?) {
        builder.Function("scheduleReminderAlarm") { id: String, atMs: Double, title: String, body: String, link: String, labelsJson: String ->
            val c = context() ?: return@Function "failed"
            schedule(c, id, atMs.toLong(), title, body, link, labelsJson)
        }
        builder.Function("cancelReminderAlarm") { id: String ->
            val c = context() ?: return@Function false
            cancel(c, id); true
        }
        builder.Function("canScheduleExactAlarms") {
            context()?.let { canExact(it) } ?: false
        }
        builder.Function("stopReminderRinging") {
            val c = context() ?: return@Function false
            ringingId?.let { stopRinging(c, it, removeNotification = false) }; true
        }
        builder.Function("openReminderSettings") { which: String ->
            val c = context() ?: return@Function false
            openSettings(c, which)
        }
        builder.Function("scheduledReminderAlarms") {
            val c = context() ?: return@Function emptyList<String>()
            try { c.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).all.keys.toList() } catch (_: Throwable) { emptyList<String>() }
        }
    }
}

/** Alarm went off / Snooze / Dismiss from the notification / phone restarted. */
class ReminderAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        try {
            val id = intent.getStringExtra(ReminderAlarm.EXTRA_ID)
            when (intent.action) {
                ReminderAlarm.ACTION_FIRE -> if (id != null) ReminderAlarm.fire(context, id)
                ReminderAlarm.ACTION_SNOOZE -> if (id != null) ReminderAlarm.snooze(context, id)
                ReminderAlarm.ACTION_DISMISS -> if (id != null) ReminderAlarm.dismiss(context, id)
                Intent.ACTION_BOOT_COMPLETED, "android.intent.action.QUICKBOOT_POWERON", Intent.ACTION_MY_PACKAGE_REPLACED,
                "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED" -> ReminderAlarm.rescheduleAll(context)
            }
        } catch (t: Throwable) { Log.w("ExiReminder", "receiver failed", t) }
    }
}

/**
 * Keeps the process alive while a reminder rings (a plain receiver's process may be frozen within
 * seconds, cutting the ringtone). Its notification IS the reminder's full-screen notification.
 * Stops itself after [ReminderAlarm.RING_MS], leaving the notification (no longer ringing).
 */
class ReminderRingService : Service() {
    private val main = Handler(Looper.getMainLooper())
    private var current: String? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        try {
            val id = intent?.getStringExtra(ReminderAlarm.EXTRA_ID)
            if (intent?.action == ReminderAlarm.ACTION_FIRE && id != null) {
                val n = ReminderAlarm.buildNotification(this, id)
                if (n == null) {
                    // Started with startForegroundService: Android closes the app unless startForeground is
                    // called, even when there's nothing to show. Go foreground briefly, then stop.
                    goForegroundBriefly()
                    finish(false); return START_NOT_STICKY
                }
                val nid = ReminderAlarm.notificationId(id)
                if (Build.VERSION.SDK_INT >= 29) startForeground(nid, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
                else startForeground(nid, n)
                current = id
                Ringer.start(this, ReminderAlarm.RING_MS)
                main.removeCallbacksAndMessages(null)
                main.postDelayed({ timeUp(id) }, ReminderAlarm.RING_MS)
            } else if (intent?.action == ReminderAlarm.ACTION_SILENCE && current != null) {
                timeUp(current!!)
            } else finish(true)
        } catch (t: Throwable) {
            Log.w("ExiReminder", "ring service failed", t)
            // Could not go foreground: still ring and show the alert.
            val id = intent?.getStringExtra(ReminderAlarm.EXTRA_ID)
            if (intent?.action == ReminderAlarm.ACTION_FIRE && id != null) {
                try { ReminderAlarm.buildNotification(this, id)?.let { NotificationManagerCompat.from(this).notify(ReminderAlarm.notificationId(id), it) } } catch (_: Throwable) {}
                try { Ringer.start(this, ReminderAlarm.RING_MS) } catch (_: Throwable) {}
            }
            finish(false)
        }
        return START_NOT_STICKY
    }

    /** Rang for the whole time and nobody answered: stop ringing, keep the notification as a missed reminder. */
    private fun timeUp(id: String) {
        if (current != id) return
        try { Ringer.stop() } catch (_: Throwable) {}
        ReminderAlarm.ringStopped(id)
        finish(true)
        try { ReminderAlarm.buildNotification(this, id, ringing = false)?.let { NotificationManagerCompat.from(this).notify(ReminderAlarm.notificationId(id), it) } } catch (_: Throwable) {}
    }

    private fun goForegroundBriefly() {
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                val nm = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
                if (nm.getNotificationChannel(ReminderAlarm.CHANNEL) == null)
                    nm.createNotificationChannel(NotificationChannel(ReminderAlarm.CHANNEL, "Reminders", NotificationManager.IMPORTANCE_HIGH))
            }
            val icon = applicationInfo.icon
            val n = NotificationCompat.Builder(this, ReminderAlarm.CHANNEL).setSmallIcon(icon).setContentTitle("ExiWave").build()
            if (Build.VERSION.SDK_INT >= 29) startForeground(0x5e11, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK) else startForeground(0x5e11, n)
        } catch (t: Throwable) { Log.w("ExiReminder", "brief foreground failed", t) }
    }

    private fun finish(removeNotification: Boolean) {
        main.removeCallbacksAndMessages(null)
        try {
            if (Build.VERSION.SDK_INT >= 24) stopForeground(if (removeNotification) STOP_FOREGROUND_REMOVE else STOP_FOREGROUND_DETACH)
            else @Suppress("DEPRECATION") stopForeground(removeNotification)
        } catch (_: Throwable) {}
        current = null
        stopSelf()
    }

    override fun onDestroy() {
        main.removeCallbacksAndMessages(null)
        super.onDestroy()
    }
}
