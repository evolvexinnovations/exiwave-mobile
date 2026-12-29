package com.evolvex.exiwave.calls

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.RingtoneManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Handler
import android.os.Looper

/**
 * 29 Dec (tester row 40: "no sound is played when selecting notification tones or ringtones"): the preview played
 * through the MEDIA volume (expo-audio), which many people keep at zero - while the real notifications use the
 * notification / ringtone volume. The preview now plays the app's own bundled tone (res/raw, the same file the
 * notification channel uses) on the notification - or, for a ringtone, the ringtone - stream, so it is heard exactly
 * when, and as loud as, the real one would be. One preview at a time; a ringtone stops by itself after 5 s.
 */
object TonePreview {
    private var player: MediaPlayer? = null
    private val main = Handler(Looper.getMainLooper())
    private val stopper = Runnable { stop() }

    /** name: a res/raw sound without extension ("personal", "group", "community", "ringtone"). False = not bundled / failed. */
    fun play(context: Context, name: String, ring: Boolean): Boolean {
        stop()
        // 29 Dec (tester rows 65–67): "system_ringtone" = the phone's own default ringtone ("Phone's ringtone").
        val uri: Uri = if (name == "system_ringtone") {
            RingtoneManager.getActualDefaultRingtoneUri(context, RingtoneManager.TYPE_RINGTONE)
                ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE) ?: return false
        } else {
            val res = context.resources.getIdentifier(name, "raw", context.packageName)
            if (res == 0) return false
            Uri.parse("android.resource://${context.packageName}/$res")
        }
        // A phone on silent / vibrate (or with that volume at 0) mutes the notification and ring streams, so a preview
        // the person tapped would be silent. Then it plays on the media stream instead - it was asked for.
        val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        val stream = if (ring) AudioManager.STREAM_RING else AudioManager.STREAM_NOTIFICATION
        val quiet = am == null || am.ringerMode != AudioManager.RINGER_MODE_NORMAL || am.getStreamVolume(stream) == 0
        return try {
            val attrs = AudioAttributes.Builder()
                .setUsage(if (quiet) AudioAttributes.USAGE_MEDIA else if (ring) AudioAttributes.USAGE_NOTIFICATION_RINGTONE else AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(if (quiet) AudioAttributes.CONTENT_TYPE_MUSIC else AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            val p = MediaPlayer()
            p.setAudioAttributes(attrs)
            p.setDataSource(context, uri)
            p.setOnCompletionListener { stop() }
            p.setOnErrorListener { _, _, _ -> stop(); true }
            p.prepare()
            p.start()
            player = p
            main.postDelayed(stopper, if (ring) 5000L else 4000L)
            true
        } catch (e: Throwable) {
            android.util.Log.w("ExiCalls", "tone preview failed", e)
            stop()
            false
        }
    }

    fun stop() {
        main.removeCallbacks(stopper)
        val p = player ?: return
        player = null
        try { if (p.isPlaying) p.stop() } catch (_: Throwable) {}
        try { p.release() } catch (_: Throwable) {}
    }
}
