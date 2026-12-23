package com.evolvex.exiwave.media

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.net.Uri
import android.os.Build
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Draws the editor's overlays (drawing strokes, text, emoji/shape stickers, image stickers) onto a canvas
 * of the OUTPUT frame size. Every position/size in the spec is a fraction of that frame (x/y 0..1 from the
 * top-left, sizes relative to the frame WIDTH), exactly as the React Native preview lays them out, so the
 * sent file looks like the preview at any resolution. Used for photos (drawn on the photo) and videos
 * (drawn on a transparent bitmap that Media3 lays over every frame).
 */
object OverlayPainter {

    fun parseColor(s: String?, fallback: Int): Int = try {
        if (s.isNullOrBlank()) fallback else Color.parseColor(s)
    } catch (_: Throwable) { fallback }

    fun draw(context: Context, canvas: Canvas, w: Int, h: Int, overlays: JSONArray?) {
        if (overlays == null) return
        for (i in 0 until overlays.length()) {
            val o = overlays.optJSONObject(i) ?: continue
            try {
                when (o.optString("type")) {
                    "path" -> drawPath(canvas, w, h, o)
                    "text" -> drawText(canvas, w, h, o, true)
                    "emoji" -> drawText(canvas, w, h, o, false)
                    "image" -> drawImage(context, canvas, w, h, o)
                }
            } catch (_: Throwable) { /* one bad overlay never loses the whole edit */ }
        }
    }

    private fun drawPath(canvas: Canvas, w: Int, h: Int, o: JSONObject) {
        val pts = o.optJSONArray("points") ?: return
        val n = pts.length() / 2
        if (n == 0) return
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
            color = parseColor(o.optString("color"), Color.WHITE)
            strokeWidth = max(1f, (o.optDouble("width", 0.01) * w).toFloat())
        }
        val x0 = (pts.optDouble(0) * w).toFloat()
        val y0 = (pts.optDouble(1) * h).toFloat()
        if (n == 1) {
            paint.style = Paint.Style.FILL
            canvas.drawCircle(x0, y0, paint.strokeWidth / 2f, paint)
            return
        }
        val path = Path()
        path.moveTo(x0, y0)
        var px = x0
        var py = y0
        for (k in 1 until n) {
            val x = (pts.optDouble(k * 2) * w).toFloat()
            val y = (pts.optDouble(k * 2 + 1) * h).toFloat()
            // Smooth the finger's polyline: curve through the midpoints (same as the preview).
            path.quadTo(px, py, (px + x) / 2f, (py + y) / 2f)
            px = x
            py = y
        }
        path.lineTo(px, py)
        canvas.drawPath(path, paint)
    }

    private fun drawText(canvas: Canvas, w: Int, h: Int, o: JSONObject, withBackground: Boolean) {
        val text = o.optString("text")
        if (text.isEmpty()) return
        val size = max(4f, (o.optDouble("size", 0.08) * w).toFloat())
        val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = size
            color = parseColor(o.optString("color"), Color.WHITE)
            isFakeBoldText = withBackground && o.optBoolean("bold", true)
        }
        // Wrap like the preview: at most 90 % of the frame width.
        val maxWidth = max(1, (w * 0.9f).roundToInt())
        var longest = 0f
        for (line in text.split('\n')) longest = max(longest, paint.measureText(line))
        val layoutWidth = min(maxWidth, longest.roundToInt() + 2).coerceAtLeast(1)
        val layout = staticLayout(text, paint, layoutWidth)
        val padX = if (withBackground) size * 0.3f else 0f
        val padY = if (withBackground) size * 0.12f else 0f
        val boxW = layout.width + padX * 2
        val boxH = layout.height + padY * 2
        val cx = (o.optDouble("x", 0.5) * w).toFloat()
        val cy = (o.optDouble("y", 0.5) * h).toFloat()
        canvas.save()
        canvas.translate(cx, cy)
        val rot = o.optDouble("rotation", 0.0).toFloat()
        if (rot != 0f) canvas.rotate(rot)
        canvas.translate(-boxW / 2f, -boxH / 2f)
        if (withBackground) {
            val bg = o.optString("bg", "none")
            if (bg == "solid" || bg == "soft") {
                val p = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    style = Paint.Style.FILL
                    color = if (bg == "soft") Color.argb(140, 0, 0, 0) else parseColor(o.optString("bgColor"), Color.BLACK)
                }
                val r = size * 0.28f
                canvas.drawRoundRect(RectF(0f, 0f, boxW, boxH), r, r, p)
            }
        }
        canvas.translate(padX, padY)
        layout.draw(canvas)
        canvas.restore()
    }

    @Suppress("DEPRECATION")
    private fun staticLayout(text: String, paint: TextPaint, width: Int): StaticLayout =
        if (Build.VERSION.SDK_INT >= 23) {
            StaticLayout.Builder.obtain(text, 0, text.length, paint, width)
                .setAlignment(Layout.Alignment.ALIGN_CENTER)
                .setLineSpacing(0f, 1f)
                .setIncludePad(false)
                .build()
        } else {
            StaticLayout(text, paint, width, Layout.Alignment.ALIGN_CENTER, 1f, 0f, false)
        }

    private fun drawImage(context: Context, canvas: Canvas, w: Int, h: Int, o: JSONObject) {
        val uri = o.optString("uri")
        if (uri.isEmpty()) return
        val boxW = (o.optDouble("w", 0.3) * w).toFloat()
        val bmp = decodeSticker(context, uri, max(64, boxW.roundToInt())) ?: return
        val aspect = if (bmp.width > 0) bmp.height.toFloat() / bmp.width else 1f
        val boxH = boxW * aspect
        val cx = (o.optDouble("x", 0.5) * w).toFloat()
        val cy = (o.optDouble("y", 0.5) * h).toFloat()
        canvas.save()
        canvas.translate(cx, cy)
        val rot = o.optDouble("rotation", 0.0).toFloat()
        if (rot != 0f) canvas.rotate(rot)
        canvas.drawBitmap(bmp, null, RectF(-boxW / 2f, -boxH / 2f, boxW / 2f, boxH / 2f), Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG))
        canvas.restore()
        bmp.recycle()
    }

    /** First frame of a GIF / WebP / PNG sticker (a file on the phone), decoded near the size it is drawn at. */
    private fun decodeSticker(context: Context, uri: String, targetW: Int): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        MediaIo.open(context, uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        var sample = 1
        while (bounds.outWidth / (sample * 2) >= targetW) sample *= 2
        val opts = BitmapFactory.Options().apply { inSampleSize = sample }
        return MediaIo.open(context, uri)?.use { BitmapFactory.decodeStream(it, null, opts) }
    }

    /** A transparent frame-sized bitmap with only the overlays (laid over a video's frames). */
    fun overlayBitmap(context: Context, w: Int, h: Int, overlays: JSONArray?): Bitmap {
        val bmp = Bitmap.createBitmap(max(2, w), max(2, h), Bitmap.Config.ARGB_8888)
        draw(context, Canvas(bmp), bmp.width, bmp.height, overlays)
        return bmp
    }
}
