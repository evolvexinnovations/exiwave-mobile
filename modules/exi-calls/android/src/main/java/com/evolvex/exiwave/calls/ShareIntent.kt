package com.evolvex.exiwave.calls

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.util.Log
import java.io.File
import java.lang.ref.WeakReference

/**
 * "Share to ExiWave" from another app's share sheet (ACTION_SEND / ACTION_SEND_MULTIPLE, intent filters added by
 * plugins/withShareTarget.js). JS calls takeSharedItems() at start and on every resume; the shared files are copied
 * into the cache (the read grant on content:// URIs doesn't last) and handed over ONCE:
 *   { text, subject, files: [{ uri: "file://…", name, mime, size }], skipped }
 * A share that arrives while the app is running comes through onNewIntent (offer), which Android calls before
 * onResume, so the resume check picks it up.
 */
object ShareIntent {
    private const val TAG = "ExiShare"
    /** Same cap as Wave; anything bigger is skipped (counted in `skipped`). */
    private const val MAX_BYTES = 200L * 1024 * 1024
    private const val MAX_FILES = 10

    @Volatile private var pending: Intent? = null
    private var handled: WeakReference<Intent>? = null

    fun isShare(i: Intent?): Boolean = i != null && (i.action == Intent.ACTION_SEND || i.action == Intent.ACTION_SEND_MULTIPLE)

    fun offer(intent: Intent?) { if (isShare(intent)) pending = intent }

    fun take(context: Context?, activity: Activity?): Map<String, Any?> {
        val empty = mapOf<String, Any?>("text" to null, "subject" to null, "files" to emptyList<Map<String, Any?>>(), "skipped" to 0, "target" to "chat")
        val ctx = activity ?: context ?: return empty
        val intent = synchronized(this) {
            val p = pending
            pending = null
            val cur = activity?.intent
            val i = p ?: (if (isShare(cur)) cur else null)
            if (i == null || handled?.get() === i) null else { handled = WeakReference(i); i }
        } ?: return empty
        // The launch intent stays on the activity: swap it out so a later resume can't deliver it again.
        try { if (activity?.intent === intent) activity.intent = Intent(Intent.ACTION_MAIN) } catch (_: Exception) {}
        return try { read(ctx, intent) } catch (e: Throwable) { Log.w(TAG, "share read failed", e); empty }
    }

    /** "connect" when the user picked the ExiConnect entry (activity-alias .ShareConnect), else "chat". */
    fun targetOf(intent: Intent): String =
        if (intent.component?.className?.endsWith(".ShareConnect") == true) "connect" else "chat"

    @Suppress("DEPRECATION")
    private fun streams(intent: Intent): List<Uri> {
        val out = LinkedHashSet<Uri>()
        if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
            val list: ArrayList<Uri>? = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java) else intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)
            list?.let { out.addAll(it) }
        } else {
            val one: Uri? = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else intent.getParcelableExtra(Intent.EXTRA_STREAM)
            one?.let { out.add(it) }
        }
        intent.clipData?.let { cd -> for (k in 0 until cd.itemCount) cd.getItemAt(k)?.uri?.let { out.add(it) } }
        return out.toList()
    }

    private fun read(ctx: Context, intent: Intent): Map<String, Any?> {
        val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
        val subject = intent.getStringExtra(Intent.EXTRA_SUBJECT)
        val dir = File(ctx.cacheDir, "shared-in").apply { mkdirs() }
        // Copies from earlier shares are only needed until they're sent: drop anything older than a day.
        val now = System.currentTimeMillis()
        try { dir.listFiles()?.forEach { if (now - it.lastModified() > 24 * 3600_000L) it.delete() } } catch (_: Exception) {}
        val files = ArrayList<Map<String, Any?>>()
        var skipped = 0
        for (uri in streams(intent)) {
            if (files.size >= MAX_FILES) { skipped++; continue }
            try {
                val cr = ctx.contentResolver
                var name: String? = null
                var size = -1L
                if (uri.scheme == "content") {
                    cr.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                        if (c.moveToFirst()) {
                            val ni = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                            val si = c.getColumnIndex(OpenableColumns.SIZE)
                            if (ni >= 0 && !c.isNull(ni)) name = c.getString(ni)
                            if (si >= 0 && !c.isNull(si)) size = c.getLong(si)
                        }
                    }
                } else if (uri.scheme == "file") {
                    // Only files other apps hand us; never our own private files.
                    val f = File(uri.path ?: "")
                    if (f.canonicalPath.startsWith(File(ctx.applicationInfo.dataDir).canonicalPath)) { skipped++; continue }
                    name = f.name; size = f.length()
                } else { skipped++; continue }
                if (size > MAX_BYTES) { skipped++; continue }
                val mime = cr.getType(uri) ?: intent.type ?: "application/octet-stream"
                val safe = (name ?: uri.lastPathSegment ?: "file").replace(Regex("[^\\w.\\-() ]+"), "_").take(120)
                val out = File(dir, "${System.currentTimeMillis()}-${files.size}-$safe")
                var copied = 0L
                val input = cr.openInputStream(uri)
                if (input == null) { skipped++; continue }
                try {
                    input.use { ins ->
                        out.outputStream().use { o ->
                            val buf = ByteArray(64 * 1024)
                            while (true) {
                                val n = ins.read(buf)
                                if (n < 0) break
                                copied += n
                                if (copied > MAX_BYTES) throw IllegalStateException("too large")
                                o.write(buf, 0, n)
                            }
                        }
                    }
                } catch (e: Throwable) { out.delete(); throw e }
                files.add(mapOf("uri" to Uri.fromFile(out).toString(), "name" to (name ?: safe), "mime" to mime, "size" to copied.toDouble()))
            } catch (e: Throwable) {
                Log.w(TAG, "could not read a shared item", e)
                skipped++
            }
        }
        return mapOf("text" to text, "subject" to subject, "files" to files, "skipped" to skipped, "target" to targetOf(intent))
    }
}
