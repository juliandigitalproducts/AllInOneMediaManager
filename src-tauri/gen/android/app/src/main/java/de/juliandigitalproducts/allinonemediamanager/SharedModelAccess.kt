package de.juliandigitalproducts.allinonemediamanager

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import androidx.core.net.toUri
import app.tauri.plugin.JSObject
import java.io.File
import java.util.concurrent.ConcurrentHashMap

/**
 * Opens a model the user picked with [Intent.ACTION_OPEN_DOCUMENT].
 *
 * The durable reference is the content URI, after
 * [android.content.ContentResolver.takePersistableUriPermission]. While the
 * reference is in use, a [ParcelFileDescriptor] stays open and MediaPipe is
 * given `/proc/self/fd/<fd>`. This object never deletes the user's file.
 *
 * On a device, confirm that MediaPipe can mmap that path. Some providers
 * (cloud documents, virtual downloads) do not expose a seekable descriptor;
 * those fall back to a copy in the app cache, which Rust then imports.
 */
object SharedModelAccess {
  private val fds = ConcurrentHashMap<String, ParcelFileDescriptor>()

  fun openOrCopy(activity: Activity, uri: Uri): JSObject {
    var persistable = false
    try {
      activity.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
      persistable = true
    } catch (_: SecurityException) {
      persistable = false
    }
    val name = displayName(activity, uri)
    if (!SharedModelLogic.extensionOk(name)) {
      throw IllegalArgumentException("Only .task and .litertlm model files can be added")
    }
    val pfd = try {
      activity.contentResolver.openFileDescriptor(uri, "r")
    } catch (_: Exception) {
      null
    }
    val fd = pfd?.fd ?: -1
    val size = pfd?.statSize ?: -1L
    return when (SharedModelLogic.decide(persistable, fd, size)) {
      SharedModelLogic.OpenDecision.REFERENCE -> {
        hold(uri.toString(), pfd!!)
        obj(
          "mode" to "reference",
          "name" to name,
          "path" to SharedModelLogic.procFdPath(fd),
          "uri" to uri.toString(),
          "size" to (if (size < 0) 0L else size),
        )
      }
      SharedModelLogic.OpenDecision.REJECT_TOO_SMALL -> {
        pfd?.close()
        throw IllegalArgumentException("Model file is too small to be a MediaPipe model")
      }
      SharedModelLogic.OpenDecision.COPY -> {
        pfd?.close()
        val copied = copyToCache(activity, uri, name)
        obj(
          "mode" to "import",
          "name" to name,
          "source" to copied.absolutePath,
          "size" to copied.length(),
        )
      }
    }
  }

  /** Reopens a stored URI and keeps the descriptor open. Does not copy or delete. */
  fun reopen(activity: Activity, uriString: String): JSObject {
    if (uriString.isBlank()) throw IllegalArgumentException("Choose a model file.")
    val existing = fds[uriString]
    if (existing != null && existing.fd >= 0 && existing.fileDescriptor.valid()) {
      return obj(
        "path" to SharedModelLogic.procFdPath(existing.fd),
        "name" to displayName(activity, uriString.toUri()),
        "size" to existing.statSize.coerceAtLeast(0),
      )
    }
    val uri = uriString.toUri()
    val pfd = activity.contentResolver.openFileDescriptor(uri, "r")
      ?: throw IllegalStateException("Model file not found. Choose the file again.")
    if (pfd.fd < 0) {
      pfd.close()
      throw IllegalStateException("Model file not found. Choose the file again.")
    }
    hold(uriString, pfd)
    return obj(
      "path" to SharedModelLogic.procFdPath(pfd.fd),
      "name" to displayName(activity, uri),
      "size" to pfd.statSize.coerceAtLeast(0),
    )
  }

  private fun obj(vararg pairs: Pair<String, Any>): JSObject {
    val out = JSObject()
    for ((key, value) in pairs) out.put(key, value)
    return out
  }

  /** Closes the descriptor and releases the grant. The document stays where it is. */
  fun release(activity: Activity, uriString: String) {
    fds.remove(uriString)?.close()
    if (uriString.isBlank()) return
    try {
      activity.contentResolver.releasePersistableUriPermission(uriString.toUri(), Intent.FLAG_GRANT_READ_URI_PERMISSION)
    } catch (_: SecurityException) {
      // The grant was already gone. The file is untouched.
    }
  }

  private fun hold(uri: String, pfd: ParcelFileDescriptor) {
    fds.put(uri, pfd)?.let { previous ->
      if (previous !== pfd) previous.close()
    }
  }

  private fun displayName(activity: Activity, uri: Uri): String {
    try {
      activity.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
        if (cursor.moveToFirst()) {
          val index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
          if (index >= 0) {
            val value = cursor.getString(index)
            if (!value.isNullOrBlank()) return value
          }
        }
      }
    } catch (_: Exception) {
      // Fall through to the last path segment.
    }
    return uri.lastPathSegment ?: "model.task"
  }

  private fun copyToCache(activity: Activity, uri: Uri, name: String): File {
    val dir = File(activity.cacheDir, "model-import")
    if (!dir.isDirectory && !dir.mkdirs()) throw IllegalStateException("Model file could not be copied.")
    val dest = File(dir, cacheName(name))
    try {
      activity.contentResolver.openInputStream(uri).use { input ->
        val stream = input ?: throw IllegalStateException("Model file could not be copied.")
        dest.outputStream().use { output -> stream.copyTo(output) }
      }
    } catch (e: Exception) {
      dest.delete()
      if (e is IllegalStateException) throw e
      throw IllegalStateException("Model file could not be copied.")
    }
    return dest
  }

  private fun cacheName(name: String): String {
    val base = name.substringAfterLast('/').substringAfterLast('\\')
    val cleaned = base.map { c ->
      if (c.isLetterOrDigit() || c == '-' || c == '_' || c == '.') c else '_'
    }.joinToString("")
    return cleaned.ifBlank { "model.task" }
  }
}
