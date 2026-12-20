# All-in-One Media Manager

<img width="100" alt="AIOMM logo" src="docs/logo.png" />

Open-source, privacy-first media manager for photos and videos – with an on-device **AI studio**.

AIOMM is for anyone who wants to tidy up a photo and video collection without giving up control over it.
It finds duplicate photos and videos (even re-encoded ones), sorts media with **local or remote AI**,
recognises people on-device, cuts intros, builds montages from a text prompt, repairs files – and
removes backgrounds, upscales photos, turns images into videos, edits photos with words and picks the
best video thumbnail.

- **Private by default** – every permission starts switched off.
- **Everywhere** – Android, macOS universal (Apple Silicon + Intel), Windows x64 and Windows ARM64, Linux, iOS (sideloading), plus a browser version.
- **7 languages** – de, en, es, fr, pt, zh, ar (incl. RTL).

**Website:** [allinonemediamanager.de](https://allinonemediamanager.de/) – downloads, the browser version and documentation.

## Downloads

The newest installers are always at [Releases → latest](https://git.juliandigitalproducts.de/jdaniels/AllInOneMediaManager/releases/latest):

- **Android** `.apk` per architecture: `arm64-v8a` (almost all current phones) and `armeabi-v7a` (old 32-bit ARM devices). There is no universal APK. File names carry the ABI and the version, e.g. `AIOMM-Android-arm64-v8a-0.1.8.apk`.
- **macOS** universal `.dmg` (Apple Silicon + Intel), ad hoc signed (not notarized)
- **Windows** x64 and ARM64 setup `.exe` (not code-signed)
- **Linux** x86_64 `.deb` and a portable `.tar.gz`
- **iOS** unsigned `.ipa` for sideloading (AltStore, Sideloadly … sign it while installing)
- `SHA256SUMS.txt` with the checksums of all files

Source code: [git.juliandigitalproducts.de/jdaniels/AllInOneMediaManager](https://git.juliandigitalproducts.de/jdaniels/AllInOneMediaManager)

## Screenshots

**Desktop — dark mode** (home, AI upscaler with live tile preview, background removal with before/after, AI image editor)

<img width="1832" alt="AIOMM desktop in dark mode" src="docs/screenshots/aiomm-desktop-dark.png" />

**Desktop — light mode** (AI studio, upscaler, background removal, local-model advisor)

<img width="1832" alt="AIOMM desktop in light mode" src="docs/screenshots/aiomm-desktop-light.png" />

**Mobile — dark mode**

<img width="1832" alt="AIOMM on a phone in dark mode" src="docs/screenshots/aiomm-mobile-dark.png" />

**Mobile — light mode**

<img width="1832" alt="AIOMM on a phone in light mode" src="docs/screenshots/aiomm-mobile-light.png" />

Screenshot photos: NASA, public domain.

## Features

| Tool | How it works |
|---|---|
| Duplicates | BLAKE3 for byte-identical files; perceptual hashes (pHash/dHash/aHash, 64/256 bit, rotation-invariant option) for images; frame-signature matching with duration/size tolerances for videos; optional AI verification of borderline pairs |
| Sort media | Vision model describes each item (videos as **one** contact sheet), text model proposes a taxonomy with adjustable granularity and assigns categories by index (token-lean); folder templates like `{category}/{year}` |
| People | Face detection + 128-d descriptors on-device (face-api), centroid clustering, naming, merging; optional **names from speech** (Whisper-compatible STT + heuristics/LLM) linked to the face visible at that moment |
| Intro cutter | Dense per-second fingerprints; longest common run across a series; lossless or frame-exact cut; legal notice + rights confirmation |
| Auto montage | Prompt → keywords → local ranking → AI picks/orders clips → ffmpeg render (or real-time renderer on mobile) |
| File care | Decode test, magic-byte type check, truncated JPEGs, video stream errors, date repair (EXIF/mtime), GPS report, XMP sidecars |
| Remove background | U²-Net on-device (ONNX Runtime Web, WebGPU/WASM), optional mirrored double-check, soft edge, transparent/colour/blurred background; or ComfyUI, Replicate, fal.ai |
| AI upscaler | Real-ESRGAN ×2–×4 on-device in overlapping tiles with live preview, or classic, ComfyUI, Replicate, fal.ai |
| Image to video | Real-time Ken Burns camera move locally, or generative video (Stable Video Diffusion via ComfyUI, Replicate, fal.ai) |
| AI image editor | Edit with words using the AI of your choice (ComfyUI, OpenAI Images, Replicate, fal.ai), on-device quick actions, classic adjustments, undo, before/after |
| Video thumbnail | Rates candidate frames (sharpness, exposure, contrast, faces) or lets a vision model choose; saves JPG and optionally embeds the cover |
| More | Blurry/dark photo finder, batch rename, lossless metadata/GPS stripping, storage analysis, searchable library, undo journal |

### AI modes

* **Local AI** – Ollama, LM Studio (GGUF/MLX), MLX servers (`mlx_lm`, `mlx-vlm`), llama.cpp, vLLM, LocalAI, Jan, KoboldCpp, GPT4All, whisper.cpp. **Auto-discovery** probes typical ports on the device and – with permission – the LAN. A server on another port can be added by host, port and protocol; “Check connection” uses the same probe and the same reach permissions.
* **Simple mode** – one switch on the home screen and in AI settings. After a confirmation it applies the balanced profile, the simple preset of every studio tool and clears per-tool overrides. You pick the model; roles follow from where each connection runs. Editing a setting by hand turns simple mode off.
* **Remote AI** – your own subscription/API key: OpenAI, Anthropic, Google Gemini, Mistral, OpenRouter, Groq, Azure or any OpenAI-compatible endpoint. Keys live in the OS keychain on macOS, Windows and iOS; on Android and Linux they are stored in All-in-One Media Manager's private app folder (readable only by All-in-One Media Manager, excluded from Android backups). In the web version they stay in this browser only.
* **Double-Power** – local model does per-image vision, remote model only gets compact text for reasoning; configurable escalation. With lots of VRAM or two GPUs, **two local AIs** can share the work (least-busy routing, parallel requests, fallback).
* **AI on the phone** – in the Android app, models run directly on the device with Google MediaPipe (Qwen 2.5, Phi-4 mini, Gemma 3; Gemma 3n also reads images). Download a listed model or copy a local `.task` / `.litertlm` file into app storage. Image analysis still depends on a Gemma 3n file name. No server needed.

### Fast, careful, transparent

**UltraFast** – every tool where it makes sense has an algorithmic fast path with a recommended default: e.g. a coarse face pre-check so only photos with faces get the full model, one AI description per group of near-identical photos, banded duplicate search for huge libraries, model-free background removal and upscaling.

**Check before saving** – results of the tools that create files (background removal, upscaler, image to video, editor, montage, intro cut, thumbnails) are shown first with *Keep* / *Discard*; nothing is written before you decide (can be switched off).

**Three settings modes** – every AI-studio tool has **Simple** (four quality levels from fast to maximum), **Advanced** (every value) and **Custom** (own model, model id, ComfyUI workflow, raw parameters). A model advisor recommends local models for your RAM with 5-star ratings for speed and quality and installs them via Ollama.

**Token efficiency** – downscaled images, contact sheets, batching, index-based answers, compact JSON, content-addressed cache, per-job budgets and estimates before every run. Every request is written to a **transparent transfer log** with a redacted payload.

## Building from source

Building, tests, CI and signing are covered in [docs/BUILD.md](docs/BUILD.md).

## Support the project

AIOMM is free. If it saves you time, you can support the development – purely voluntary, it unlocks nothing.

<a href="https://www.paypal.com/donate/?hosted_button_id=YHEH2ZKAV4E9Y"><img alt="Donate with PayPal" src="https://img.shields.io/badge/Donate-PayPal-00457C?style=for-the-badge&logo=paypal&logoColor=white" /></a>

<a href="https://www.paypal.com/donate/?hosted_button_id=YHEH2ZKAV4E9Y"><img width="160" alt="QR code: donate with PayPal" src="docs/donate-paypal-qr.png" /></a>

## Legal

The in-app imprint contains placeholders: whoever distributes a build must fill them in.
Third-party components and their licences are listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

## License / Lizenz

AIOMM steht unter der GPL-3.0-or-later (Zusatzbedingungen nach Abschnitt 7 in `LICENSE-EXCEPTIONS.md`).

(AIOMM is licensed under GPL-3.0-or-later, with additional terms under section 7 in `LICENSE-EXCEPTIONS.md`.)

* [`LICENSE`](LICENSE) – full text of the GNU General Public License v3.0; the program is licensed under version 3 or (at your option) any later version.
* [`LICENSE-EXCEPTIONS.md`](LICENSE-EXCEPTIONS.md) – additional terms under GPL-3.0 section 7: an additional permission for linking with Google MediaPipe Tasks GenAI and Tasks Core (Android on-device AI), and the trademark clause below.

Contributions are welcome under the conditions in [`CONTRIBUTING.md`](CONTRIBUTING.md) (a Contributor License Agreement is required).

## Trademarks / Marken

The GPL does not grant any rights to the names "All-in-One Media Manager" and "Julian Digital Products" or to the logos, icons and other brand features of this program. Modified versions must be distributed under a different name and with different icons, must be marked in reasonable ways as different from the original, and must not suggest that they originate from or are endorsed by the original author. Images and graphics in this repository are works of Julian Digital Products and, unless stated otherwise, are not licensed for use outside this program. The binding wording is in [`LICENSE-EXCEPTIONS.md`](LICENSE-EXCEPTIONS.md).

## Contact

Website: [allinonemediamanager.de](https://allinonemediamanager.de/)
