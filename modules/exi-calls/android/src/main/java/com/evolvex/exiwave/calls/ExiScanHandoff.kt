package com.evolvex.exiwave.calls

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ResolveInfo
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.Uri
import android.net.wifi.WifiNetworkSuggestion
import android.os.Build
import android.provider.Settings
import android.util.Base64
import expo.modules.kotlin.objects.ObjectDefinitionBuilder
import java.io.ByteArrayOutputStream

/**
 * ExiScan hand-offs (Android).
 *
 * UPI: ExiWave is only a QR reader and app launcher. It asks Android which installed apps handle the scanned
 * upi://pay link (intent resolution — no fixed package list; visibility via <queries> in the manifest, no
 * QUERY_ALL_PACKAGES), and opens the ORIGINAL scanned link, unchanged, in the app the person picked or in the
 * system chooser. No result is read back and nothing is stored or logged: payment details never leave the
 * intent that goes to the UPI app.
 *
 * Wi-Fi: Android 11+ shows its own "Save this network?" sheet (ACTION_WIFI_ADD_NETWORKS); apps can't join a
 * network silently. Older Android → "unsupported" and the app opens Wi-Fi settings instead.
 */
object ExiScanHandoff {
    private fun upiIntent(uri: String) = Intent(Intent.ACTION_VIEW, Uri.parse(uri))

    private fun query(pm: PackageManager, intent: Intent): List<ResolveInfo> =
        if (Build.VERSION.SDK_INT >= 33) pm.queryIntentActivities(intent, PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_DEFAULT_ONLY.toLong()))
        else @Suppress("DEPRECATION") pm.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY)

    private fun iconPng(ri: ResolveInfo, pm: PackageManager): String? = try {
        val d = ri.loadIcon(pm)
        val size = 96
        val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        d.setBounds(0, 0, size, size)
        d.draw(Canvas(bmp))
        val out = ByteArrayOutputStream()
        bmp.compress(Bitmap.CompressFormat.PNG, 100, out)
        bmp.recycle()
        "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    } catch (_: Throwable) { null }

    /** Installed apps that can open this UPI link: [{ id: package, label, icon }]. ExiWave itself excluded. */
    fun apps(context: Context, uri: String): List<Map<String, Any?>> = try {
        val pm = context.packageManager
        query(pm, upiIntent(uri))
            .filter { it.activityInfo != null && it.activityInfo.packageName != context.packageName }
            .distinctBy { it.activityInfo.packageName }
            .map { mapOf("id" to it.activityInfo.packageName, "label" to it.loadLabel(pm).toString(), "icon" to iconPng(it, pm)) }
            .sortedBy { (it["label"] as String).lowercase() }
    } catch (_: Throwable) { emptyList() }

    /**
     * Open the link in `pkg`, or — pkg empty — in Android's chooser (or straight in the only app).
     * "launched" | "noApp" (nothing installed handles it) | "unavailable" (that app is gone or refuses it) | "failed".
     * "launched" only means the app was opened — never that anything was paid.
     */
    fun launch(context: Context, activity: Activity?, uri: String, pkg: String, chooserTitle: String): String {
        val pm = context.packageManager
        val intent = upiIntent(uri)
        return try {
            if (pkg.isNotEmpty()) {
                intent.setPackage(pkg)
                if (query(pm, intent).isEmpty()) return "unavailable"
                start(context, activity, intent)
            } else {
                val handlers = query(pm, intent).filter { it.activityInfo?.packageName != context.packageName }
                if (handlers.isEmpty()) return "noApp"
                start(context, activity, if (handlers.size == 1) intent else Intent.createChooser(intent, chooserTitle))
            }
            "launched"
        } catch (_: ActivityNotFoundException) {
            if (pkg.isNotEmpty()) "unavailable" else "noApp"
        } catch (_: SecurityException) {
            "unavailable"
        } catch (_: Throwable) {
            "failed"
        }
    }

    private fun start(context: Context, activity: Activity?, intent: Intent) {
        if (activity != null) activity.startActivity(intent) else context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    /** "opened" (Android's save-network sheet is showing) | "unsupported" (Android < 11, or WEP) | "invalid" | "failed". */
    fun addWifi(context: Context, activity: Activity?, ssid: String, password: String, security: String, hidden: Boolean): String {
        if (Build.VERSION.SDK_INT < 30) return "unsupported"
        return try {
            val b = WifiNetworkSuggestion.Builder().setSsid(ssid).setIsHiddenSsid(hidden)
            when (security) {
                "WPA" -> b.setWpa2Passphrase(password)
                "SAE" -> b.setWpa3Passphrase(password)
                "open" -> Unit
                else -> return "unsupported"
            }
            val list = arrayListOf(b.build())
            val i = Intent(Settings.ACTION_WIFI_ADD_NETWORKS).putParcelableArrayListExtra(Settings.EXTRA_WIFI_NETWORK_LIST, list)
            start(context, activity, i)
            "opened"
        } catch (_: IllegalArgumentException) {
            "invalid" // e.g. a WPA password shorter than 8 or longer than 63 characters
        } catch (_: Throwable) {
            "failed"
        }
    }

    fun register(builder: ObjectDefinitionBuilder, context: () -> Context?, activity: () -> Activity?) {
        builder.Function("upiApps") { uri: String ->
            val c = context() ?: return@Function emptyList<Map<String, Any?>>()
            apps(c, uri)
        }
        builder.Function("launchUpi") { uri: String, pkg: String, chooserTitle: String ->
            val c = context() ?: return@Function "failed"
            launch(c, activity(), uri, pkg, chooserTitle)
        }
        builder.Function("addWifi") { ssid: String, password: String, security: String, hidden: Boolean ->
            val c = context() ?: return@Function "failed"
            addWifi(c, activity(), ssid, password, security, hidden)
        }
    }
}
