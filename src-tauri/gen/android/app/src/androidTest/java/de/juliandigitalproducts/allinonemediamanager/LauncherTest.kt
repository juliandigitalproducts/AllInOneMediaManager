package de.juliandigitalproducts.allinonemediamanager

import android.graphics.Canvas
import androidx.core.graphics.createBitmap
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class LauncherTest {
  private val context = InstrumentationRegistry.getInstrumentation().targetContext

  @Test fun tvLauncherHasWideBannerWithVisibleLogoAndTitle() {
    val manager = context.packageManager
    val intent = checkNotNull(manager.getLeanbackLaunchIntentForPackage(context.packageName))
    assertEquals(MainActivity::class.java.name, intent.component?.className)
    val banner = checkNotNull(manager.getApplicationBanner(context.packageName))
    assertTrue(banner.intrinsicWidth > 0)
    assertTrue(kotlin.math.abs(banner.intrinsicWidth * 9 - banner.intrinsicHeight * 16) <= 16)
    val bitmap = createBitmap(320, 180)
    banner.setBounds(0, 0, bitmap.width, bitmap.height)
    banner.draw(Canvas(bitmap))
    for (area in listOf(16..111, 128..299)) {
      // The background is a horizontal gradient. Foreground details change colour vertically.
      assertTrue(area.any { x -> (10..170).any { y -> bitmap.getPixel(x, y) != bitmap.getPixel(x, 0) } })
    }
  }

  @Test fun phoneLauncherLoadsAdaptiveIcon() {
    val icon = context.packageManager.getApplicationIcon(context.packageName)
    assertTrue(icon is android.graphics.drawable.AdaptiveIconDrawable)
    assertNotEquals(0, context.applicationInfo.icon)
  }
}
