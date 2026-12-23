package com.evolvex.exiwave.media

import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import android.provider.OpenableColumns
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream

/** Small file helpers shared by the photo and video editors. */
object MediaIo {

    fun toUri(s: String): Uri = when {
        s.startsWith("/") -> Uri.fromFile(File(s))
        else -> Uri.parse(s)
    }

    fun open(context: Context, s: String): InputStream? = try {
        when {
            s.startsWith("/") -> FileInputStream(File(s))
            s.startsWith("file://") -> FileInputStream(File(Uri.parse(s).path ?: s.removePrefix("file://")))
            else -> context.contentResolver.openInputStream(Uri.parse(s))
        }
    } catch (_: Throwable) { null }

    /** Bytes of a file:// or content:// item, or -1 when unknown. */
    fun size(context: Context, s: String): Long {
        try {
            if (s.startsWith("/")) return File(s).length()
            if (s.startsWith("file://")) return File(Uri.parse(s).path ?: return -1).length()
            val uri = Uri.parse(s)
            context.contentResolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst() && !c.isNull(0)) return c.getLong(0)
            }
            context.contentResolver.openAssetFileDescriptor(uri, "r")?.use { return it.length }
        } catch (_: Throwable) { }
        return -1
    }

    /** The editor's own cache folder (cleared by Android when space runs low; never the gallery). */
    fun outDir(context: Context, sub: String = "exi-media"): File {
        val d = File(context.cacheDir, sub)
        if (!d.exists()) d.mkdirs()
        return d
    }

    fun newFile(context: Context, prefix: String, ext: String): File =
        File(outDir(context), "$prefix-${System.currentTimeMillis()}-${(Math.random() * 1e6).toInt()}.$ext")

    fun writeJpeg(bmp: Bitmap, out: File, quality: Int) {
        FileOutputStream(out).use { bmp.compress(Bitmap.CompressFormat.JPEG, quality.coerceIn(40, 100), it) }
    }

    fun fileUri(f: File): String = "file://${f.absolutePath}"
}
