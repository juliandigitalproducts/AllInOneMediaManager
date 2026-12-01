package de.juliandigitalproducts.allinonemediamanager

import android.app.Activity
import android.app.ActivityManager
import android.content.Intent
import android.graphics.BitmapFactory
import android.util.Base64
import androidx.activity.result.ActivityResult
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.genai.llminference.GraphOptions
import com.google.mediapipe.tasks.genai.llminference.LlmInference
import com.google.mediapipe.tasks.genai.llminference.LlmInferenceSession
import java.io.File
import java.util.concurrent.Executors

@InvokeArg
class GenerateArgs {
  lateinit var modelPath: String
  /** File name used for the chat template. The path may be `/proc/self/fd/<fd>`. */
  var modelName: String = ""
  var system: String = ""
  var user: String = ""
  /** Base64 JPEGs; only used with vision models (Gemma 3n). */
  var images: Array<String> = emptyArray()
  var maxTokens: Int = 512
}

@InvokeArg
class UriArgs {
  var uri: String = ""
}

/**
 * On-device AI with Google MediaPipe LLM Inference (.task models such as
 * Qwen 2.5, Gemma 3 and – with images – Gemma 3n). Called from Rust
 * (`ai::ondevice`); nothing leaves the phone.
 */
@TauriPlugin
class OnDeviceAiPlugin(private val activity: Activity) : Plugin(activity) {
  // One model at a time, one request at a time: models need several GB of RAM.
  private val worker = Executors.newSingleThreadExecutor()
  private var engine: LlmInference? = null
  private var loaded: Pair<String, Boolean>? = null

  @Command
  fun generate(invoke: Invoke) {
    val args = invoke.parseArgs(GenerateArgs::class.java)
    worker.execute {
      try {
        invoke.resolve(JSObject().put("text", run(args)))
      } catch (e: Throwable) {
        invoke.reject(e.message ?: e.toString())
      }
    }
  }

  @Command
  fun release(invoke: Invoke) {
    worker.execute {
      close()
      invoke.resolve()
    }
  }

  @Command
  fun memory(invoke: Invoke) {
    val mi = ActivityManager.MemoryInfo()
    activity.getSystemService(ActivityManager::class.java).getMemoryInfo(mi)
    invoke.resolve(JSObject().put("totalGb", mi.totalMem / 1073741824.0).put("availGb", mi.availMem / 1073741824.0))
  }

  /**
   * System document picker. The callback keeps a persistable read grant and,
   * when that yields a file descriptor, leaves it open. It does not request
   * all-files access and it does not delete the chosen document.
   */
  @Command
  fun pickShare(invoke: Invoke) {
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
      addCategory(Intent.CATEGORY_OPENABLE)
      type = "*/*"
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
    }
    startActivityForResult(invoke, intent, "onSharePicked")
  }

  @ActivityCallback
  fun onSharePicked(invoke: Invoke, result: ActivityResult) {
    val uri = result.data?.data
    if (result.resultCode != Activity.RESULT_OK || uri == null) {
      invoke.reject("Cancelled")
      return
    }
    worker.execute {
      try {
        invoke.resolve(SharedModelAccess.openOrCopy(activity, uri))
      } catch (e: Throwable) {
        invoke.reject(e.message ?: e.toString())
      }
    }
  }

  @Command
  fun openFd(invoke: Invoke) {
    val args = invoke.parseArgs(UriArgs::class.java)
    worker.execute {
      try {
        invoke.resolve(SharedModelAccess.reopen(activity, args.uri))
      } catch (e: Throwable) {
        invoke.reject(e.message ?: e.toString())
      }
    }
  }

  @Command
  fun releaseRef(invoke: Invoke) {
    val args = invoke.parseArgs(UriArgs::class.java)
    worker.execute {
      try {
        SharedModelAccess.release(activity, args.uri)
        invoke.resolve()
      } catch (e: Throwable) {
        invoke.reject(e.message ?: e.toString())
      }
    }
  }

  private fun close() {
    engine?.close()
    engine = null
    loaded = null
  }

  private fun label(a: GenerateArgs) = if (a.modelName.isNotBlank()) a.modelName else a.modelPath

  private fun run(a: GenerateArgs): String {
    require(File(a.modelPath).exists()) { "Model file not found: ${a.modelPath}. Choose the file again." }
    val template = templateFor(label(a))
    val vision = a.images.isNotEmpty()
    if (vision && !supportsImages(label(a))) throw IllegalArgumentException("This on-device model cannot read images – choose Gemma 3n for image analysis")
    if (engine == null || loaded != a.modelPath to vision) {
      close()
      val b = LlmInference.LlmInferenceOptions.builder()
        .setModelPath(a.modelPath)
        .setMaxTokens(maxOf(1024, a.maxTokens + if (vision) 1024 else 768))
      if (vision) b.setMaxNumImages(1)
      engine = LlmInference.createFromOptions(activity.applicationContext, b.build())
      loaded = a.modelPath to vision
    }
    val (head, tail) = turns(template, a.system, a.user)
    // A session per request: low temperature for stable JSON answers (the engine default is 0.8).
    val ob = LlmInferenceSession.LlmInferenceSessionOptions.builder().setTopK(10).setTemperature(0.1f)
    if (vision) ob.setGraphOptions(GraphOptions.builder().setEnableVisionModality(true).build())
    val opts = ob.build()
    LlmInferenceSession.createFromOptions(engine, opts).use { s ->
      s.addQueryChunk(head)
      for (b64 in a.images.take(1)) {
        val bytes = Base64.decode(b64, Base64.DEFAULT)
        val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: throw IllegalArgumentException("Image could not be decoded")
        s.addImage(BitmapImageBuilder(bmp).build())
      }
      s.addQueryChunk(tail)
      return s.generateResponse()
    }
  }

  private fun supportsImages(path: String) = "gemma-3n" in path.lowercase() || "gemma3n" in path.lowercase()

  private fun templateFor(path: String): String {
    val n = path.lowercase()
    return when {
      "deepseek" in n -> "deepseek"
      "gemma" in n -> "gemma"
      "llama" in n -> "llama"
      "phi" in n -> "phi"
      else -> "qwen"
    }
  }

  /** Chat template split around the place where images go (end of the user turn). */
  private fun turns(template: String, system: String, user: String): Pair<String, String> = when (template) {
    "gemma" -> "<start_of_turn>user\n$system\n\n$user" to "<end_of_turn>\n<start_of_turn>model\n"
    "llama" -> "<|begin_of_text|><|start_header_id|>system<|end_header_id|>\n\n$system<|eot_id|><|start_header_id|>user<|end_header_id|>\n\n$user" to "<|eot_id|><|start_header_id|>assistant<|end_header_id|>\n\n"
    "phi" -> "<|system|>\n$system<|end|>\n<|user|>\n$user" to "<|end|>\n<|assistant|>\n"
    "deepseek" -> "<｜begin▁of▁sentence｜>$system<｜User｜>$user" to "<｜Assistant｜>"
    else -> "<|im_start|>system\n$system<|im_end|>\n<|im_start|>user\n$user" to "<|im_end|>\n<|im_start|>assistant\n"
  }
}
