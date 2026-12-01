# Building All-in-One Media Manager

This text was taken unchanged from the previous README so that the build information is preserved.

Paths and links in the excerpted README text are relative to the repository root, not to `docs/`.

Detailed signing instructions are already in [SIGNING.md](SIGNING.md); Google Play notes are in [GOOGLE-PLAY.md](GOOGLE-PLAY.md).

Signierschlüssel liegen in der internen Schlüsselablage (Einrichtungsassistent, nur Administratoren); die Android-Release-Schlüssel stammen vom Neustart am 12.11.2026 und bleiben gleich; der minisign-Schlüssel ist seit 30.11.2026 neu.

## Building

Prerequisites: Node 20+, Rust stable, platform SDKs.

```bash
npm install
npm run tauri dev            # desktop development
npm run build                # frontend (dist/), needed by the scripts below
./scripts/build-macos.sh     # universal .app + .dmg (ad hoc signed)
LLVM_MINGW=~/llvm-mingw ./scripts/build-windows.sh   # x64 + ARM64 NSIS installers (cross-compiled, unsigned) -> dist-windows/
./scripts/build-android.sh   # one APK per ABI (arm64-v8a, armeabi-v7a) + Play Store AAB – signing: docs/SIGNING.md
./scripts/build-ios.sh --unsigned-ipa   # unsigned IPA for sideloading -> dist-ios/
./scripts/build-linux.sh     # Docker (linux/amd64): .deb + portable .tar.gz -> dist-linux/
```

A release (tag `v<version>`, see `.forgejo/workflows/release.yml`) contains exactly the files in
[`release-plattformen.txt`](../release-plattformen.txt): Android `arm64-v8a` and `armeabi-v7a` APKs, macOS universal
DMG, unsigned iOS IPA, Windows x64 and ARM64 setup, Linux `.deb` and portable `.tar.gz`, plus `SHA256SUMS.txt`.
Pushes to other branches run the same platform jobs as a test build (nothing is published). Notes are in
[CHANGELOG.md](../CHANGELOG.md).

New version: raise it in `package.json` (and `package-lock.json`), `src-tauri/tauri.conf.json` (`version`,
`bundle.android.versionCode` +1, `bundle.iOS.bundleVersion` = the same number), `src-tauri/Cargo.toml` (+ `Cargo.lock`)
and `src-tauri/gen/apple/` (`Info.plist`, `project.yml`), add a `## <version>` section to `CHANGELOG.md`, then push the
tag `v<version>`. The workflow and `cargo test` (`versions_and_android_version_code_agree`) check that all agree.

Tests:

```bash
npm run check                # svelte-check
npm test                     # vitest: i18n, stores, web backend, rename plan, actions
(cd src-tauri && cargo test) # Rust unit tests: hashing, duplicates, EXIF, migrations, rename/undo …
npm run harness              # core harness on a generated temporary media folder (scripts/harness.sh)
npm run build:web && npm run e2e   # browser E2E on a phone viewport in German (e2e/README.md)
```

`npm run dev` alone previews the UI in a browser with a mocked backend.

## Architecture

```
src/                      Svelte 5 + Material Web (M3) UI
  lib/settings/schema.ts  settings registry: global ↔ tool bridge, explanations via i18n
  lib/services/           web-view decoding, contact sheets, faces, real-time renderer
  lib/i18n/*.json         7 languages (completeness enforced by tests)
src-tauri/src/            Rust core
  scan.rs                 incremental indexing, signatures
  media/                  hashing, EXIF, magic bytes, ffmpeg, lossless JPEG stripping
  tools/                  duplicates, persons, intro, montage, maintenance, library, fileops
  ai/                     providers, discovery, keys, routing, prompts, web lookups
  protocol.rs             media:// with HTTP range + CORS for the web view
```

Privacy is enforced in the Rust core (`settings::Permissions`), not just in the UI.
