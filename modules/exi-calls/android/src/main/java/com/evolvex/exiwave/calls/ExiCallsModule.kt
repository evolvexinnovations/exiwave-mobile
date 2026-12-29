package com.evolvex.exiwave.calls

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.util.Rational
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Calls on Android:
 *  - showIncomingCall: a CallStyle notification with Answer / Decline and a full-screen intent, so an
 *    incoming call takes over the lock screen like a phone call (the actions open exiwave://call-action).
 *  - Picture-in-picture for video calls (manual, and automatic on Android 12+ when leaving the app).
 *  - A mediaProjection foreground service, which Android requires while the screen is being shared.
 */
class ExiCallsModule : Module() {
    private val context: Context
        get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

    override fun definition() = ModuleDefinition {
        Name("ExiCalls")

        // ---- Reminders that ring like a call (ReminderAlarm.kt; Exi agent, tester row 106, 16 Nov) ----
        ReminderAlarm.register(this) { appContext.reactContext }

        // ---- ExiScan: UPI app hand-off and Wi-Fi QR (ExiScanHandoff.kt; nothing is stored or logged) ----
        ExiScanHandoff.register(this, { appContext.reactContext }, { appContext.currentActivity })

        // ---- Automatic OTP reading: SMS User Consent (SmsConsent.kt; 2 Dec) ----
        SmsConsent.register(this, { appContext.reactContext }, { appContext.currentActivity })

        // ---- Media encryption off the JS thread: tweetnacl's secretbox, same bytes (NaclSecretbox.kt; 2 Dec) ----
        AsyncFunction("secretboxSeal") { msg: ByteArray, nonce: ByteArray, key: ByteArray -> NaclSecretbox.seal(msg, nonce, key) }
        AsyncFunction("secretboxOpen") { box: ByteArray, nonce: ByteArray, key: ByteArray -> NaclSecretbox.open(box, nonce, key) }
        // 21 Dec (file/PDF crash = out of memory): large attachments sealed / opened file → file, a piece at a time.
        AsyncFunction("secretboxSealFile") { input: String, output: String, nonce: ByteArray, key: ByteArray ->
            NaclSecretbox.sealFile(localFile(input), localFile(output), nonce, key).toDouble()
        }
        AsyncFunction("secretboxOpenFile") { input: String, output: String, nonce: ByteArray, key: ByteArray ->
            NaclSecretbox.openFile(localFile(input), localFile(output), nonce, key)
        }

        /** The last crash report saved by CrashRecorder (removed once read), or null. */
        Function("takeNativeCrash") {
            appContext.reactContext?.let { CrashRecorder.take(it) }
        }

        Function("showIncomingCall") { callId: String, callerName: String, isVideo: Boolean, baseUrl: String ->
            // TC-322: through the ringing service, so Android keeps ExiWave running while it rings in the
            // background (the app already plays the ringtone itself: ring = false). Old way if refused.
            safe { if (!IncomingCallService.start(context, callId, callerName, isVideo, baseUrl, "bundled", true, ring = false)) CallPush.show(context, callId, callerName, isVideo, baseUrl) }
            true
        }
        /** 18 Dec: the SIM's (else the mobile network's) country, ISO-2 upper case, '' unknown. No permission needed. */
        Function("simCountry") {
            try {
                val tm = context.getSystemService(android.content.Context.TELEPHONY_SERVICE) as android.telephony.TelephonyManager
                (tm.simCountryIso?.takeIf { it.length == 2 } ?: tm.networkCountryIso?.takeIf { it.length == 2 } ?: "").uppercase()
            } catch (_: Throwable) { "" }
        }
        /** 18 Dec: ExiWave's screen over the lock screen while a call rings / is on (AppVisibility). */
        Function("setCallOverLock") { on: Boolean -> safe { AppVisibility.setCallOverLock(on) }; true }
        /** 18 Dec: may ExiWave open its call screen over other apps ("Display over other apps")? */
        Function("canOpenOverApps") { if (android.os.Build.VERSION.SDK_INT >= 23) android.provider.Settings.canDrawOverlays(context) else true }
        /** Opens Android's "Display over other apps" page for ExiWave. */
        Function("openOverAppsSettings") {
            try {
                context.startActivity(android.content.Intent(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION, android.net.Uri.parse("package:${context.packageName}"))
                    .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)); true
            } catch (_: Throwable) { false }
        }
        /** TC-322: the ringtone choices the closed app rings with (see CallPush.ringFor). */
        Function("setRingPrefs") { json: String ->
            safe { CallPush.saveRingPrefs(context, json) }
            true
        }

        /** For incoming-call pushes while the app is closed: the server address and contact names (JSON {userId: name}). */
        Function("setCallConfig") { apiV1: String, namesJson: String ->
            safe { CallPush.saveConfig(context, apiV1, namesJson) }
            true
        }

        /** Group names for chat-push banners while the app is closed (JSON {groupId: name}). */
        Function("setGroupNames") { json: String ->
            safe { MessagePush.saveGroupNames(context, json) }
            true
        }

        /** Settings → Calls & notifications check: when the last call / message push reached the phone (ms, 0 = never). */
        /** Settings → Notifications style suffix for the closed-app push handler ("" = default channels). */
        Function("setNotifStyle") { suffix: String ->
            val c = appContext.reactContext ?: return@Function false
            MessagePush.saveNotifStyle(c, suffix); true
        }
        Function("lastPushAt") { kind: String -> MessagePush.lastPush(context, kind).toDouble() }

        // 29 Dec (tester row 40): tone previews on the notification / ringtone volume (TonePreview.kt).
        Function("previewSound") { name: String, ring: Boolean ->
            try { TonePreview.play(context, name, ring) } catch (e: Throwable) { false }
        }
        Function("stopPreviewSound") { TonePreview.stop(); true }
        // 29 Dec (tester row 46): the phone's sound mode, so in-app tones stay quiet in Silent / Vibrate mode.
        Function("ringerMode") {
            try {
                val am = context.getSystemService(Context.AUDIO_SERVICE) as android.media.AudioManager
                when (am.ringerMode) {
                    android.media.AudioManager.RINGER_MODE_SILENT -> "silent"
                    android.media.AudioManager.RINGER_MODE_VIBRATE -> "vibrate"
                    else -> "normal"
                }
            } catch (e: Throwable) { "unknown" }
        }
        /** TC-297: the keyboard's top edge in window dp from the window insets (window height when hidden), -1 = unknown. */
        Function("imeTopDp") { ImeInsets.topDp(appContext.currentActivity) }
        /** TC-348: keyboard top in the window of the view with this React tag (a Modal is its own window). Main thread. */
        AsyncFunction("imeTopDpFor") { viewTag: Int ->
            val v = try { appContext.findView<android.view.View>(viewTag) } catch (_: Throwable) { null }
            if (v == null) -1.0 else ImeInsets.topDpForView(v)
        }.runOnQueue(expo.modules.kotlin.functions.Queues.MAIN)

        /**
         * TC-342: is the app being shared on the sharer's screen? "visible" / "hidden" (Android 14+ single-app
         * sharing: hidden = the other person sees black until it's back), "unknown" (older Android, the whole
         * screen, or not reported yet). Read from the patched WebRTC capturer (scripts/patch-native-deps.cjs).
         */
        Function("screenCaptureVisible") {
            try {
                val v = Class.forName("com.oney.WebRTCModule.ScreenCaptureController").getField("contentVisible").get(null) as Boolean?
                when (v) { true -> "visible"; false -> "hidden"; null -> "unknown" }
            } catch (_: Throwable) { "unknown" }
        }

        /**
         * TC-351: "Hey Exi, call Neetha" on the phone network. With the "make and manage phone calls" permission the
         * phone's own call screen opens and the call is placed (ACTION_CALL); without it, the dialer opens with the
         * number filled in (ACTION_DIAL) and one tap places it. Returns "call" / "dial" / "failed".
         */
        Function("placePhoneCall") { number: String ->
            val ctx = appContext.reactContext ?: return@Function "failed"
            val n = number.filter { it.isDigit() || it == '+' }
            if (n.count { it.isDigit() } < 3) return@Function "failed"
            val uri = Uri.parse("tel:" + Uri.encode(n))
            val granted = androidx.core.content.ContextCompat.checkSelfPermission(ctx, android.Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED
            val activity = appContext.currentActivity
            fun go(action: String): Boolean = try {
                val i = Intent(action, uri)
                if (activity != null) activity.startActivity(i) else ctx.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                true
            } catch (_: Throwable) { false }
            when {
                granted && go(Intent.ACTION_CALL) -> "call"
                go(Intent.ACTION_DIAL) -> "dial"
                else -> "failed"
            }
        }

        /** Ring like a phone call (phone's ringtone + vibration, following the ringer switch). */
        Function("startRinging") {
            safe { Ringer.start(context, CallPush.RING_MS) }
            true
        }
        /** Same, with this caller's own settings: tone "default" | "bundled" | "none", vibrate on/off. */
        Function("startRingingWith") { tone: String, vib: Boolean ->
            safe { Ringer.start(context, CallPush.RING_MS, tone, vib) }
            true
        }
        Function("stopRinging") {
            safe { Ringer.stop() }
            true
        }
        /**
         * Status videos: cut to [maxMs], scale to 720p, re-encode to fit. Resolves {uri, size, durationMs};
         * rejects when this phone can't convert it (the app then explains the limits).
         */
        AsyncFunction("prepareStatusVideo") { uri: String, maxMs: Double, srcWidth: Int, srcHeight: Int, shortSide: Int, bitrate: Int, promise: expo.modules.kotlin.Promise ->
            val ctx = appContext.reactContext
            if (ctx == null) promise.reject("ERR_VIDEO", "No context", null)
            else StatusVideo.prepare(ctx, uri, maxMs.toLong(), srcWidth, srcHeight, shortSide, bitrate,
                { path, bytes, durationMs -> promise.resolve(mapOf("uri" to "file://$path", "size" to bytes.toDouble(), "durationMs" to durationMs.toDouble())) },
                { why -> promise.reject("ERR_VIDEO", why, null) })
        }

        /** "offhook" while a normal phone call is going on, "ringing", or "idle". */
        Function("phoneCallState") {
            appContext.reactContext?.let { PhoneCall.state(it) } ?: "idle"
        }
        /** False on Android 12+ until READ_PHONE_STATE is granted (then only the audio mode is used). */
        Function("canReadCallState") {
            appContext.reactContext?.let { PhoneCall.canReadCallState(it) } ?: false
        }

        Function("cancelIncomingCall") { callId: String ->
            safe { CallPush.cancel(context, callId) }
        }

        Function("canUseFullScreen") {
            try { if (Build.VERSION.SDK_INT >= 34) (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).canUseFullScreenIntent() else true } catch (_: Exception) { false }
        }

        Function("isPipSupported") {
            try { Build.VERSION.SDK_INT >= 26 && context.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE) } catch (_: Exception) { false }
        }

        Function("enterPip") { w: Int, h: Int ->
            val a = appContext.currentActivity ?: return@Function false
            if (Build.VERSION.SDK_INT < 26) return@Function false
            // 22 Dec: with the Mute / Camera / End buttons (PipControls.kt).
            PipControls.ratio = Rational(w.coerceAtLeast(1), h.coerceAtLeast(1))
            PipControls.enter(a)
        }

        /** 22 Dec: the floating window's buttons follow the call (mic muted? camera on?). */
        Function("setPipControls") { muted: Boolean, videoOn: Boolean ->
            PipControls.muted = muted
            PipControls.videoOn = videoOn
            PipControls.apply(appContext.currentActivity)
        }

        /** 22 Dec: the next floating-window button tap ('mute' | 'video' | 'end'), or null. */
        Function("takePipAction") { PipControls.take() }

        /** Android 12+: go into picture-in-picture automatically when the person leaves the app mid video call. */
        // Returns Boolean: a lambda that only ever returns null has type Nothing?, which the module
        // definition can't handle and made the app close at launch.
        Function("setAutoPip") { on: Boolean, w: Int, h: Int ->
            val a = appContext.currentActivity ?: return@Function false
            if (Build.VERSION.SDK_INT < 31) return@Function false
            try {
                PipControls.autoEnter = on
                PipControls.ratio = Rational(w.coerceAtLeast(1), h.coerceAtLeast(1))
                if (!on) PipControls.clear()
                PipControls.apply(a)
            } catch (_: Exception) { false }
        }

        /** 21 Dec (tester row 15): is picture-in-picture switched ON for ExiWave (Settings → Special app access)? Some phones ship it off. */
        Function("pipAllowed") {
            if (Build.VERSION.SDK_INT < 26) return@Function false
            try {
                val ops = context.getSystemService(Context.APP_OPS_SERVICE) as android.app.AppOpsManager
                val uid = context.applicationInfo.uid
                @Suppress("DEPRECATION")
                val mode = if (Build.VERSION.SDK_INT >= 29) ops.unsafeCheckOpNoThrow(android.app.AppOpsManager.OPSTR_PICTURE_IN_PICTURE, uid, context.packageName)
                    else ops.checkOpNoThrow(android.app.AppOpsManager.OPSTR_PICTURE_IN_PICTURE, uid, context.packageName)
                mode == android.app.AppOpsManager.MODE_ALLOWED || mode == android.app.AppOpsManager.MODE_DEFAULT
            } catch (_: Exception) { true }
        }

        /** Opens ExiWave's picture-in-picture switch (falls back to App info). */
        Function("openPipSettings") {
            val pkg = Uri.parse("package:" + context.packageName)
            val tries = listOf(Intent("android.settings.PICTURE_IN_PICTURE_SETTINGS", pkg), Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg))
            for (i in tries) {
                try { context.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return@Function true } catch (_: Exception) {}
            }
            false
        }

        Function("isInPip") {
            val a = appContext.currentActivity
            try { Build.VERSION.SDK_INT >= 24 && a != null && a.isInPictureInPictureMode } catch (_: Exception) { false }
        }

        Function("startScreenShareService") { title: String ->
            safe {
                val i = Intent(context, ScreenShareService::class.java).putExtra("title", title)
                if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(i) else context.startService(i)
            }
        }
        Function("stopScreenShareService") {
            safe { context.stopService(Intent(context, ScreenShareService::class.java)) }
        }

        /** "Share to ExiWave" from other apps (ShareIntent.kt): the shared files/text, handed over once. */
        AsyncFunction("takeSharedItems") { ShareIntent.take(appContext.reactContext, appContext.currentActivity) }
        OnNewIntent { intent -> ShareIntent.offer(intent) }
    }

    /** A failing call helper must never close the app: log and carry on. */
    private fun safe(block: () -> Unit) {
        try { block() } catch (e: Throwable) { android.util.Log.w("ExiCalls", "call helper failed", e) }
    }

    /** A file:// URI (or a plain path) from JS → a File in the app's own storage. */
    private fun localFile(uri: String): java.io.File {
        val path = if (uri.startsWith("file://")) Uri.parse(uri).path ?: uri.removePrefix("file://") else uri
        return java.io.File(path)
    }
}
