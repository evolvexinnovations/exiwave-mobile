package com.evolvex.exiwave.calls

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import com.google.android.gms.auth.api.phone.SmsRetriever
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.common.api.Status
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.ModuleDefinitionBuilder

/**
 * Automatic OTP reading (2 Dec) with Google's SMS User Consent API: when the next SMS with a code arrives
 * (within 5 minutes), Android asks "Allow ExiWave to read this message?" — one tap fills the code. No SMS
 * permission is needed, nothing else is read, and the message text goes only to the waiting sign-in screen.
 * Resolves with the message text, or null (declined, timed out, no Play services, or cancelled).
 */
object SmsConsent {
    private const val REQ = 0x5E51
    private var pending: Promise? = null
    private var receiver: BroadcastReceiver? = null

    private fun finish(ctx: Context?, value: String?) {
        receiver?.let { r -> try { ctx?.unregisterReceiver(r) } catch (_: Exception) {} }
        receiver = null
        val p = pending
        pending = null
        p?.resolve(value)
    }

    fun register(builder: ModuleDefinitionBuilder, context: () -> Context?, activity: () -> Activity?) {
        builder.AsyncFunction("awaitSmsCode") { promise: Promise ->
            val ctx = context()
            if (ctx == null) { promise.resolve(null); return@AsyncFunction }
            finish(ctx, null) // a newer screen replaces an older wait
            pending = promise
            val r = object : BroadcastReceiver() {
                override fun onReceive(c: Context, intent: Intent) {
                    if (intent.action != SmsRetriever.SMS_RETRIEVED_ACTION) return
                    val extras = intent.extras ?: return
                    @Suppress("DEPRECATION")
                    val status = extras.get(SmsRetriever.EXTRA_STATUS) as? Status
                    if (status?.statusCode != CommonStatusCodes.SUCCESS) { finish(c, null); return }
                    @Suppress("DEPRECATION")
                    val consent = (if (Build.VERSION.SDK_INT >= 33) extras.getParcelable(SmsRetriever.EXTRA_CONSENT_INTENT, Intent::class.java)
                        else extras.getParcelable(SmsRetriever.EXTRA_CONSENT_INTENT)) ?: run { finish(c, null); return }
                    // The consent intent is Google Play services' own sheet; never start anything else from here.
                    val pkg = consent.resolveActivity(c.packageManager)?.packageName
                    if (pkg != "com.google.android.gms") { finish(c, null); return }
                    consent.flags = consent.flags and (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION).inv()
                    val a = activity() ?: run { finish(c, null); return }
                    try { a.startActivityForResult(consent, REQ) } catch (_: Exception) { finish(c, null) }
                }
            }
            try {
                val filter = IntentFilter(SmsRetriever.SMS_RETRIEVED_ACTION)
                if (Build.VERSION.SDK_INT >= 33) ctx.registerReceiver(r, filter, SmsRetriever.SEND_PERMISSION, null, Context.RECEIVER_EXPORTED)
                else ctx.registerReceiver(r, filter, SmsRetriever.SEND_PERMISSION, null)
                receiver = r
                SmsRetriever.getClient(ctx).startSmsUserConsent(null).addOnFailureListener { finish(ctx, null) }
            } catch (_: Exception) { finish(ctx, null) }
        }
        builder.Function("cancelSmsCode") { finish(context(), null); true }
        builder.OnActivityResult { _, payload ->
            if (payload.requestCode != REQ) return@OnActivityResult
            val msg = if (payload.resultCode == Activity.RESULT_OK) payload.data?.getStringExtra(SmsRetriever.EXTRA_SMS_MESSAGE) else null
            finish(context(), msg)
        }
    }
}
