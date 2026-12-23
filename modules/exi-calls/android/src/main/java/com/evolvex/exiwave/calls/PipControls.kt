package com.evolvex.exiwave.calls

import android.app.Activity
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.drawable.Icon
import android.os.Build
import android.util.Rational
import java.util.concurrent.ConcurrentLinkedQueue

/**
 * 22 Dec (owner): Mute / Camera / End buttons on the video call's floating (picture-in-picture) window,
 * like WhatsApp. Android shows them as the window's own buttons; a tap comes back here as a broadcast,
 * is queued, and the JS call screen takes it with takePipAction() (it polls while in the window).
 */
object PipControls {
    private const val EXTRA = "pipAction"
    private val queue = ConcurrentLinkedQueue<String>()
    @Volatile private var receiver: BroadcastReceiver? = null
    @Volatile var muted = false
    @Volatile var videoOn = true
    @Volatile var autoEnter = false
    @Volatile var ratio = Rational(9, 16)

    private fun actionName(ctx: Context) = ctx.packageName + ".PIP_ACTION"

    private fun ensureReceiver(ctx: Context) {
        if (receiver != null) return
        synchronized(this) {
            if (receiver != null) return
            val r = object : BroadcastReceiver() {
                override fun onReceive(c: Context?, i: Intent?) {
                    val a = i?.getStringExtra(EXTRA) ?: return
                    if (a == "mute" || a == "video" || a == "end") queue.add(a)
                }
            }
            val f = IntentFilter(actionName(ctx))
            val app = ctx.applicationContext
            if (Build.VERSION.SDK_INT >= 33) app.registerReceiver(r, f, Context.RECEIVER_NOT_EXPORTED)
            else @Suppress("UnspecifiedRegisterReceiverFlag") app.registerReceiver(r, f)
            receiver = r
        }
    }

    private fun action(ctx: Context, code: Int, key: String, icon: Int, title: String): RemoteAction {
        val intent = Intent(actionName(ctx)).setPackage(ctx.packageName).putExtra(EXTRA, key)
        val pi = PendingIntent.getBroadcast(ctx, 7300 + code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        return RemoteAction(Icon.createWithResource(ctx, icon), title, title, pi)
    }

    /** The window's settings: its shape, the three buttons for the current mic/camera state, auto-enter (12+). */
    fun params(ctx: Context): PictureInPictureParams? {
        if (Build.VERSION.SDK_INT < 26) return null
        ensureReceiver(ctx)
        val actions = listOf(
            action(ctx, 1, "mute", if (muted) android.R.drawable.ic_lock_silent_mode else android.R.drawable.ic_btn_speak_now, if (muted) "Unmute" else "Mute"),
            action(ctx, 2, "video", if (videoOn) android.R.drawable.ic_menu_camera else android.R.drawable.ic_menu_close_clear_cancel, if (videoOn) "Turn camera off" else "Turn camera on"),
            action(ctx, 3, "end", android.R.drawable.ic_menu_call, "End call")
        )
        val b = PictureInPictureParams.Builder().setAspectRatio(ratio).setActions(actions)
        if (Build.VERSION.SDK_INT >= 31) b.setAutoEnterEnabled(autoEnter)
        return b.build()
    }

    /** Re-applies the settings to the activity (after a state change), so the buttons show the right icons. */
    fun apply(a: Activity?): Boolean {
        if (a == null || Build.VERSION.SDK_INT < 26) return false
        return try { params(a)?.let { a.setPictureInPictureParams(it) }; true } catch (_: Exception) { false }
    }

    fun enter(a: Activity?): Boolean {
        if (a == null || Build.VERSION.SDK_INT < 26) return false
        return try { params(a)?.let { a.enterPictureInPictureMode(it) } ?: false } catch (_: Exception) { false }
    }

    fun take(): String? = queue.poll()
    fun clear() { queue.clear() }
}
