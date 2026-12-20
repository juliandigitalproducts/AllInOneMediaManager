import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

// versionCode scheme (release 0.1.8 conventions): the basis is bundle.android.versionCode in tauri.conf.json, which
// Tauri writes to tauri.properties (1000008 for 0.1.8: last published 1.0.7 had 1000007; raise it by 1 per release).
// armeabi-v7a APK = basis*10 + 1, arm64-v8a APK = basis*10 + 2, AAB = basis*10 + 3. The arm64 APK has the higher code
// so a 64-bit device that once got the 32-bit APK still updates to the 64-bit one.
val versionCodeBasis = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
val abiVersionCodeOffset = mapOf("armeabi-v7a" to 1, "arm64-v8a" to 2)

android {
    compileSdk = 37
    namespace = "de.juliandigitalproducts.allinonemediamanager"
    defaultConfig {
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        applicationId = "de.juliandigitalproducts.allinonemediamanager"
        minSdk = 26
        targetSdk = 37
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        // The AAB (Google Play) carries basis*10 + 3; the split APKs get their own codes below.
        versionCode = versionCodeBasis * 10 + 3
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
    }
    // One APK per ABI, no universal "all platforms" APK: exactly arm64-v8a and armeabi-v7a (release 0.1.8: no x86 or
    // x86_64 any more). Only the ABIs whose Rust library is built in this run get an APK: `tauri android build
    // --target aarch64` passes -PabiList=arm64-v8a, and a split without its lib/<abi>/ would install but crash on start.
    val supportedAbis = listOf("arm64-v8a", "armeabi-v7a")
    val builtAbis = (findProperty("abiList") as? String)
        ?.split(',')?.map { it.trim() }?.filter { it in supportedAbis }
        ?.takeIf { it.isNotEmpty() } ?: supportedAbis
    // App bundles ignore ABI splits (Google Play splits by itself), and AGP even fails in buildUniversalReleasePreBundle
    // ("Multiple shrunk-resources files found", issuetracker 402800800) when they are on in a bundle build. Tauri runs
    // `--aab` as its own Gradle call (bundleUniversalRelease), so the splits are off exactly there.
    val buildingBundle = gradle.startParameter.taskNames.any {
        it.substringAfterLast(':').startsWith("bundle", ignoreCase = true)
    }
    splits {
        abi {
            isEnable = !buildingBundle
            reset()
            include(*builtAbis.toTypedArray())
            isUniversalApk = false
        }
    }
    // MediaPipe ships x86/x86_64 libraries as well; without them the AAB carries exactly arm64-v8a and armeabi-v7a.
    packaging {
        jniLibs {
            excludes += listOf("lib/x86/**", "lib/x86_64/**")
        }
    }
    // AGP refuses ndk.abiFilters next to ABI splits without a universal APK. The Tauri Rust plugin (buildSrc) sets
    // them on its flavors; the splits above select the ABIs instead. Use `tauri android build --apk --target …`,
    // not `--split-per-abi` (that builds the per-arch flavors, which this project does not publish).
    productFlavors.configureEach { ndk.abiFilters.clear() }
    // Release signing (see docs/SIGNING.md). Either a git-ignored keystore.properties
    // next to this project (storeFile, storePassword, keyAlias, keyPassword) or the
    // environment variables AIOMM_KEYSTORE_FILE, AIOMM_KEYSTORE_PASSWORD, AIOMM_KEY_ALIAS and
    // AIOMM_KEY_PASSWORD (CI). Never commit signing keys or passwords.
    val keystoreProps = Properties().apply {
        val f = rootProject.file("keystore.properties")
        if (f.exists()) f.inputStream().use { load(it) }
        mapOf(
            "storeFile" to "AIOMM_KEYSTORE_FILE",
            "storePassword" to "AIOMM_KEYSTORE_PASSWORD",
            "keyAlias" to "AIOMM_KEY_ALIAS",
            "keyPassword" to "AIOMM_KEY_PASSWORD",
        ).forEach { (key, env) -> System.getenv(env)?.takeIf { it.isNotBlank() }?.let { setProperty(key, it) } }
    }
    signingConfigs {
        if (keystoreProps.containsKey("storeFile")) {
            create("release") {
                storeFile = rootProject.file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }
    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {
                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            signingConfigs.findByName("release")?.let { signingConfig = it }
            optimization {
               enable = true
            }
            proguardFiles(
                *fileTree(".") {
                  include("**/*.pro")
                  exclude("build/**")
                }.files.toTypedArray()
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
    buildFeatures {
        buildConfig = true
    }
}

// Per-ABI versionCode for the split APKs (scheme above). Outputs without an ABI filter keep the AAB code; the splits
// build no universal APK.
androidComponents {
    onVariants { variant ->
        variant.outputs.forEach { output ->
            val abi = output.filters
                .find { it.filterType == com.android.build.api.variant.FilterConfiguration.FilterType.ABI }
                ?.identifier
            if (abi != null) {
                val offset = requireNotNull(abiVersionCodeOffset[abi]) { "No versionCode offset for ABI $abi" }
                output.versionCode.set(versionCodeBasis * 10 + offset)
            }
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    implementation("androidx.webkit:webkit:1.18.0")
    implementation("androidx.appcompat:appcompat:1.8.0")
    implementation("androidx.activity:activity-ktx:1.13.0")
    implementation("com.google.android.material:material:1.14.0")
    implementation("androidx.lifecycle:lifecycle-process:2.11.1")
    // On-device AI (Apache-2.0, © Google): MediaPipe LLM Inference for .task models.
    implementation("com.google.mediapipe:tasks-genai:0.10.35")
    // MPImage / BitmapImageBuilder for the image input of Gemma 3n.
    implementation("com.google.mediapipe:tasks-core:0.10.26.1")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.7.0")
}

apply(from = file("tauri.build.gradle.kts"))
