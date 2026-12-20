package de.juliandigitalproducts.allinonemediamanager

import android.Manifest.permission.*
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.os.Build
import android.os.Environment
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.runner.RunWith
import org.junit.Test

@RunWith(AndroidJUnit4::class)
class MediaAccessTest {
  @Test fun reflectsCurrentAndroidGrant() {
    val context = InstrumentationRegistry.getInstrumentation().targetContext
    fun granted(permission: String) = context.checkSelfPermission(permission) == PERMISSION_GRANTED
    val all = Build.VERSION.SDK_INT >= 30 && Environment.isExternalStorageManager()
    val photos = if (Build.VERSION.SDK_INT >= 33) granted(READ_MEDIA_IMAGES) else granted(READ_EXTERNAL_STORAGE)
    val videos = if (Build.VERSION.SDK_INT >= 33) granted(READ_MEDIA_VIDEO) else photos
    val selected = Build.VERSION.SDK_INT >= 34 && granted(READ_MEDIA_VISUAL_USER_SELECTED)
    val actual = MediaAccess.current(context)
    assertEquals(all || photos || videos || selected, actual != MediaAccess.NONE)
    assertEquals(!all && selected && !(photos && videos), actual == MediaAccess.SELECTED)
    val expected = InstrumentationRegistry.getArguments().getString("expectedMediaAccess")
    if (expected != null) assertEquals(expected, actual.name.lowercase())
  }

  @Test fun requestsPermissionsSupportedByThisAndroidVersion() {
    val requested = MediaAccess.request().toSet()
    assertEquals(Build.VERSION.SDK_INT < 30, WRITE_EXTERNAL_STORAGE in requested)
    assertEquals(Build.VERSION.SDK_INT < 33, READ_EXTERNAL_STORAGE in requested)
    if (Build.VERSION.SDK_INT >= 33) {
      assertEquals(true, requested.containsAll(listOf(READ_MEDIA_IMAGES, READ_MEDIA_VIDEO, READ_MEDIA_AUDIO)))
    }
    if (Build.VERSION.SDK_INT >= 34) assertEquals(true, READ_MEDIA_VISUAL_USER_SELECTED in requested)
  }
}
