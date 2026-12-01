package de.juliandigitalproducts.allinonemediamanager

/**
 * Pure decisions for a shared MediaPipe model.
 * A reference is used only when the document grants a persistable read and
 * the process holds a live file descriptor. Otherwise the caller copies.
 */
object SharedModelLogic {
  const val MIN_MODEL_BYTES = 1_000_000L

  enum class OpenDecision { REFERENCE, REJECT_TOO_SMALL, COPY }

  fun extensionOk(name: String): Boolean {
    val lower = name.lowercase()
    val ext = when {
      lower.endsWith(".litertlm") -> ".litertlm"
      lower.endsWith(".task") -> ".task"
      else -> return false
    }
    val stem = name.substring(0, name.length - ext.length)
    return stem.isNotEmpty() && !name.startsWith(".")
  }

  fun procFdPath(fd: Int): String {
    require(fd >= 0) { "invalid fd" }
    return "/proc/self/fd/$fd"
  }

  /**
   * `size < 0` means the provider did not report a length. A known length at
   * or below [MIN_MODEL_BYTES] is not a model and must not be copied either.
   */
  fun decide(persistable: Boolean, fd: Int, size: Long): OpenDecision {
    if (persistable && fd >= 0) {
      if (size >= 0 && size <= MIN_MODEL_BYTES) return OpenDecision.REJECT_TOO_SMALL
      return OpenDecision.REFERENCE
    }
    return OpenDecision.COPY
  }
}
