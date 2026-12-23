package com.evolvex.exiwave.media

import android.content.Context
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject

/**
 * ExiWave's photo + video editor engine (tester rows 82–111, 23 Nov). All edit descriptions arrive as one
 * JSON string (built and unit-tested in src/features/editor/editModel.ts), so the JS ↔ native contract
 * stays a single argument. Every result lands in the app's cache folder — never in the phone's gallery.
 */
class ExiMediaModule : Module() {
    private val context: Context?
        get() = appContext.reactContext

    override fun definition() = ModuleDefinition {
        Name("ExiMedia")

        Function("isAvailable") { true }

        /** Photo: rotate / crop / filter / drawing / text / stickers → JPEG. Resolves {uri, width, height, size}. */
        AsyncFunction("renderImage") { specJson: String, promise: Promise ->
            val ctx = context
            if (ctx == null) { promise.reject("ERR_EDITOR", "No context", null); return@AsyncFunction }
            try {
                val r = ImageRenderer.render(ctx, JSONObject(specJson))
                promise.resolve(mapOf("uri" to r.uri, "width" to r.width.toDouble(), "height" to r.height.toDouble(), "size" to r.size.toDouble()))
            } catch (t: Throwable) {
                promise.reject("ERR_EDITOR", t.message ?: t.javaClass.simpleName, t)
            }
        }

        /** Status Layout: photos in a grid → JPEG. */
        AsyncFunction("renderCollage") { specJson: String, promise: Promise ->
            val ctx = context
            if (ctx == null) { promise.reject("ERR_EDITOR", "No context", null); return@AsyncFunction }
            try {
                val r = ImageRenderer.collage(ctx, JSONObject(specJson))
                promise.resolve(mapOf("uri" to r.uri, "width" to r.width.toDouble(), "height" to r.height.toDouble(), "size" to r.size.toDouble()))
            } catch (t: Throwable) {
                promise.reject("ERR_EDITOR", t.message ?: t.javaClass.simpleName, t)
            }
        }

        /** Picture size as shown (EXIF applied). */
        AsyncFunction("probeImage") { uri: String, promise: Promise ->
            val ctx = context
            if (ctx == null) { promise.reject("ERR_EDITOR", "No context", null); return@AsyncFunction }
            try { promise.resolve(ImageRenderer.probe(ctx, uri)) } catch (t: Throwable) { promise.reject("ERR_EDITOR", t.message ?: "probe", t) }
        }

        /** Video length, displayed size, rotation, bytes, audio. */
        AsyncFunction("probeVideo") { uri: String, promise: Promise ->
            val ctx = context
            if (ctx == null) { promise.reject("ERR_EDITOR", "No context", null); return@AsyncFunction }
            try { promise.resolve(VideoProbe.infoMap(VideoProbe.info(ctx, uri))) } catch (t: Throwable) { promise.reject("ERR_EDITOR", t.message ?: "probe", t) }
        }

        /** Timeline strip: `count` frames between fromMs and toMs (0 = whole video), `height` px tall. */
        AsyncFunction("videoThumbnails") { uri: String, count: Int, height: Int, fromMs: Double, toMs: Double, promise: Promise ->
            val ctx = context
            if (ctx == null) { promise.reject("ERR_EDITOR", "No context", null); return@AsyncFunction }
            try { promise.resolve(VideoProbe.thumbnails(ctx, uri, count, height, fromMs.toLong(), toMs.toLong())) } catch (t: Throwable) { promise.reject("ERR_EDITOR", t.message ?: "thumbs", t) }
        }

        /** Video: trim / rotate / crop / HD / filter / overlays / music → MP4. Resolves {uri, size, durationMs, width, height, musicDropped}. */
        AsyncFunction("exportVideo") { specJson: String, promise: Promise ->
            val ctx = context
            if (ctx == null) { promise.reject("ERR_EDITOR", "No context", null); return@AsyncFunction }
            val spec = try { JSONObject(specJson) } catch (t: Throwable) { promise.reject("ERR_EDITOR", "Bad spec", t); return@AsyncFunction }
            VideoExporter.export(ctx, spec,
                { r -> promise.resolve(mapOf("uri" to r.uri, "size" to r.size.toDouble(), "durationMs" to r.durationMs.toDouble(), "width" to r.width.toDouble(), "height" to r.height.toDouble(), "musicDropped" to r.musicDropped)) },
                { why -> promise.reject("ERR_VIDEO", why, null) })
        }

        /** Music status: a clip of a song as AAC. Resolves {uri, size, durationMs}. */
        AsyncFunction("exportAudio") { specJson: String, promise: Promise ->
            val ctx = context
            if (ctx == null) { promise.reject("ERR_EDITOR", "No context", null); return@AsyncFunction }
            val spec = try { JSONObject(specJson) } catch (t: Throwable) { promise.reject("ERR_EDITOR", "Bad spec", t); return@AsyncFunction }
            VideoExporter.exportAudio(ctx, spec,
                { r -> promise.resolve(mapOf("uri" to r.uri, "size" to r.size.toDouble(), "durationMs" to r.durationMs.toDouble())) },
                { why -> promise.reject("ERR_VIDEO", why, null) })
        }

        /** Photo + song → MP4 (photo status with music). Resolves {uri, size, durationMs, width, height}. */
        AsyncFunction("exportStill") { specJson: String, promise: Promise ->
            val ctx = context
            if (ctx == null) { promise.reject("ERR_EDITOR", "No context", null); return@AsyncFunction }
            val spec = try { JSONObject(specJson) } catch (t: Throwable) { promise.reject("ERR_EDITOR", "Bad spec", t); return@AsyncFunction }
            VideoExporter.exportStill(ctx, spec,
                { r -> promise.resolve(mapOf("uri" to r.uri, "size" to r.size.toDouble(), "durationMs" to r.durationMs.toDouble(), "width" to r.width.toDouble(), "height" to r.height.toDouble())) },
                { why -> promise.reject("ERR_VIDEO", why, null) })
        }

        /** 0..100 while an export runs, -1 otherwise. */
        Function("exportProgress") { VideoExporter.progress }

        Function("cancelExport") {
            VideoExporter.cancel()
            true
        }
    }
}
