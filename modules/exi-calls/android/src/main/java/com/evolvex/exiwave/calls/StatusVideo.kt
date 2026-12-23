package com.evolvex.exiwave.calls

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import java.io.File

/**
 * Makes any video fit a status: keeps the first [maxMs] (30 s), scales it down to 720p and re-encodes
 * it as H.264/AAC at a modest bitrate, so even a long or very large video becomes a ~10 MB clip.
 * Uses Android's own Media3 Transformer (hardware encoders). Result or error via the callbacks
 * (always on the main thread).
 */
object StatusVideo {
    private const val TAG = "ExiStatusVideo"
    private val main = Handler(Looper.getMainLooper())

    @OptIn(UnstableApi::class)
    fun prepare(
        context: Context, uri: String, maxMs: Long, srcWidth: Int, srcHeight: Int, shortSide: Int, bitrate: Int,
        onDone: (path: String, bytes: Long, durationMs: Long) -> Unit, onError: (String) -> Unit
    ) {
        val ctx = context.applicationContext
        main.post {
            try {
                val out = File(ctx.cacheDir, "status-video-${System.currentTimeMillis()}.mp4")
                val item = MediaItem.Builder()
                    .setUri(Uri.parse(uri))
                    .setClippingConfiguration(MediaItem.ClippingConfiguration.Builder().setEndPositionMs(maxMs).build())
                    .build()
                val effects = mutableListOf<androidx.media3.common.Effect>()
                val shortest = minOf(srcWidth, srcHeight)
                if (shortest > shortSide && srcWidth > 0 && srcHeight > 0) {
                    // Keep the shape: scale so the short side becomes [shortSide] (heights must be even).
                    val h = if (srcWidth >= srcHeight) shortSide else (srcHeight.toLong() * shortSide / srcWidth).toInt()
                    effects.add(Presentation.createForHeight(h - h % 2))
                }
                val edited = EditedMediaItem.Builder(item).setEffects(Effects(emptyList(), effects)).build()
                val transformer = Transformer.Builder(ctx)
                    .setVideoMimeType(MimeTypes.VIDEO_H264)
                    .setAudioMimeType(MimeTypes.AUDIO_AAC)
                    .setEncoderFactory(
                        DefaultEncoderFactory.Builder(ctx)
                            .setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(bitrate).build())
                            .build()
                    )
                    .addListener(object : Transformer.Listener {
                        override fun onCompleted(composition: Composition, exportResult: ExportResult) {
                            onDone(out.absolutePath, out.length(), if (exportResult.durationMs > 0) exportResult.durationMs else maxMs)
                        }
                        override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
                            Log.w(TAG, "video export failed: ${exportException.errorCodeName}")
                            try { out.delete() } catch (_: Throwable) {}
                            onError(exportException.errorCodeName)
                        }
                    })
                    .build()
                transformer.start(edited, out.absolutePath)
            } catch (t: Throwable) {
                Log.w(TAG, "video export could not start: ${t.message}")
                onError(t.javaClass.simpleName)
            }
        }
    }
}
