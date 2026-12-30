package com.evolvex.exiwave.calls

import android.app.ActivityManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/**
 * Receives every push before expo-notifications does (higher intent-filter priority). Incoming-call
 * pushes are handled here when ExiWave isn't on screen, even when the app was closed:
 *  - on a normal phone call → tell the server "busy" (the caller sees "On another call"), don't ring;
 *  - otherwise → ring like a phone call (looping ringtone + vibration) with the full-screen call
 *    notification, until it's answered, declined, cancelled or 45 s pass.
 * Everything else (and calls while the app is open, which the app handles itself) goes on to
 * expo-notifications unchanged.
 */
class ExiCallMessagingService : FirebaseMessagingService() {
    /**
     * expo-notifications' own handler (looked up by name, so this module doesn't need a build-time link
     * to expo-notifications). Everything that isn't an incoming-call push, and every new push token,
     * goes to it exactly as if its own service had received it.
     */
    private val expo: Any? by lazy {
        try {
            Class.forName("expo.modules.notifications.service.delegates.FirebaseMessagingDelegate")
                .getConstructor(Context::class.java).newInstance(this)
        } catch (t: Throwable) { Log.e("ExiCallPush", "expo-notifications handler not found", t); null }
    }

    private fun toExpo(method: String, argType: Class<*>?, arg: Any?) {
        val d = expo ?: return
        try {
            if (argType == null) d.javaClass.getMethod(method).invoke(d)
            else d.javaClass.getMethod(method, argType).invoke(d, arg)
        } catch (t: Throwable) { Log.e("ExiCallPush", "expo-notifications $method failed", t) }
    }

    override fun onMessageReceived(remoteMessage: RemoteMessage) {
        try { MessagePush.notePush(applicationContext, remoteMessage.data) } catch (_: Throwable) {}
        val handled = try { CallPush.handle(applicationContext, remoteMessage.data, remoteMessage.sentTime) } catch (t: Throwable) { Log.w("ExiCallPush", "call push failed", t); false }
        if (!handled && reminderRingsHere(remoteMessage.data)) return
        if (!handled) {
            // Chat pushes: confirm delivery and put the saved name on the banner, even with ExiWave closed.
            try { MessagePush.onMessage(applicationContext, remoteMessage.data) } catch (t: Throwable) { Log.w("ExiCallPush", "message push failed", t) }
            // Settings → Notifications (vibration / pop-up / lock screen / badge): use the app's styled channel.
            try { MessagePush.restyle(applicationContext, remoteMessage.data) } catch (_: Throwable) {}
            toExpo("onMessageReceived", RemoteMessage::class.java, remoteMessage)
        }
    }

    /** The server's reminder push for a reminder this phone rings itself: drop it (one alert, not two). */
    private fun reminderRingsHere(data: Map<String, String>): Boolean = try {
        val f = CallPush.fields(data)
        val type = f["type"].orEmpty()
        (type == "reminder.due" || type == "reminder.alarm") && ReminderAlarm.ringsHere(applicationContext, f["reminderId"].orEmpty())
            .also { if (it) Log.i("ExiCallPush", "reminder push dropped: this phone rings it") }
    } catch (_: Throwable) { false }

    override fun onNewToken(token: String) = toExpo("onNewToken", String::class.java, token)

    override fun onDeletedMessages() = toExpo("onDeletedMessages", null, null)
}

object CallPush {
    private const val TAG = "ExiCallPush"
    private const val PREFS = "exi_calls"
    const val RING_MS = 45_000L
    const val STALE_MS = 10 * 60_000L

