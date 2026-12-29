package com.evolvex.exiwave.media

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.media.ExifInterface
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * The photo editor's renderer: one pass from the original picture to the file that is sent —
 * EXIF orientation → the person's rotation → crop → scale (HD keeps up to [maxSide]) → filter
 * (a 4×5 colour matrix) → drawing / text / stickers → JPEG. Runs off the main thread.
 */
object ImageRenderer {

    private const val MAX_DECODE_PIXELS = 16_000_000L

    data class Out(val uri: String, val width: Int, val height: Int, val size: Long)

    /** EXIF orientation as a matrix (rotation and mirror), applied before the person's own rotation. */
    private fun exifMatrix(orientation: Int): Matrix {
        val m = Matrix()
        when (orientation) {
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> m.setScale(-1f, 1f)
            ExifInterface.ORIENTATION_ROTATE_180 -> m.setRotate(180f)
            ExifInterface.ORIENTATION_FLIP_VERTICAL -> m.setScale(1f, -1f)
            ExifInterface.ORIENTATION_TRANSPOSE -> { m.setRotate(90f); m.postScale(-1f, 1f) }
            ExifInterface.ORIENTATION_ROTATE_90 -> m.setRotate(90f)
            ExifInterface.ORIENTATION_TRANSVERSE -> { m.setRotate(-90f); m.postScale(-1f, 1f) }
            ExifInterface.ORIENTATION_ROTATE_270 -> m.setRotate(270f)
        }
        return m
    }

