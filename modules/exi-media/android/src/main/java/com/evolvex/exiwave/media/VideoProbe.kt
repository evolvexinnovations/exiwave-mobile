package com.evolvex.exiwave.media

import android.content.Context
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.os.Build
import java.io.File
import kotlin.math.max
import kotlin.math.roundToInt

/** Video facts and timeline thumbnails for the video editor (MediaMetadataRetriever; off the main thread). */
object VideoProbe {

    data class Info(val durationMs: Long, val width: Int, val height: Int, val rotation: Int, val size: Long, val hasAudio: Boolean) {
        /** Size as shown on screen (rotation metadata applied). */
        val displayWidth get() = if (rotation % 180 != 0) height else width
        val displayHeight get() = if (rotation % 180 != 0) width else height
    }

    private fun retriever(context: Context, uri: String): MediaMetadataRetriever {
        val r = MediaMetadataRetriever()
        when {
            uri.startsWith("/") -> r.setDataSource(uri)
            uri.startsWith("file://") -> r.setDataSource(File(android.net.Uri.parse(uri).path ?: uri.removePrefix("file://")).absolutePath)
            else -> r.setDataSource(context, android.net.Uri.parse(uri))
        }
        return r
    }

    private fun MediaMetadataRetriever.int(key: Int): Int = try { extractMetadata(key)?.toIntOrNull() ?: 0 } catch (_: Throwable) { 0 }
    private fun MediaMetadataRetriever.long(key: Int): Long = try { extractMetadata(key)?.toLongOrNull() ?: 0L } catch (_: Throwable) { 0L }

    fun info(context: Context, uri: String): Info {
        val r = retriever(context, uri)
        try {
            return Info(
                durationMs = r.long(MediaMetadataRetriever.METADATA_KEY_DURATION),
                width = r.int(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH),
                height = r.int(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT),
                rotation = ((r.int(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION) % 360) + 360) % 360,
                size = MediaIo.size(context, uri),
                hasAudio = (try { r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO) } catch (_: Throwable) { null }) == "yes"
            )
        } finally { try { r.release() } catch (_: Throwable) {} }
    }

    fun infoMap(i: Info): Map<String, Any?> = mapOf(
        "durationMs" to i.durationMs.toDouble(), "width" to i.displayWidth.toDouble(), "height" to i.displayHeight.toDouble(),
        "rotation" to i.rotation.toDouble(), "size" to i.size.toDouble(), "hasAudio" to i.hasAudio
    )

    /** [count] frames spread over the video (or over [fromMs]..[toMs]), saved as small JPEGs; file:// uris in order. */
    fun thumbnails(context: Context, uri: String, count: Int, height: Int, fromMs: Long, toMs: Long): List<String> {
        val r = retriever(context, uri)
        val out = ArrayList<String>()
        try {
            val dur = r.long(MediaMetadataRetriever.METADATA_KEY_DURATION)
            val start = fromMs.coerceIn(0, max(0, dur))
            val end = if (toMs > start) toMs.coerceAtMost(dur) else dur
            val n = count.coerceIn(1, 30)
            val dir = MediaIo.outDir(context, "exi-media-thumbs")
            val stamp = System.currentTimeMillis()
            for (i in 0 until n) {
                val tMs = start + ((end - start) * (i + 0.5) / n).toLong()
                val frame: Bitmap? = try {
                    if (Build.VERSION.SDK_INT >= 27) {
                        val w0 = r.int(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH).coerceAtLeast(1)
                        val h0 = r.int(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT).coerceAtLeast(1)
                        val rot = r.int(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)
                        val dispW = if (rot % 180 != 0) h0 else w0
                        val dispH = if (rot % 180 != 0) w0 else h0
                        val th = height.coerceIn(32, 480)
                        val tw = max(1, (th.toDouble() * dispW / dispH).roundToInt())
                        // getScaledFrameAtTime takes the bounds of the DISPLAYED frame.
                        r.getScaledFrameAtTime(tMs * 1000, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, tw, th)
                    } else {
                        r.getFrameAtTime(tMs * 1000, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)?.let { full ->
                            val th = height.coerceIn(32, 480)
                            val tw = max(1, (th.toDouble() * full.width / full.height).roundToInt())
                            Bitmap.createScaledBitmap(full, tw, th, true).also { if (it != full) full.recycle() }
                        }
                    }
                } catch (_: Throwable) { null }
                if (frame == null) continue
                val f = File(dir, "t$stamp-$i.jpg")
                MediaIo.writeJpeg(frame, f, 70)
                frame.recycle()
                out.add(MediaIo.fileUri(f))
            }
        } finally { try { r.release() } catch (_: Throwable) {} }
        return out
    }
}
