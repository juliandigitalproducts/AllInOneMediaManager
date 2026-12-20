# End-to-end tests

## Browser (web build)

`e2e/run.mjs` serves `dist-web/` locally and drives Chrome with Playwright on a 412×860 touch viewport in German
(`de-DE`). It checks that every route renders without raw i18n keys or broken icon ligatures and walks through the UX
decisions V1–V6 (tiles/groups, Back/Esc layers, empty states and large batches, rename dialog with undo, manual
categories and persons, the storage permission state via a simulated Android bridge). On 393×851 and 360×640 it walks
through every step of every page tour and checks that the bubble and its buttons are fully on screen and tappable,
that the first-run setup has no horizontal overflow, and that no menu label repeats its AI badge. Test files (520 small JPEGs and
an empty folder) are generated in a temporary folder.

```bash
npm run build:web
PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core CHROME_PATH=/usr/bin/google-chrome npm run e2e
E2E_SHOTS=/tmp/aiomm-shots npm run e2e   # also write screenshots
E2E_SKIP_FACES=1 npm run e2e             # skip the slower face detection checks with bundled models
E2E_ONLY=flows npm run e2e               # routes, file workflows, people and permissions
E2E_ONLY=legal npm run e2e               # About, imprint, privacy and licences at 375, 768, 1280 and 1920 px
E2E_ONLY=legal E2E_LOCALE=en-US E2E_DARK=1 E2E_REDUCED=1 npm run e2e
E2E_ONLY=tours npm run e2e               # only the tour checks: every step on 393×851 and 360×640
```

For the static pages, E2E_BROWSER accepts chromium (default), firefox or webkit with the corresponding Playwright browser installed.
E2E_DIST selects a separate web build. The static checks follow the About buttons, verify content, expand the licence text with Enter and check for overflow.

Exit code 0 = all checks passed; failures and page errors are listed and give exit code 1.

## Android (emulator or device)

Not automated; run by hand on an arm64 emulator (Apple Silicon) or a device:

```bash
# A signed release (./scripts/build-android.sh, docs/SIGNING.md) or a debug build; unsigned APKs do not install.
npm run tauri android build -- --debug --apk --target aarch64
APK=$(ls src-tauri/gen/android/app/build/outputs/apk/universal/debug/*arm64-v8a*.apk | head -1)
adb install -r "$APK"
PKG=de.juliandigitalproducts.allinonemediamanager

# Test media
adb shell mkdir -p /sdcard/Pictures/AIOMM
adb push ./some-test-photos/. /sdcard/Pictures/AIOMM/

# V5: no storage access -> permission state, "Berechtigungen öffnen", auto re-check on return
adb shell pm clear $PKG
adb shell appops set $PKG MANAGE_EXTERNAL_STORAGE deny
adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1
adb shell appops set $PKG MANAGE_EXTERNAL_STORAGE allow   # then switch back to the app: the content must appear

# V2: system Back closes layers in order (picker -> detail -> selection -> page), exits only on the start page
adb shell input keyevent KEYCODE_BACK

# Logs and screenshots
adb logcat -s RustStdoutStderr:V chromium:V
adb exec-out screencap -p > shot.png
```
