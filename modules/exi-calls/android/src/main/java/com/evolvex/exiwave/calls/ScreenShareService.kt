package com.evolvex.exiwave.calls

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat

/** Android requires a visible foreground service of type mediaProjection while the screen is captured. */
class ScreenShareService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Android 14+ refuses a mediaProjection service before the person has granted screen capture.
        // Never crash for that: just stop, and the share continues (or fails) inside the call.
        try { start(intent) } catch (e: Throwable) {
            android.util.Log.w("ExiCalls", "screen-share service could not start", e)
            stopSelf()
        }
        return START_NOT_STICKY
    }

    private fun start(intent: Intent?) {
        val ch = "screen-share"
        if (Build.VERSION.SDK_INT >= 26) {
            val nm = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
            if (nm.getNotificationChannel(ch) == null) nm.createNotificationChannel(NotificationChannel(ch, "Screen sharing", NotificationManager.IMPORTANCE_LOW))
        }
        val icon = resources.getIdentifier("notification_icon", "drawable", packageName).takeIf { it != 0 } ?: applicationInfo.icon
        val n = NotificationCompat.Builder(this, ch)
            .setSmallIcon(icon)
            .setContentTitle(intent?.getStringExtra("title") ?: "Sharing your screen")
            .setOngoing(true)
            .build()
        if (Build.VERSION.SDK_INT >= 29) startForeground(4711, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION) else startForeground(4711, n)
    }
}
