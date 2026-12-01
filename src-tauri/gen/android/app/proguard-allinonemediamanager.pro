# Keep the JavaScript bridge methods (called reflectively by the WebView).
-keepclassmembers class de.juliandigitalproducts.allinonemediamanager.MainActivity$StorageBridge {
    @android.webkit.JavascriptInterface <methods>;
}

# MediaPipe LLM Inference: native code calls back into these classes and the protobuf options.
-keep class com.google.mediapipe.** { *; }
-keep class com.google.protobuf.** { *; }
-dontwarn com.google.mediapipe.**
-dontwarn com.google.protobuf.**
