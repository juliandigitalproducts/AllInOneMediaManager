package de.juliandigitalproducts.allinonemediamanager

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.app.ActivityCompat
import androidx.core.net.toUri

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }

  /**
   * Exposes exactly two user-triggered permission requests to the UI
   * ("Permissions & data" page). Nothing is requested automatically.
   */
  override fun onWebViewCreate(webView: WebView) {
    webView.addJavascriptInterface(StorageBridge(), "AllInOneMediaManagerAndroid")
    // Added after the generated callback, so it is asked first.
    onBackPressedDispatcher.addCallback(this, BackToWebView(webView))
  }

  /**
   * Back goes to the app's own back stack (window.__aiommBack): it closes the topmost dialog, menu or file
   * browser, else goes to the previous page. On the overview the app moves to the background like any other
   * Android app – no "really exit?", and running jobs are not cancelled.
   */
  inner class BackToWebView(private val webView: WebView) : OnBackPressedCallback(true) {
    override fun handleOnBackPressed() {
      webView.evaluateJavascript("(window.__aiommBack ? window.__aiommBack() : 'none')") { result ->
        when (result?.trim('"')) {
          "layer", "page" -> Unit
          "exit" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) moveTaskToBack(true) else finish()
          else -> {
            // UI not ready yet: the default handling (web view history, then the system).
            isEnabled = false
            onBackPressedDispatcher.onBackPressed()
            isEnabled = true
          }
        }
      }
    }
  }

  inner class StorageBridge {
    @JavascriptInterface
    fun hasAllFilesAccess(): Boolean =
      Build.VERSION.SDK_INT < Build.VERSION_CODES.R || Environment.isExternalStorageManager()

    @JavascriptInterface
    fun hasStorageAccess() = MediaAccess.current(context = this@MainActivity) != MediaAccess.NONE

    @JavascriptInterface
    fun hasSelectedMediaAccess() = MediaAccess.current(context = this@MainActivity) == MediaAccess.SELECTED

    /** V5 "Open permissions": the all files access page (Android 11+), else the app's settings page. */
    @JavascriptInterface
    fun openStorageSettings() = runOnUiThread {
      val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, "package:$packageName".toUri())
      } else {
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, "package:$packageName".toUri())
      }
      try {
        startActivity(intent)
      } catch (e: Exception) {
        startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, "package:$packageName".toUri()))
      }
    }

    @JavascriptInterface
    fun requestMediaPermissions() = runOnUiThread {
      ActivityCompat.requestPermissions(this@MainActivity, MediaAccess.request(), 4711)
    }

    @JavascriptInterface
    fun requestAllFilesAccess() {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) openStorageSettings() else requestMediaPermissions()
    }
  }
}
