package com.technoedge.apexos.workday

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast

/**
 * Apex OS sign-in in a web view, on the page /mobile-widget. Once the person
 * connects there, the page hands the session to this app and the widget fills.
 * Only that Apex address is opened here; any other link goes to the browser.
 */
class SignInActivity : Activity() {
    private val apex: Uri = Uri.parse(BuildConfig.APEX_URL)
    private lateinit var web: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (sameSite(request.url)) return false
                startActivity(Intent(Intent.ACTION_VIEW, request.url))
                return true
            }
        }
        web.addJavascriptInterface(Bridge(), "ApexAndroid")
        setContentView(web)
        web.loadUrl(apex.buildUpon().path("/mobile-widget").appendQueryParameter("platform", "android").build().toString())
    }

    private fun sameSite(url: Uri?) = url != null && url.scheme == apex.scheme && url.host == apex.host && url.port == apex.port

    inner class Bridge {
        @JavascriptInterface
        fun saveSession(token: String, apiUrl: String) {
            runOnUiThread {
                // Accepted only from the Apex page itself.
                if (!sameSite(Uri.parse(web.url)) || !apiUrl.startsWith("https://") && !apiUrl.startsWith("http://10.0.2.2")) return@runOnUiThread
                Session.save(this@SignInActivity, token, apiUrl.trimEnd('/'))
                WorkdayWidget.refreshAll(this@SignInActivity)
                Toast.makeText(this@SignInActivity, "Connected. Add the Apex Workday widget to your home screen.", Toast.LENGTH_LONG).show()
                finish()
            }
        }

        @JavascriptInterface
        fun signOut() = runOnUiThread {
            Session.clear(this@SignInActivity)
            WorkdayWidget.refreshAll(this@SignInActivity)
        }
    }

    override fun onDestroy() {
        web.destroy()
        super.onDestroy()
    }
}
