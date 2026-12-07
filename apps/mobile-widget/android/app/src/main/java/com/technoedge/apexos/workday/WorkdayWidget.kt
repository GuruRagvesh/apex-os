package com.technoedge.apexos.workday

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.SystemClock
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * The home-screen widget. It asks Apex for today's workday when Android
 * refreshes it (every 30 minutes) and whenever it is tapped; between those the
 * time counts by itself, so no battery is spent ticking.
 */
class WorkdayWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val done = goAsync()
        thread {
            try { show(context, manager, ids, read(context)) } finally { done.finish() }
        }
    }

    private sealed interface Answer {
        data class Today(val face: Face) : Answer
        data object SignedOut : Answer
        data object Offline : Answer
    }

    private fun read(context: Context): Answer {
        val token = Session.token(context) ?: return Answer.SignedOut
        val api = Session.api(context) ?: return Answer.SignedOut
        return try {
            val call = URL("$api/workday/today").openConnection() as HttpURLConnection
            call.setRequestProperty("Authorization", "Bearer $token")
            call.setRequestProperty("Accept", "application/json")
            call.connectTimeout = 10_000
            call.readTimeout = 15_000
            when (call.responseCode) {
                200 -> {
                    val body = call.inputStream.bufferedReader().use { it.readText() }
                    val json = JSONObject(body).let { it.optJSONObject("data") ?: it }
                    val now = System.currentTimeMillis()
                    Answer.Today(faceOf(json, now, now))
                }
                401 -> { Session.clear(context); Answer.SignedOut }
                else -> Answer.Offline
            }
        } catch (_: Exception) {
            Answer.Offline
        }
    }

    private fun show(context: Context, manager: AppWidgetManager, ids: IntArray, answer: Answer) {
        val views = RemoteViews(context.packageName, R.layout.workday_widget)
        val signedOut = answer is Answer.SignedOut
        val tap = if (signedOut) {
            PendingIntent.getActivity(context, 0, Intent(context, SignInActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        } else {
            val refresh = Intent(context, WorkdayWidget::class.java)
                .setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
            PendingIntent.getBroadcast(context, 1, refresh, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }
        views.setOnClickPendingIntent(R.id.root, tap)

        // SystemClock base: elapsedRealtime when the counted time was zero.
        val zero = { startedAt: Long -> SystemClock.elapsedRealtime() - (System.currentTimeMillis() - startedAt) }
        when (answer) {
            is Answer.SignedOut -> status(views, "Tap to sign in to Apex")
            is Answer.Offline -> status(views, "Can't reach Apex. Tap to try again")
            is Answer.Today -> when (val face = answer.face) {
                is Face.Running -> {
                    views.setViewVisibility(R.id.timer, View.VISIBLE)
                    views.setChronometer(R.id.timer, zero(face.startedAtMillis), "%s", true)
                    views.setTextViewText(R.id.status, "Working")
                }
                is Face.Held -> {
                    views.setViewVisibility(R.id.timer, View.VISIBLE)
                    views.setChronometer(R.id.timer, SystemClock.elapsedRealtime() - face.seconds * 1000, "%s", false)
                    views.setTextViewText(R.id.status, face.label)
                }
                is Face.Status -> status(views, face.label)
            }
        }
        manager.updateAppWidget(ids, views)
    }

    private fun status(views: RemoteViews, text: String) {
        views.setViewVisibility(R.id.timer, View.GONE)
        views.setTextViewText(R.id.status, text)
    }

    companion object {
        fun refreshAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, WorkdayWidget::class.java))
            if (ids.isNotEmpty()) context.sendBroadcast(
                Intent(context, WorkdayWidget::class.java)
                    .setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE)
                    .putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids),
            )
        }
    }
}
