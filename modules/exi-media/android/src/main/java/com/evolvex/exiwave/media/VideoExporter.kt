package com.evolvex.exiwave.media

import android.content.Context
import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.Effect
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.BitmapOverlay
import androidx.media3.effect.Brightness
import androidx.media3.effect.Contrast
import androidx.media3.effect.Crop
import androidx.media3.effect.OverlayEffect
import androidx.media3.effect.Presentation
import androidx.media3.effect.RgbMatrix
import androidx.media3.effect.ScaleAndRotateTransformation
import androidx.media3.effect.TextureOverlay
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import com.google.common.collect.ImmutableList
import org.json.JSONObject
import java.io.File
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * The video editor's export (Media3 Transformer, hardware encoders): trim → rotate → crop → scale
 * (HD keeps up to 1080p, otherwise 720p) → filter → drawing/text/stickers laid over every frame →
 * optional background music → H.264/AAC MP4 in the app's cache. Result or error via the callbacks,
 * always on the main thread. One export at a time; [progress] is 0..100 while it runs.
 */
@OptIn(UnstableApi::class)
object VideoExporter {
    private const val TAG = "ExiMediaVideo"
    private val main = Handler(Looper.getMainLooper())

    @Volatile var progress: Int = -1
        private set
    private var current: Transformer? = null
    private var poll: Runnable? = null
    /** The running export's error callback: a cancelled export still answers its caller. */
    private var currentFail: ((String) -> Unit)? = null

    data class Result(val uri: String, val size: Long, val durationMs: Long, val width: Int, val height: Int, val musicDropped: Boolean)

    /** Output frame for a crop of the rotated video, fitted to the quality limits; even numbers (encoders need them). */
    fun outputSize(cropW: Double, cropH: Double, maxLong: Int, maxShort: Int): Pair<Int, Int> {
        val cw = max(2.0, cropW)
        val ch = max(2.0, cropH)
        val s = min(1.0, min(maxLong / max(cw, ch), maxShort / min(cw, ch)))
        fun even(v: Double) = max(2, (v.roundToInt() / 2) * 2)
        return Pair(even(cw * s), even(ch * s))
    }

    /** 3×3 row-major colour matrix → the 4×4 column-major matrix Media3's RgbMatrix wants. */
    fun rgbMatrix4(m3: DoubleArray): FloatArray {
        val a = FloatArray(16)
        for (i in 0 until 3) for (j in 0 until 3) a[j * 4 + i] = m3[i * 3 + j].toFloat()
        a[15] = 1f
        return a
    }

    private fun sequence(items: List<EditedMediaItem>, looping: Boolean): EditedMediaItemSequence? {
        // Built by reflection so this file compiles against every Media3 1.x (the constructor / builder changed over releases).
        try {
            val c = EditedMediaItemSequence::class.java.getConstructor(java.util.List::class.java, java.lang.Boolean.TYPE)
            return c.newInstance(items, looping) as EditedMediaItemSequence
        } catch (_: Throwable) { }
        try {
            val bc = Class.forName("androidx.media3.transformer.EditedMediaItemSequence\$Builder")
            val b = bc.getConstructor(java.util.List::class.java).newInstance(items)
            if (looping) bc.getMethod("setIsLooping", java.lang.Boolean.TYPE).invoke(b, true)
            return bc.getMethod("build").invoke(b) as EditedMediaItemSequence
        } catch (_: Throwable) { }
        return null
    }

    private fun composition(sequences: List<EditedMediaItemSequence>): Composition? = try {
        val b = Composition.Builder::class.java.getConstructor(java.util.List::class.java).newInstance(sequences) as Composition.Builder
        // Phones record HDR now: tone-map to SDR so every receiving phone shows normal colours (2 = OpenGL tone mapping).
        try { b.javaClass.getMethod("setHdrMode", Integer.TYPE).invoke(b, 2) } catch (_: Throwable) { }
        b.build()
    } catch (_: Throwable) { null }

