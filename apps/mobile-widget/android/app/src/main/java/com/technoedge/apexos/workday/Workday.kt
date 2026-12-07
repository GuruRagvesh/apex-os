package com.technoedge.apexos.workday

import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant

/**
 * What the widget shows, from GET /api/workday/today. The same rule as the
 * Apex OS widget (frontend/components/workday/widget/workday-time.ts): stored
 * break and meeting minutes come off, and an open break or meeting holds the
 * time where it stood.
 */
sealed interface Face {
    /** Running: the time worked is now minus [startedAtMillis]. */
    data class Running(val startedAtMillis: Long) : Face
    /** Held still, on a break or a meeting, or after the day ended. */
    data class Held(val seconds: Long, val label: String) : Face
    data class Status(val label: String) : Face
}

private fun JSONObject.time(key: String): Long? =
    if (isNull(key) || !has(key)) null else runCatching { Instant.parse(getString(key)).toEpochMilli() }.getOrNull()

private fun JSONObject.minutes(key: String): Long = if (has(key) && !isNull(key)) optLong(key) else 0
private fun JSONArray?.objects(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).map { getJSONObject(it) }

fun faceOf(today: JSONObject, now: Long, readAt: Long): Face {
    val total = today.optLong("focusedWorkMinutes", today.optLong("elapsedWorkMinutes", 0))
    val live = today.optJSONObject("session")?.takeIf {
        it.optString("status") in setOf("WORKING", "ON_BREAK") && it.time("startWorkAt") != null && it.time("logoutAt") == null
    } ?: return if (total > 0) Face.Held(total * 60, "Day ended") else Face.Status("Not started")

    val sessions = today.optJSONArray("allSessions").objects().ifEmpty { listOf(live) }
    val liveId = live.optString("id")
    val earlier = sessions.filter { it.optString("id") != liveId }.sumOf { it.minutes("totalWorkMinutes") }
    val meetings = sessions.flatMap { it.optJSONArray("breakLogs").objects() }
        .filter { it.optString("breakType") == "MEETING" && it.optString("source") != "MEETING_CANCELLED" && it.time("endAt") != null }
        .sumOf { if (it.has("durationMinutes") && !it.isNull("durationMinutes")) it.optLong("durationMinutes") else (it.time("endAt")!! - it.time("startAt")!!) / 60000 }
    val pause = live.optJSONArray("breakLogs").objects().firstOrNull { it.time("endAt") == null }
    val start = live.time("startWorkAt")!!
    fun at(moment: Long): Long {
        val running = ((pause?.time("startAt") ?: moment) - start) / 1000
        return (earlier - meetings - live.minutes("totalBreakMinutes")) * 60 + running
    }
    // If this phone's clock is off by minutes, the server's own total wins.
    val clockOff = total - at(readAt) / 60
    val worked = maxOf(0, at(now) + if (kotlin.math.abs(clockOff) > 1) clockOff * 60 else 0)
    return when {
        pause == null -> Face.Running(now - worked * 1000)
        pause.optString("breakType") == "MEETING" -> Face.Held(worked, "In a meeting")
        else -> Face.Held(worked, "On a break")
    }
}
