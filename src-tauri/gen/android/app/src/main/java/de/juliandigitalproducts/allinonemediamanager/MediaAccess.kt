package de.juliandigitalproducts.allinonemediamanager

import android.Manifest.permission.*
import android.content.Context
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.os.Environment
import android.os.Build.VERSION.SDK_INT
import android.os.Build.VERSION_CODES.*

internal enum class MediaAccess {
  NONE, SELECTED, READABLE;

  companion object {
    fun request(): Array<String> = when {
      SDK_INT >= UPSIDE_DOWN_CAKE -> arrayOf(READ_MEDIA_IMAGES, READ_MEDIA_VIDEO, READ_MEDIA_AUDIO, READ_MEDIA_VISUAL_USER_SELECTED)
      SDK_INT >= TIRAMISU -> arrayOf(READ_MEDIA_IMAGES, READ_MEDIA_VIDEO, READ_MEDIA_AUDIO)
      SDK_INT >= R -> arrayOf(READ_EXTERNAL_STORAGE)
      else -> arrayOf(READ_EXTERNAL_STORAGE, WRITE_EXTERNAL_STORAGE)
    }

    fun current(context: Context): MediaAccess {
      if (SDK_INT >= R && Environment.isExternalStorageManager()) return READABLE
      fun granted(permission: String) = context.checkSelfPermission(permission) == PERMISSION_GRANTED
      if (SDK_INT < TIRAMISU) return if (granted(READ_EXTERNAL_STORAGE)) READABLE else NONE
      return classify(
        photos = granted(READ_MEDIA_IMAGES),
        videos = granted(READ_MEDIA_VIDEO),
        selected = SDK_INT >= UPSIDE_DOWN_CAKE && granted(READ_MEDIA_VISUAL_USER_SELECTED),
      )
    }

    fun classify(photos: Boolean, videos: Boolean, selected: Boolean): MediaAccess = when {
      photos && videos -> READABLE
      selected -> SELECTED
      photos || videos -> READABLE
      else -> NONE
    }
  }
}
