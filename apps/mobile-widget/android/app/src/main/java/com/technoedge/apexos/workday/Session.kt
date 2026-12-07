package com.technoedge.apexos.workday

import android.content.Context

/** The Apex sign-in kept for the widget, in this app's private storage. */
object Session {
    private const val FILE = "apex-session"
    fun save(context: Context, token: String, apiUrl: String) =
        context.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit().putString("token", token).putString("api", apiUrl).apply()
    fun clear(context: Context) = context.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit().clear().apply()
    fun token(context: Context): String? = context.getSharedPreferences(FILE, Context.MODE_PRIVATE).getString("token", null)
    fun api(context: Context): String? = context.getSharedPreferences(FILE, Context.MODE_PRIVATE).getString("api", null)
}
