package tv.iceback.app

import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.Context
import android.os.Environment
import android.webkit.DownloadListener
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.widget.Toast
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.Manifest
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.net.Uri
import android.webkit.CookieManager

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private val appHost = Uri.parse(BuildConfig.WEB_APP_URL).host
    private val authHost = "ep-morning-dew-bjhw24ov.neonauth.c-3.eu-west-2.aws.neon.tech"
    private var pendingDownload: Triple<String, String, String>? = null
    private val oauthHosts = setOf("accounts.google.com", "google.com", "github.com", "githubusercontent.com", "googleusercontent.com")

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val isTv = packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
        if (isTv) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            window.decorView.systemUiVisibility = (
                View.SYSTEM_UI_FLAG_FULLSCREEN
                    or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            )
        }

        webView = WebView(this).apply {
            CookieManager.getInstance().setAcceptCookie(true)
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
            isFocusable = true
            isFocusableInTouchMode = true
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
            webChromeClient = WebChromeClient()
            addJavascriptInterface(NativeDownloads(), "ICEBACK")
            setDownloadListener(DownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
                queueMediaDownload(url, contentDisposition, mimeType, userAgent)
            })
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val uri = request?.url ?: return false
                    if (uri.scheme == "https" && (uri.host == appHost || uri.host == authHost || oauthHosts.contains(uri.host))) return false
                    if (uri.scheme == "https" && (uri.host == "wa.me" || uri.host == "api.whatsapp.com")) {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                        return true
                    }
                    return true
                }
            }
        }
        setContentView(webView)
        webView.requestFocus(View.FOCUS_DOWN)
        if (savedInstanceState == null) webView.loadUrl(BuildConfig.WEB_APP_URL)
        else webView.restoreState(savedInstanceState)
    }


    private inner class NativeDownloads {
        @JavascriptInterface
        fun isNativeApp(): Boolean = true

        @JavascriptInterface
        fun automaticGallerySavingEnabled(): Boolean = true

        @JavascriptInterface
        fun downloadMedia(url: String, fileName: String, mimeType: String) {
            runOnUiThread { queueMediaDownload(url, fileName, mimeType, null) }
        }
    }

    private fun queueMediaDownload(rawUrl: String, suggestedName: String?, mimeType: String?, userAgent: String?) {
        try {
            val uri = Uri.parse(rawUrl)
            val host = uri.host?.lowercase().orEmpty()
            if (uri.scheme != "https" || !(host == "archive.org" || host.endsWith(".archive.org"))) {
                Toast.makeText(this, "This provider does not offer an ICEBACK direct download. Open its official source.", Toast.LENGTH_LONG).show()
                return
            }
            val mime = (mimeType?.takeIf { it.isNotBlank() } ?: android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(
                android.webkit.MimeTypeMap.getFileExtensionFromUrl(uri.toString())
            ) ?: "application/octet-stream").substringBefore(';')
            val name = URLUtil.guessFileName(uri.toString(), suggestedName, mime)
                .replace(Regex("[^A-Za-z0-9._ -]"), "_").take(120).ifBlank { "iceback-media" }
            val folder = when {
                mime.startsWith("video/") -> Environment.DIRECTORY_MOVIES + "/ICEBACK MEDIA"
                mime.startsWith("image/") -> Environment.DIRECTORY_PICTURES + "/ICEBACK MEDIA"
                mime.startsWith("audio/") -> Environment.DIRECTORY_MUSIC + "/ICEBACK MEDIA"
                else -> Environment.DIRECTORY_DOWNLOADS + "/ICEBACK MEDIA"
            }
            if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P &&
                checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                pendingDownload = Triple(uri.toString(), name, mime)
                requestPermissions(arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE), 4102)
                return
            }
            val request = DownloadManager.Request(uri)
                .setTitle(name)
                .setDescription("Saving to $folder")
                .setMimeType(mime)
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setAllowedOverMetered(true)
                .setAllowedOverRoaming(false)
                .setDestinationInExternalPublicDir(folder, name)
            if (!userAgent.isNullOrBlank()) request.addRequestHeader("User-Agent", userAgent)
            val cookie = android.webkit.CookieManager.getInstance().getCookie(uri.toString())
            if (!cookie.isNullOrBlank()) request.addRequestHeader("Cookie", cookie)
            val manager = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            manager.enqueue(request)
            Toast.makeText(this, "Download started. ICEBACK will save supported media automatically to $folder", Toast.LENGTH_LONG).show()
        } catch (error: Exception) {
            Toast.makeText(this, "Could not start download: " + (error.message ?: "unknown error"), Toast.LENGTH_LONG).show()
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 4102) {
            val pending = pendingDownload
            pendingDownload = null
            if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED && pending != null) {
                queueMediaDownload(pending.first, pending.second, pending.third, null)
            } else {
                Toast.makeText(this, "Storage permission is needed to save this file.", Toast.LENGTH_LONG).show()
            }
        }
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (this::webView.isInitialized) {
            when (event.keyCode) {
                KeyEvent.KEYCODE_DPAD_UP,
                KeyEvent.KEYCODE_DPAD_DOWN,
                KeyEvent.KEYCODE_DPAD_LEFT,
                KeyEvent.KEYCODE_DPAD_RIGHT,
                KeyEvent.KEYCODE_DPAD_CENTER,
                KeyEvent.KEYCODE_ENTER,
                KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
                KeyEvent.KEYCODE_MEDIA_PLAY,
                KeyEvent.KEYCODE_MEDIA_PAUSE -> {
                    if (webView.dispatchKeyEvent(event)) return true
                }
            }
        }
        return super.dispatchKeyEvent(event)
    }

    override fun onBackPressed() {
        if (this::webView.isInitialized && webView.canGoBack()) webView.goBack()
        else super.onBackPressed()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        if (this::webView.isInitialized) webView.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    override fun onDestroy() {
        if (this::webView.isInitialized) webView.destroy()
        super.onDestroy()
    }
}