    /**
     * TC-322: how calls ring while ExiWave is closed — the app-wide choice and each caller's own (from
     * Settings → Notifications → Ringtone and a contact's notification settings), saved by the app:
     * {"default":{"ring":"bundled|default|none","vibrate":true},"callers":{"<userId>":{...}}}.
     */
    fun saveRingPrefs(ctx: Context, json: String) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("ring", json).apply()
    }

    /** (tone, vibrate) for this caller: their own setting, else the app-wide one, else ExiWave's tone + vibration. */
    fun ringFor(ctx: Context, callerId: String): Pair<String, Boolean> = try {
        val o = JSONObject(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("ring", "{}") ?: "{}")
        val c = o.optJSONObject("callers")?.optJSONObject(callerId) ?: o.optJSONObject("default")
        if (c == null) "bundled" to true else c.optString("ring", "bundled") to c.optBoolean("vibrate", true)
    } catch (_: Throwable) { "bundled" to true }

    /** Saved by the app (ExiCalls.setCallConfig): where the server is, and contact names for the call screen. */
    fun saveConfig(ctx: Context, apiV1: String, namesJson: String) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("apiV1", apiV1).putString("names", namesJson).apply()
    }

    /** Push payload: Expo puts our data in "body" (a JSON string); fall back to flat keys. */
    fun fields(data: Map<String, String>): Map<String, String> {
        val out = HashMap<String, String>(data)
        try {
            data["body"]?.let { b -> val o = JSONObject(b); o.keys().forEach { k -> out[k] = o.optString(k) } }
        } catch (_: Throwable) {}
        return out
    }

    /** Call ids this process already rang for (a push can arrive twice: two pushes, a retry). */
    private val rung = LinkedHashSet<String>()
    /** 30 Dec: the "busy" token of each call ringing now, so a phone call answered WHILE it rings can still say busy. */
    private val busyTokens = java.util.concurrent.ConcurrentHashMap<String, String>()

    /**
     * 30 Dec (owner: "when I get a call from ExiWave while talking on a normal phone call, after the phone call I hear
     * the ring"): a normal phone call became active while an ExiWave call was ringing (it rang silently under the phone
     * call and was heard again afterwards). Stop ringing now and tell the caller "On another call".
     */
    fun busyWhileRinging(ctx: Context, callId: String) {
        val token = busyTokens.remove(callId).orEmpty()
        cancel(ctx, callId)
        Thread { reportBusy(ctx, callId, token) }.start()
    }

    /** A call invitation older than the ring time is over: never ring for it (TC-275, expired invitations). */
    fun expired(sentTime: Long, now: Long): Boolean = sentTime > 0 && now - sentTime > RING_MS

    fun handle(ctx: Context, data: Map<String, String>, sentTime: Long = 0L): Boolean {
        val f = fields(data)
        val callId = f["callId"].orEmpty()
        when (f["type"]) {
            "call.cancelled" -> {
                if (callId.isNotEmpty()) cancel(ctx, callId)
                return false // the app (if running) also hears about it
            }
            "call.incoming" -> {
                if (callId.isEmpty() || appInForeground(ctx)) return false // the app shows its own call screen
                // 17 Dec (tester TC44): the phone's clock is not trusted any more — a phone whose clock was a minute
                // off dropped EVERY call push as "too old", so calls only showed once ExiWave was opened. FCM already
                // drops call pushes after 45 s (ttl); a push that is plainly stale (10 min) is still ignored, and for
                // anything else the server's answer to "it's ringing" says whether the call is still on (see below).
                if (sentTime > 0 && System.currentTimeMillis() - sentTime > STALE_MS) { Log.i(TAG, "call push is stale: ignored"); return true }
                synchronized(rung) {
                    if (!rung.add(callId)) return true // already ringing for this call: never a second ring / screen
                    while (rung.size > 20) rung.remove(rung.first())
                }
                if (PhoneCall.state(ctx) == "offhook") {
                    reportBusy(ctx, callId, f["busyToken"].orEmpty())
                    return true // never ring over a phone call
                }
                val from = f["callerId"].orEmpty()
                val media = if (f["media"] == "VIDEO") "VIDEO" else "AUDIO"
                val q = "callId=${enc(callId)}&from=${enc(from)}&media=$media"
                val (tone, vibrate) = ringFor(ctx, from)
                // TC-322: a short foreground service shows the call and rings, so Android keeps ExiWave running
                // while it rings (with the app in the background or closed the ringtone used to stop at once).
                // The name saved on this phone, else the caller's ExiWave name from the push (18 Dec), else "ExiWave".
                val name = nameOf(ctx, from).takeIf { it != "ExiWave" } ?: f["callerName"].orEmpty().ifBlank { "ExiWave" }
                f["busyToken"]?.takeIf { it.isNotBlank() }?.let { busyTokens[callId] = it }
                if (!IncomingCallService.start(ctx, callId, name, media == "VIDEO", "exiwave://call-action?$q", tone, vibrate)) {
                    show(ctx, callId, name, media == "VIDEO", "exiwave://call-action?$q")
                    Ringer.start(ctx, RING_MS, tone, vibrate)
                }
                // The phone is ringing: tell the server, so the caller's screen goes "Calling…" → "Ringing".
                // (Only the running app used to report it, so with ExiWave closed the caller never saw "Ringing".)
                reportRinging(ctx, callId, f["ringToken"].orEmpty().ifBlank { f["busyToken"].orEmpty() }) {
                    Log.i(TAG, "call already over on the server: stop ringing"); cancel(ctx, callId)
                }
                return true
            }
        }
        return false
    }

    fun cancel(ctx: Context, callId: String) {
        IncomingCallService.stop(ctx, callId.ifEmpty { null })
        Ringer.stop()
        try { NotificationManagerCompat.from(ctx).cancel(callId.hashCode()) } catch (_: Throwable) {}
    }

    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

    private fun nameOf(ctx: Context, userId: String): String = try {
        val names = JSONObject(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("names", "{}") ?: "{}")
        names.optString(userId).ifBlank { "ExiWave" }
    } catch (_: Throwable) { "ExiWave" }

    /** An ExiWave screen is on show (then the app rings itself). Both must agree — see AppVisibility. */
    private fun appInForeground(ctx: Context): Boolean = try {
        val am = ctx.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        AppVisibility.visible &&
            am.runningAppProcesses?.any { it.processName == ctx.packageName && it.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND } == true
    } catch (_: Throwable) { false }

    /** Runs on the push thread (allowed to block briefly). Failure = the caller just sees it ring out. */
    private fun reportBusy(ctx: Context, callId: String, token: String) {
        val base = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("apiV1", null)
        if (token.isBlank() || base.isNullOrBlank()) return
        try {
            val c = URL("$base/public/calls/${enc(callId)}/busy").openConnection() as HttpURLConnection
            c.requestMethod = "POST"; c.connectTimeout = 8000; c.readTimeout = 8000; c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json")
            c.outputStream.use { it.write(JSONObject().put("token", token).toString().toByteArray()) }
            Log.i(TAG, "busy reported: HTTP ${c.responseCode}")
            c.disconnect()
        } catch (t: Throwable) { Log.w(TAG, "busy report failed: ${t.message}") }
    }

    /**
     * POST /public/calls/{id}/ringing {token} (no login: the signed token from the push is the proof). Off the
     * push thread so ringing never waits on the network. An older server without this endpoint answers 404:
     * nothing happens and the caller just stays on "Calling…" as before.
     */
    private fun reportRinging(ctx: Context, callId: String, token: String, onOver: () -> Unit = {}) {
        val base = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("apiV1", null)
        if (token.isBlank() || base.isNullOrBlank()) return
        Thread {
            for (attempt in 0 until 2) {
                try {
                    val c = URL("${base.trimEnd('/')}/public/calls/${enc(callId)}/ringing").openConnection() as HttpURLConnection
                    c.requestMethod = "POST"; c.connectTimeout = 8000; c.readTimeout = 8000; c.doOutput = true
                    c.setRequestProperty("Content-Type", "application/json")
                    c.outputStream.use { it.write(JSONObject().put("token", token).toString().toByteArray()) }
                    val code = c.responseCode
                    // {"data":{"alerted":false}} = the call is no longer ringing (answered elsewhere, cancelled, over).
                    val over = code == 200 && try { c.inputStream.bufferedReader().use { r -> JSONObject(r.readText()).optJSONObject("data")?.optBoolean("alerted", true) == false } } catch (_: Throwable) { false }
                    c.disconnect()
                    Log.i(TAG, "ringing reported: HTTP $code")
                    if (over) { onOver(); return@Thread }
                    if (code < 500) return@Thread
                } catch (t: Throwable) { Log.w(TAG, "ringing report failed: ${t.message}") }
                try { Thread.sleep(2000) } catch (_: InterruptedException) { return@Thread }
            }
        }.start()
    }

    /** The phone-style call notification (full screen on the lock screen, Answer / Decline). Silent: [Ringer] rings. */
    fun show(context: Context, callId: String, callerName: String, isVideo: Boolean, baseUrl: String) {
        val n = build(context, callId, callerName, isVideo, baseUrl) ?: return
        try { NotificationManagerCompat.from(context.applicationContext).notify(callId.hashCode(), n) } catch (_: SecurityException) { /* notifications off */ }
    }

    /** The call notification itself (also used by [IncomingCallService] as its foreground notification). */
    fun build(context: Context, callId: String, callerName: String, isVideo: Boolean, baseUrl: String): android.app.Notification? {
        val ctx = context.applicationContext
        val id = callId.hashCode()
        ensureChannel(ctx)
        fun pi(action: String, req: Int): PendingIntent {
            val i = Intent(Intent.ACTION_VIEW, Uri.parse("$baseUrl&action=$action")).apply {
                setPackage(ctx.packageName)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            }
            return PendingIntent.getActivity(ctx, id + req, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }
        val caller = Person.Builder().setName(callerName).setImportant(true).build()
        val icon = ctx.resources.getIdentifier("notification_icon", "drawable", ctx.packageName).takeIf { it != 0 } ?: ctx.applicationInfo.icon
        val n = NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(icon)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setOngoing(true)
            .setAutoCancel(false)
            .setTimeoutAfter(RING_MS)
            .setContentIntent(pi("show", 1))
            .setFullScreenIntent(pi("show", 2), true)
            .setStyle(NotificationCompat.CallStyle.forIncomingCall(caller, pi("decline", 3), pi("answer", 4)).setIsVideo(isVideo))
            .build()
        return n
    }

    const val CHANNEL = "calls-screen-v1"
    private fun ensureChannel(ctx: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Incoming call screen", NotificationManager.IMPORTANCE_HIGH).apply {
                setSound(null, null)
                enableVibration(false)
                lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
            })
        }
    }
}
