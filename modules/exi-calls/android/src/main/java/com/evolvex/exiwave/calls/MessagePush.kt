package com.evolvex.exiwave.calls

import android.content.Context
import android.util.Log
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/**
 * Chat-message pushes, handled natively so they work while ExiWave is closed or frozen in the background
 * (the app's JavaScript may not run then).
 *
 * TC-290 — delivery receipt: the push carries this device's delivery id and a token only good for that one
 * delivery. Posting it tells the server "this phone received the message", and the sender's single grey
 * tick becomes two — without the person opening ExiWave. The message itself stays waiting (encrypted) on
 * the server until the app fetches it; "read" is never sent from here.
 *
 * TC-287 — sender name: the server can't know your contact names (and must not put message text in a push:
 * end-to-end encryption), so its banner says "New message". Here the title becomes the name saved on THIS
 * phone (your alias / address-book name, else their ExiWave name; group: the group's name). The text stays
 * "New message"; when ExiWave runs, it replaces the banner with the decrypted preview if previews are on.
 */
object MessagePush {
    private const val TAG = "ExiMsgPush"
    private const val PREFS = "exi_calls"

    fun onMessage(ctx: Context, data: Map<String, String>) {
        val f = CallPush.fields(data)
        val type = f["type"].orEmpty()
        if (type != "message.new" && type != "message.sync") return
        val deliveryId = f["deliveryId"].orEmpty()
        val token = f["ackToken"].orEmpty()
        if (deliveryId.isNotEmpty() && token.isNotEmpty()) ackDelivery(ctx, deliveryId, token)
        if (type == "message.new") renameTitle(ctx, data, f)
        if (type == "message.sync" && f["fallback"] == "1" && f["shown"] != "1" && !AppVisibility.visible) showFallback(ctx, data, f)
    }

    /**
     * 29 Dec (two-phone test): the server counted the phone as online (its socket hadn't timed out yet right after
     * ExiWave went to the background) and sent only the silent wake-up - so no banner until the app was opened
     * again. With ExiWave not on screen, that wake-up becomes the normal chat banner (name + "New message"): the push's
     * own title / text / channel, which expo-notifications then shows; the app replaces it with the preview when it
     * runs, exactly as for a normal chat push. A muted chat's wake-up has no fallback flag and stays silent.
     */
    private fun showFallback(ctx: Context, data: Map<String, String>, f: Map<String, String>) {
        try {
            @Suppress("UNCHECKED_CAST")
            val m = data as? MutableMap<String, String> ?: return
            val group = f["conversationType"] == "GROUP"
            val name = if (group) nameIn(ctx, "groupNames", f["groupId"].orEmpty()) else nameIn(ctx, "names", f["senderId"].orEmpty())
            m["title"] = name.ifEmpty { "ExiWave" }
            m["message"] = "New message"
            m["channelId"] = if (group) "groups-v2" else "messages-v2"
            Log.i(TAG, "silent wake-up shown as a banner (app not on screen)")
        } catch (t: Throwable) { Log.w(TAG, "fallback banner failed: ${t.message}") }
    }

    /** Swap the banner title for the saved name, in the push's own data (what expo-notifications reads). */
    private fun renameTitle(ctx: Context, data: Map<String, String>, f: Map<String, String>) {
        val group = f["conversationType"] == "GROUP"
        val name = if (group) nameIn(ctx, "groupNames", f["groupId"].orEmpty()) else nameIn(ctx, "names", f["senderId"].orEmpty())
        if (name.isEmpty()) return
        try {
            @Suppress("UNCHECKED_CAST")
            val m = data as? MutableMap<String, String> ?: return
            if (f["mention"] == "1" && group) m["title"] = "$name · @" else m["title"] = name
        } catch (t: Throwable) { Log.w(TAG, "title not changed: ${t.message}") }
    }

    fun nameIn(ctx: Context, key: String, id: String): String {
        if (id.isEmpty()) return ""
        return try {
            JSONObject(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(key, "{}") ?: "{}").optString(id)
        } catch (_: Throwable) { "" }
    }

    /** POST /public/deliveries/{id}/received {token}, off the push thread, retried twice on network errors. */
    private fun ackDelivery(ctx: Context, deliveryId: String, token: String) {
        val base = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("apiV1", null)
        if (base.isNullOrBlank()) return
        Thread {
            for (attempt in 0 until 3) {
                try {
                    val c = URL("${base.trimEnd('/')}/public/deliveries/${URLEncoder.encode(deliveryId, "UTF-8")}/received").openConnection() as HttpURLConnection
                    c.requestMethod = "POST"; c.connectTimeout = 8000; c.readTimeout = 8000; c.doOutput = true
                    c.setRequestProperty("Content-Type", "application/json")
                    c.outputStream.use { it.write(JSONObject().put("token", token).toString().toByteArray()) }
                    val code = c.responseCode
                    c.disconnect()
                    Log.i(TAG, "delivery confirmed: HTTP $code")
                    if (code < 500) return@Thread
                } catch (t: Throwable) { Log.w(TAG, "delivery confirm failed: ${t.message}") }
                try { Thread.sleep(if (attempt == 0) 2000L else 6000L) } catch (_: InterruptedException) { return@Thread }
            }
        }.start()
    }

    /** For Settings → "Calls & notifications check": when the last push of each kind reached this phone. */
    fun notePush(ctx: Context, data: Map<String, String>) {
        val type = CallPush.fields(data)["type"].orEmpty().ifEmpty { "unknown" }
        val kind = when {
            type.startsWith("call.") -> "call"
            type.startsWith("message.") -> "message"
            else -> "other"
        }
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putLong("lastPush_$kind", System.currentTimeMillis()).apply()
    }

    fun lastPush(ctx: Context, kind: String): Long = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong("lastPush_$kind", 0L)

    /** Settings → Notifications style ("" = default; see app features/notifications/notifStyle.ts). */
    fun saveNotifStyle(ctx: Context, suffix: String) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("notifStyle", suffix).apply()
    }

    private val STYLED = setOf("messages-v2", "groups-v2", "communities-v2", "default")

    /**
     * Android can't change a channel after it's made, so the app makes styled copies of the chat channels
     * (no vibration / no pop-up / hidden on the lock screen / no badge). The server names the original
     * channel; here the push is moved to the copy — only if that copy really exists on this phone.
     */
    fun restyle(ctx: Context, data: Map<String, String>) {
        try {
            val suffix = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("notifStyle", "") ?: ""
            if (suffix.isEmpty()) return
            @Suppress("UNCHECKED_CAST")
            val m = data as? MutableMap<String, String> ?: return
            val base = m["channelId"] ?: return
            if (base !in STYLED) return
            val target = "$base-$suffix"
            if (android.os.Build.VERSION.SDK_INT >= 26) {
                val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
                if (nm.getNotificationChannel(target) == null) return
            }
            m["channelId"] = target
        } catch (t: Throwable) { Log.w(TAG, "channel not changed: ${t.message}") }
    }

    fun saveGroupNames(ctx: Context, json: String) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("groupNames", json).apply()
    }
}
