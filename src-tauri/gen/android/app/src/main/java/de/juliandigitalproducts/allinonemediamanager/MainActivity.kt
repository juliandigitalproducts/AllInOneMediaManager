package de.juliandigitalproducts.allinonemediamanager

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat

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

    /** V5: whether the app can read the user's photos and videos at all (all files access or media read). */
    @JavascriptInterface
    fun hasStorageAccess(): Boolean {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && Environment.isExternalStorageManager()) return true
      val perms = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        listOf(Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VIDEO)
      } else {
        listOf(Manifest.permission.READ_EXTERNAL_STORAGE)
      }
      return perms.any { ContextCompat.checkSelfPermission(this@MainActivity, it) == PackageManager.PERMISSION_GRANTED }
    }

    /** V5 "Open permissions": the all files access page (Android 11+), else the app's settings page. */
    @JavascriptInterface
    fun openStorageSettings() = runOnUiThread {
      val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:$packageName"))
      } else {
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))
      }
      try {
        startActivity(intent)
      } catch (e: Exception) {
        startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
      }
    }

    @JavascriptInterface
    fun requestMediaPermissions() = runOnUiThread {
      val perms = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        arrayOf(Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VIDEO, Manifest.permission.READ_MEDIA_AUDIO)
      } else {
        arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE, Manifest.permission.WRITE_EXTERNAL_STORAGE)
      }
      ActivityCompat.requestPermissions(this@MainActivity, perms, 4711)
    }

    @JavascriptInterface
    fun requestAllFilesAccess() = runOnUiThread {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val intent = Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:$packageName"))
        startActivity(intent)
      } else {
        requestMediaPermissions()
      }
    }
  }
}
