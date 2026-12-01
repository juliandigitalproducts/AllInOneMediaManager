package de.juliandigitalproducts.allinonemediamanager

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SharedModelLogicTest {
  @Test
  fun fdPathUsesProcSelf() {
    assertEquals("/proc/self/fd/7", SharedModelLogic.procFdPath(7))
  }

  @Test
  fun negativeFdIsRejected() {
    try {
      SharedModelLogic.procFdPath(-1)
      throw AssertionError("expected failure")
    } catch (e: IllegalArgumentException) {
      assertTrue(e.message!!.contains("invalid"))
    }
  }

  @Test
  fun referenceNeedsAPersistableOpenDescriptor() {
    assertEquals(SharedModelLogic.OpenDecision.REFERENCE, SharedModelLogic.decide(true, 3, -1))
    assertEquals(SharedModelLogic.OpenDecision.REFERENCE, SharedModelLogic.decide(true, 3, SharedModelLogic.MIN_MODEL_BYTES + 1))
    assertEquals(SharedModelLogic.OpenDecision.REJECT_TOO_SMALL, SharedModelLogic.decide(true, 3, SharedModelLogic.MIN_MODEL_BYTES))
    assertEquals(SharedModelLogic.OpenDecision.COPY, SharedModelLogic.decide(false, 3, -1))
    assertEquals(SharedModelLogic.OpenDecision.COPY, SharedModelLogic.decide(true, -1, -1))
  }

  @Test
  fun onlyTaskFilesAreShared() {
    assertTrue(SharedModelLogic.extensionOk("Gemma-3n.TASK"))
    assertTrue(SharedModelLogic.extensionOk("m.litertlm"))
    assertFalse(SharedModelLogic.extensionOk("m.onnx"))
    assertFalse(SharedModelLogic.extensionOk(".task"))
    assertFalse(SharedModelLogic.extensionOk("task"))
  }
}
