package de.juliandigitalproducts.allinonemediamanager

import org.junit.Assert.assertEquals
import org.junit.Test

class MediaPermissionsTest {
  @Test fun noVisualGrantIsNotEnough() {
    assertEquals(MediaAccess.NONE, MediaAccess.classify(false, false, false))
  }

  @Test fun eitherMediaTypeAllowsReading() {
    assertEquals(MediaAccess.READABLE, MediaAccess.classify(true, false, false))
    assertEquals(MediaAccess.READABLE, MediaAccess.classify(false, true, false))
    assertEquals(MediaAccess.READABLE, MediaAccess.classify(true, true, false))
  }

  @Test fun selectionRemainsLimitedUntilBothTypesAreGranted() {
    assertEquals(MediaAccess.SELECTED, MediaAccess.classify(false, false, true))
    assertEquals(MediaAccess.SELECTED, MediaAccess.classify(true, false, true))
    assertEquals(MediaAccess.SELECTED, MediaAccess.classify(false, true, true))
    assertEquals(MediaAccess.READABLE, MediaAccess.classify(true, true, true))
  }
}