    private fun exifOrientation(context: Context, uri: String): Int = try {
        MediaIo.open(context, uri)?.use { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL) }
            ?: ExifInterface.ORIENTATION_NORMAL
    } catch (_: Throwable) { ExifInterface.ORIENTATION_NORMAL }

    private fun swaps(orientation: Int) = orientation == ExifInterface.ORIENTATION_ROTATE_90 || orientation == ExifInterface.ORIENTATION_ROTATE_270 ||
        orientation == ExifInterface.ORIENTATION_TRANSPOSE || orientation == ExifInterface.ORIENTATION_TRANSVERSE

    /** The picture's size as people see it (EXIF orientation applied). */
    fun probe(context: Context, uri: String): Map<String, Any?> {
        val b = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        MediaIo.open(context, uri)?.use { BitmapFactory.decodeStream(it, null, b) }
        val o = exifOrientation(context, uri)
        val w = if (swaps(o)) b.outHeight else b.outWidth
        val h = if (swaps(o)) b.outWidth else b.outHeight
        return mapOf("width" to w.toDouble(), "height" to h.toDouble(), "size" to MediaIo.size(context, uri).toDouble(), "mime" to (b.outMimeType ?: ""))
    }

    /** Decodes [uri] with EXIF orientation applied, at roughly [needLong] px on the long side of [regionFrac] of it. */
    private fun decodeOriented(context: Context, uri: String, needLongPx: Int, regionFrac: Double): Bitmap {
        val b = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        MediaIo.open(context, uri)?.use { BitmapFactory.decodeStream(it, null, b) } ?: throw IllegalArgumentException("Cannot open $uri")
        if (b.outWidth <= 0 || b.outHeight <= 0) throw IllegalArgumentException("Not an image")
        val regionLong = max(b.outWidth, b.outHeight) * regionFrac.coerceIn(0.01, 1.0)
        var sample = 1
        while (regionLong / (sample * 2) >= needLongPx) sample *= 2
        while (b.outWidth.toLong() / sample * (b.outHeight.toLong() / sample) > MAX_DECODE_PIXELS) sample *= 2
        val opts = BitmapFactory.Options().apply { inSampleSize = sample; inPreferredConfig = Bitmap.Config.ARGB_8888 }
        val raw = MediaIo.open(context, uri)?.use { BitmapFactory.decodeStream(it, null, opts) } ?: throw IllegalArgumentException("Cannot decode")
        val o = exifOrientation(context, uri)
        if (o == ExifInterface.ORIENTATION_NORMAL || o == ExifInterface.ORIENTATION_UNDEFINED) return raw
        val rotated = Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, exifMatrix(o), true)
        if (rotated != raw) raw.recycle()
        return rotated
    }

    fun colorFilter(matrix: JSONArray?): ColorMatrixColorFilter? {
        if (matrix == null || matrix.length() != 20) return null
        val a = FloatArray(20) { matrix.optDouble(it, 0.0).toFloat() }
        // The app's matrices use 0..1 units for the offsets (like SVG feColorMatrix); Android wants 0..255.
        for (i in intArrayOf(4, 9, 14, 19)) a[i] *= 255f
        return ColorMatrixColorFilter(ColorMatrix(a))
    }

    /**
     * 17 Dec (tester TC40): an HD photo (up to 4096 px) needs the picture, its turned copy and the output in memory
     * at once; on phones with a small app heap that ran out of memory and the edit failed. Out of memory → free
     * what we can and try again smaller (never below 1080 px on the long side), instead of failing.
     */
    fun render(context: Context, spec: JSONObject): Out {
        var maxSide = spec.optInt("maxSide", 1600).coerceIn(320, 8192)
        var lastError: Throwable? = null
        repeat(3) {
            try {
                return renderOnce(context, spec, maxSide)
            } catch (e: OutOfMemoryError) {
                lastError = e
                System.gc()
                if (maxSide <= 1080) throw e
                maxSide = max(1080, maxSide / 2)
            }
        }
        throw lastError ?: IllegalStateException("render failed")
    }

    private fun renderOnce(context: Context, spec: JSONObject, maxSide: Int): Out {
        val uri = spec.getString("uri")
        val rotation = ((spec.optInt("rotation", 0) % 360) + 360) % 360
        val crop = spec.optJSONObject("crop")
        val cx = crop?.optDouble("x", 0.0) ?: 0.0
        val cy = crop?.optDouble("y", 0.0) ?: 0.0
        val cw = crop?.optDouble("w", 1.0) ?: 1.0
        val ch = crop?.optDouble("h", 1.0) ?: 1.0
        val quality = spec.optInt("quality", 85)

        val oriented = decodeOriented(context, uri, maxSide, max(cw, ch))
        // The person's rotation (clockwise), on top of EXIF.
        // 28 Dec (tester row 14): Flip = mirror left↔right after the rotation (the crop is in that mirrored picture).
        val flipH = spec.optBoolean("flipH", false)
        val turned = if (rotation == 0 && !flipH) oriented else {
            val m = Matrix().apply { setRotate(rotation.toFloat()); if (flipH) postScale(-1f, 1f) }
            try {
                Bitmap.createBitmap(oriented, 0, 0, oriented.width, oriented.height, m, true).also { if (it != oriented) oriented.recycle() }
            } catch (e: OutOfMemoryError) { oriented.recycle(); throw e }
        }
        val left = (cx * turned.width).roundToInt().coerceIn(0, turned.width - 1)
        val top = (cy * turned.height).roundToInt().coerceIn(0, turned.height - 1)
        val right = ((cx + cw) * turned.width).roundToInt().coerceIn(left + 1, turned.width)
        val bottom = ((cy + ch) * turned.height).roundToInt().coerceIn(top + 1, turned.height)
        val srcRect = Rect(left, top, right, bottom)
        val scale = min(1.0, maxSide.toDouble() / max(srcRect.width(), srcRect.height()))
        val outW = max(1, (srcRect.width() * scale).roundToInt())
        val outH = max(1, (srcRect.height() * scale).roundToInt())

        val out = Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        canvas.drawColor(Color.BLACK)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply { colorFilter = colorFilter(spec.optJSONArray("matrix")) }
        canvas.drawBitmap(turned, srcRect, RectF(0f, 0f, outW.toFloat(), outH.toFloat()), paint)
        turned.recycle()
        OverlayPainter.draw(context, canvas, outW, outH, spec.optJSONArray("overlays"))

        val file = MediaIo.newFile(context, "photo", "jpg")
        MediaIo.writeJpeg(out, file, quality)
        out.recycle()
        return Out(MediaIo.fileUri(file), outW, outH, file.length())
    }

    /** Status "Layout": several photos in one picture, each centre-cropped into its cell (cells are fractions of the canvas). */
    fun collage(context: Context, spec: JSONObject): Out {
        val w = spec.optInt("width", 1080).coerceIn(64, 4096)
        val h = spec.optInt("height", 1920).coerceIn(64, 4096)
        val out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        canvas.drawColor(OverlayPainter.parseColor(spec.optString("bg"), Color.BLACK))
        val cells = spec.optJSONArray("cells") ?: JSONArray()
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        var drawn = 0
        for (i in 0 until cells.length()) {
            val c = cells.optJSONObject(i) ?: continue
            val dst = RectF((c.optDouble("x") * w).toFloat(), (c.optDouble("y") * h).toFloat(),
                ((c.optDouble("x") + c.optDouble("w")) * w).toFloat(), ((c.optDouble("y") + c.optDouble("h")) * h).toFloat())
            if (dst.width() < 2 || dst.height() < 2) continue
            val bmp = try { decodeOriented(context, c.getString("uri"), max(dst.width(), dst.height()).roundToInt(), 1.0) } catch (_: Throwable) { null } ?: continue
            // Centre crop: the largest part of the photo with the cell's shape.
            val cellAspect = dst.width() / dst.height()
            val bmpAspect = bmp.width.toFloat() / bmp.height
            val src = if (bmpAspect > cellAspect) {
                val sw = (bmp.height * cellAspect).roundToInt()
                Rect((bmp.width - sw) / 2, 0, (bmp.width + sw) / 2, bmp.height)
            } else {
                val sh = (bmp.width / cellAspect).roundToInt()
                Rect(0, (bmp.height - sh) / 2, bmp.width, (bmp.height + sh) / 2)
            }
            canvas.drawBitmap(bmp, src, dst, paint)
            bmp.recycle()
            drawn++
        }
        // 28 Dec (tester row 17): no photo could be read → say so, instead of returning an all-black picture.
        if (cells.length() > 0 && drawn == 0) { out.recycle(); throw IllegalStateException("No photo could be read") }
        val file = MediaIo.newFile(context, "layout", "jpg")
        MediaIo.writeJpeg(out, file, spec.optInt("quality", 88))
        out.recycle()
        return Out(MediaIo.fileUri(file), w, h, file.length())
    }
}