    fun export(context: Context, spec: JSONObject, onDone: (Result) -> Unit, onError: (String) -> Unit) {
        val ctx = context.applicationContext
        // Probing and drawing the overlay happen here (caller's background thread); Transformer runs on the main looper.
        val src = spec.getString("uri")
        val info = try { VideoProbe.info(ctx, src) } catch (t: Throwable) { onError("probe: ${t.javaClass.simpleName}"); return }
        val rotation = ((spec.optInt("rotation", 0) % 360) + 360) % 360
        val dispW = info.displayWidth.toDouble().coerceAtLeast(2.0)
        val dispH = info.displayHeight.toDouble().coerceAtLeast(2.0)
        val rw = if (rotation % 180 != 0) dispH else dispW
        val rh = if (rotation % 180 != 0) dispW else dispH
        val crop = spec.optJSONObject("crop")
        val cx = (crop?.optDouble("x", 0.0) ?: 0.0).coerceIn(0.0, 1.0)
        val cy = (crop?.optDouble("y", 0.0) ?: 0.0).coerceIn(0.0, 1.0)
        val cw = (crop?.optDouble("w", 1.0) ?: 1.0).coerceIn(0.01, 1.0 - cx)
        val ch = (crop?.optDouble("h", 1.0) ?: 1.0).coerceIn(0.01, 1.0 - cy)
        val hd = spec.optBoolean("hd", false)
        val (outW, outH) = outputSize(cw * rw, ch * rh, spec.optInt("maxLongSide", if (hd) 1920 else 1280), spec.optInt("maxShortSide", if (hd) 1080 else 720))
        val overlays = spec.optJSONArray("overlays")
        val overlayBmp: Bitmap? = if (overlays != null && overlays.length() > 0) {
            try { OverlayPainter.overlayBitmap(ctx, outW, outH, overlays) } catch (_: Throwable) { null }
        } else null
        val startMs = spec.optLong("startMs", 0L).coerceAtLeast(0L)
        val endMs = spec.optLong("endMs", 0L)
        val bitrate = spec.optInt("videoBitrate", if (hd) 6_000_000 else 2_000_000)
        val removeAudio = spec.optBoolean("removeAudio", false)
        val music = spec.optJSONObject("music")
        val filter = spec.optJSONObject("filter")

        main.post {
            try {
                cancelInternal()
                val out = MediaIo.newFile(ctx, "video", "mp4")
                val clip = MediaItem.ClippingConfiguration.Builder().setStartPositionMs(startMs)
                if (endMs > startMs) clip.setEndPositionMs(endMs)
                val item = MediaItem.Builder().setUri(MediaIo.toUri(src)).setClippingConfiguration(clip.build()).build()

                val effects = ArrayList<Effect>()
                // Media3 rotates counter-clockwise; the editor's rotation is clockwise.
                if (rotation != 0) effects.add(ScaleAndRotateTransformation.Builder().setRotationDegrees(((360 - rotation) % 360).toFloat()).build())
                if (cx > 0.001 || cy > 0.001 || cw < 0.999 || ch < 0.999) {
                    // Normalised device coordinates: x -1..1 left→right, y -1..1 bottom→top.
                    effects.add(Crop((cx * 2 - 1).toFloat(), ((cx + cw) * 2 - 1).toFloat(), (1 - (cy + ch) * 2).toFloat(), (1 - cy * 2).toFloat()))
                }
                effects.add(Presentation.createForWidthAndHeight(outW, outH, Presentation.LAYOUT_SCALE_TO_FIT))
                if (filter != null) {
                    val m = filter.optJSONArray("m3")
                    if (m != null && m.length() == 9) {
                        val m4 = rgbMatrix4(DoubleArray(9) { m.optDouble(it, 0.0) })
                        effects.add(object : RgbMatrix { override fun getMatrix(presentationTimeUs: Long, useHdr: Boolean): FloatArray = m4 })
                    }
                    val c = filter.optDouble("contrast", 0.0)
                    if (c != 0.0) effects.add(Contrast(c.toFloat().coerceIn(-1f, 1f)))
                    val b = filter.optDouble("brightness", 0.0)
                    if (b != 0.0) effects.add(Brightness(b.toFloat().coerceIn(-1f, 1f)))
                }
                if (overlayBmp != null) {
                    effects.add(OverlayEffect(ImmutableList.of<TextureOverlay>(BitmapOverlay.createStaticBitmapOverlay(overlayBmp))))
                }
                val edited = EditedMediaItem.Builder(item)
                    .setRemoveAudio(removeAudio)
                    .setEffects(Effects(emptyList(), effects))
                    .build()

                var musicDropped = false
                var comp: Composition? = null
                val videoSeq = sequence(listOf(edited), false)
                if (music != null && music.optString("uri").isNotEmpty()) {
                    val mStart = music.optLong("startMs", 0L).coerceAtLeast(0L)
                    val clipLen = if (endMs > startMs) endMs - startMs else max(1000L, info.durationMs - startMs)
                    val mItem = MediaItem.Builder().setUri(MediaIo.toUri(music.getString("uri")))
                        .setClippingConfiguration(MediaItem.ClippingConfiguration.Builder().setStartPositionMs(mStart).setEndPositionMs(mStart + clipLen).build())
                        .build()
                    val mEdited = EditedMediaItem.Builder(mItem).setRemoveVideo(true).build()
                    val audioSeq = sequence(listOf(mEdited), true)
                    comp = if (videoSeq != null && audioSeq != null) composition(listOf(videoSeq, audioSeq)) else null
                    if (comp == null) musicDropped = true
                }
                if (comp == null && videoSeq != null) comp = composition(listOf(videoSeq))

                val clipMs = if (endMs > startMs) endMs - startMs else max(0L, info.durationMs - startMs)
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
                            finish()
                            overlayBmp?.recycle()
                            onDone(Result(MediaIo.fileUri(out), out.length(), if (exportResult.durationMs > 0) exportResult.durationMs else clipMs, outW, outH, musicDropped))
                        }
                        override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
                            finish()
                            overlayBmp?.recycle()
                            Log.w(TAG, "export failed: ${exportException.errorCodeName}", exportException)
                            try { out.delete() } catch (_: Throwable) {}
                            onError(exportException.errorCodeName)
                        }
                    })
                    .build()
                current = transformer
                currentFail = onError
                progress = 0
                if (comp != null) transformer.start(comp, out.absolutePath) else transformer.start(edited, out.absolutePath)
                startPolling(transformer)
            } catch (t: Throwable) {
                finish()
                Log.w(TAG, "export could not start", t)
                onError(t.javaClass.simpleName)
            }
        }
    }

    /** Music status: [startMs]..[endMs] of a song as an AAC (.m4a) clip. */
    fun exportAudio(context: Context, spec: JSONObject, onDone: (Result) -> Unit, onError: (String) -> Unit) {
        val ctx = context.applicationContext
        val src = spec.getString("uri")
        val startMs = spec.optLong("startMs", 0L).coerceAtLeast(0L)
        val endMs = spec.optLong("endMs", 0L)
        main.post {
            try {
                cancelInternal()
                val out = MediaIo.newFile(ctx, "music", "m4a")
                val clip = MediaItem.ClippingConfiguration.Builder().setStartPositionMs(startMs)
                if (endMs > startMs) clip.setEndPositionMs(endMs)
                val item = MediaItem.Builder().setUri(MediaIo.toUri(src)).setClippingConfiguration(clip.build()).build()
                val edited = EditedMediaItem.Builder(item).setRemoveVideo(true).build()
                val transformer = Transformer.Builder(ctx)
                    .setAudioMimeType(MimeTypes.AUDIO_AAC)
                    .addListener(object : Transformer.Listener {
                        override fun onCompleted(composition: Composition, exportResult: ExportResult) {
                            finish()
                            onDone(Result(MediaIo.fileUri(out), out.length(), if (exportResult.durationMs > 0) exportResult.durationMs else endMs - startMs, 0, 0, false))
                        }
                        override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
                            finish()
                            try { out.delete() } catch (_: Throwable) {}
                            onError(exportException.errorCodeName)
                        }
                    })
                    .build()
                current = transformer
                currentFail = onError
                progress = 0
                transformer.start(edited, out.absolutePath)
                startPolling(transformer)
            } catch (t: Throwable) {
                finish()
                onError(t.javaClass.simpleName)
            }
        }
    }

    /**
     * Photo status with a song (3 Dec): the finished photo (edits already drawn in) shown for [durationMs] with
     * [music] from its startMs → H.264/AAC MP4. Posted as a video status, so everyone can play it.
     */
    fun exportStill(context: Context, spec: JSONObject, onDone: (Result) -> Unit, onError: (String) -> Unit) {
        val ctx = context.applicationContext
        val src = spec.getString("uri")
        val music = spec.optJSONObject("music")
        if (music == null || music.optString("uri").isEmpty()) { onError("no music"); return }
        val durationMs = spec.optLong("durationMs", 15_000L).coerceIn(1_000L, 60_000L)
        // Picture size: the caller's, else read from the file header.
        var w = spec.optInt("width", 0)
        var h = spec.optInt("height", 0)
        if (w <= 0 || h <= 0) {
            try {
                val o = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
                ctx.contentResolver.openInputStream(MediaIo.toUri(src))?.use { android.graphics.BitmapFactory.decodeStream(it, null, o) }
                w = o.outWidth; h = o.outHeight
            } catch (_: Throwable) { }
        }
        if (w <= 0 || h <= 0) { w = 720; h = 1280 }
        val (outW, outH) = outputSize(w.toDouble(), h.toDouble(), 1280, 720)
        val mStart = music.optLong("startMs", 0L).coerceAtLeast(0L)
        val mime = spec.optString("mimeType", MimeTypes.IMAGE_JPEG).ifEmpty { MimeTypes.IMAGE_JPEG }

        main.post {
            try {
                cancelInternal()
                val out = MediaIo.newFile(ctx, "video", "mp4")
                val image = MediaItem.Builder().setUri(MediaIo.toUri(src)).setMimeType(mime).setImageDurationMs(durationMs).build()
                val still = EditedMediaItem.Builder(image)
                    .setFrameRate(30)
                    .setEffects(Effects(emptyList(), listOf<Effect>(Presentation.createForWidthAndHeight(outW, outH, Presentation.LAYOUT_SCALE_TO_FIT))))
                    .build()
                val song = MediaItem.Builder().setUri(MediaIo.toUri(music.getString("uri")))
                    .setClippingConfiguration(MediaItem.ClippingConfiguration.Builder().setStartPositionMs(mStart).setEndPositionMs(mStart + durationMs).build())
                    .build()
                val songEdited = EditedMediaItem.Builder(song).setRemoveVideo(true).build()
                val pictureSeq = sequence(listOf(still), false)
                val songSeq = sequence(listOf(songEdited), true)
                val comp = if (pictureSeq != null && songSeq != null) composition(listOf(pictureSeq, songSeq)) else null
                if (comp == null) { finish(); onError("composition"); return@post }
                val transformer = Transformer.Builder(ctx)
                    .setVideoMimeType(MimeTypes.VIDEO_H264)
                    .setAudioMimeType(MimeTypes.AUDIO_AAC)
                    .setEncoderFactory(
                        DefaultEncoderFactory.Builder(ctx)
                            // A still picture needs little bitrate: ~1 Mbit/s keeps 30 s near 4 MB.
                            .setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(spec.optInt("videoBitrate", 1_000_000)).build())
                            .build()
                    )
                    .addListener(object : Transformer.Listener {
                        override fun onCompleted(composition: Composition, exportResult: ExportResult) {
                            finish()
                            onDone(Result(MediaIo.fileUri(out), out.length(), if (exportResult.durationMs > 0) exportResult.durationMs else durationMs, outW, outH, false))
                        }
                        override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
                            finish()
                            Log.w(TAG, "still export failed: ${exportException.errorCodeName}", exportException)
                            try { out.delete() } catch (_: Throwable) {}
                            onError(exportException.errorCodeName)
                        }
                    })
                    .build()
                current = transformer
                currentFail = onError
                progress = 0
                transformer.start(comp, out.absolutePath)
                startPolling(transformer)
            } catch (t: Throwable) {
                finish()
                Log.w(TAG, "still export could not start", t)
                onError(t.javaClass.simpleName)
            }
        }
    }

    private fun startPolling(t: Transformer) {
        val holder = ProgressHolder()
        val r = object : Runnable {
            override fun run() {
                if (current !== t) return
                try { if (t.getProgress(holder) == Transformer.PROGRESS_STATE_AVAILABLE) progress = holder.progress } catch (_: Throwable) { }
                main.postDelayed(this, 300)
            }
        }
        poll = r
        main.postDelayed(r, 300)
    }

    private fun finish() {
        poll?.let { main.removeCallbacks(it) }
        poll = null
        current = null
        currentFail = null
        progress = -1
    }

    private fun cancelInternal() {
        val t = current ?: return
        val fail = currentFail
        finish()
        try { t.cancel() } catch (_: Throwable) { }
        fail?.invoke("cancelled")
    }

    fun cancel() { main.post { cancelInternal() } }
}
