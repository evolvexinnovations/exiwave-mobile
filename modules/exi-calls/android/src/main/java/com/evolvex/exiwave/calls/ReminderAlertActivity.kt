package com.evolvex.exiwave.calls

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONObject

/**
 * The full-screen reminder alert (tester row 106): title, scheduled time, Snooze 10 min / Dismiss /
 * Open in ExiWave. Shown by the reminder notification's full-screen intent — over the lock screen and
 * on top of other apps — while [Ringer] rings. Plain views, no resources, so it can't fail to inflate.
 */
class ReminderAlertActivity : Activity() {
    private var id: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        try {
            showOverLockScreen()
            if (handle(intent)) return
            build()
        } catch (t: Throwable) {
            Log.w("ExiReminder", "alert failed", t)
            finish()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        try { if (!handle(intent)) build() } catch (_: Throwable) { finish() }
    }

    /** "Open in ExiWave" from the notification goes straight through. Returns true when finished. */
    private fun handle(i: Intent?): Boolean {
        id = i?.getStringExtra(ReminderAlarm.EXTRA_ID)
        val rid = id ?: run { finish(); return true }
        if (i?.action == ReminderAlarm.ACTION_OPEN) { ReminderAlarm.open(this, rid); finish(); return true }
        if (ReminderAlarm.entry(this, rid) == null) { finish(); return true } // dismissed meanwhile
        return false
    }

    @Suppress("DEPRECATION")
    private fun showOverLockScreen() {
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()

    private fun build() {
        val rid = id ?: return
        val e = ReminderAlarm.entry(this, rid) ?: run { finish(); return }
        val labels = e.optJSONObject("labels") ?: JSONObject()
        fun label(k: String, def: String) = labels.optString(k, "").ifEmpty { def }
        val at = e.optLong("at", System.currentTimeMillis())

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(28), dp(48), dp(28), dp(40))
            background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(Color.parseColor("#1B1240"), Color.parseColor("#0B1026")))
        }
        fun text(s: String, sizeSp: Float, color: Int, bold: Boolean = false, top: Int = 0) = TextView(this).apply {
            text = s
            setTextColor(color)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
            gravity = Gravity.CENTER
            if (bold) typeface = Typeface.DEFAULT_BOLD
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(top) }
        }
        root.addView(text("⏰", 56f, Color.WHITE))
        root.addView(text(label("reminder", "Reminder"), 15f, Color.parseColor("#A5B4FC"), top = 12))
        root.addView(text(ReminderAlarm.timeText(at), 44f, Color.WHITE, bold = true, top = 6))
        root.addView(text(e.optString("title", "").ifEmpty { label("reminder", "Reminder") }, 24f, Color.WHITE, bold = true, top = 18))
        val body = e.optString("body", "")
        if (body.isNotEmpty()) root.addView(text(body, 15f, Color.parseColor("#C7C9D9"), top = 8))

        fun button(s: String, bg: String, top: Int, finishAfter: Boolean = true, onClick: () -> Unit) = Button(this).apply {
            text = s
            isAllCaps = false
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f)
            background = GradientDrawable().apply { cornerRadius = dp(28).toFloat(); setColor(Color.parseColor(bg)) }
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(56)).apply { topMargin = dp(top) }
            setOnClickListener { try { onClick() } catch (t: Throwable) { Log.w("ExiReminder", "action failed", t) }; if (finishAfter) finish() }
        }
        root.addView(LinearLayout(this).apply { layoutParams = LinearLayout.LayoutParams(1, 0, 1f) })
        root.addView(button(label("snooze", "Snooze 10 min"), "#3B3366", 0) { ReminderAlarm.snooze(this, rid) })
        root.addView(button(label("dismiss", "Dismiss"), "#DC2626", 12) { ReminderAlarm.dismiss(this, rid) })
        root.addView(button(label("open", "Open in ExiWave"), "#7C3AED", 12, finishAfter = false) {
            unlockThen { ReminderAlarm.open(this, rid); finish() }
        })
        setContentView(root)
    }

    /** On a locked phone, ask for the unlock before opening the app; otherwise open at once. */
    private fun unlockThen(action: () -> Unit) {
        val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
        if (Build.VERSION.SDK_INT >= 26 && km != null && km.isKeyguardLocked) {
            km.requestDismissKeyguard(this, object : KeyguardManager.KeyguardDismissCallback() {
                override fun onDismissSucceeded() { try { action() } catch (_: Throwable) {} }
            })
            // Stop the ringing now even if the unlock is cancelled.
            ReminderAlarm.stopRinging(this, id, removeNotification = false)
        } else action()
    }

    /** Back = silence, keep the notification (like a phone's alarm going to the shade). */
    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        try { ReminderAlarm.stopRinging(this, id, removeNotification = false) } catch (_: Throwable) {}
        @Suppress("DEPRECATION") super.onBackPressed()
    }
}
