# Changelog

## 0.1.9

### English

- Setup, search and navigation now fit narrow phone screens.
- On Android 14 and later you can grant access to selected photos and videos. The permissions page shows when access is limited and lets you change the selection.
- The license list shows updated library versions.
- On Android, the app icon adapts to your launcher and theme. Android TV now shows a dedicated banner in the app list.
- Video previews and dimensions now use the movie instead of its embedded cover. Audio tracks can supply a missing running time. Intro detection reports failed video decoding.
- Swapping filenames keeps captions and categories with the right photos. If one rename fails, restoring that file no longer overwrites a previous rename.
- The web app checks permission before copying. Folder scans respect your choices about subfolders and hidden files. Failed file removals are reported.
- The web app keeps your original if moving it would only start a download.
- Cancelling a video export during the last clip now discards the incomplete video.
- Undo keeps managed copies in the app trash and no longer appears for downloads or removals the app cannot reverse.
- Licence details fit narrow screens. Guided tours respect reduced motion when scrolling.
- Deleting, editing, network access and sending images can only be enabled after you confirm in the system dialog.
- Redacted PDFs no longer contain empty comment entries.

### Deutsch

- Einrichtung, Suche und Navigation passen jetzt auch auf schmale Smartphone-Displays.
- Ab Android 14 kannst du einzelne Fotos und Videos freigeben. Die Berechtigungsseite zeigt eingeschränkten Zugriff an und lässt dich die Auswahl ändern.
- Die Lizenzliste zeigt die aktualisierten Bibliotheksversionen.
- Auf Android passt sich das App-Symbol deinem Startbildschirm und Farbschema an. Auf Android TV hat die App ein eigenes Banner in der App-Liste.
- Videovorschauen und Bildmaße beziehen sich jetzt auf den Film statt auf das eingebettete Cover. Fehlende Laufzeiten lassen sich aus der Tonspur ermitteln. Die Intro-Erkennung meldet Fehler beim Lesen des Videos.
- Beim Tauschen von Dateinamen bleiben Beschreibungen und Kategorien beim richtigen Foto. Scheitert eine Umbenennung, überschreibt die Wiederherstellung keine zuvor umbenannte Datei mehr.
- Die Web-App prüft vor dem Kopieren deine Freigabe. Die Suche berücksichtigt deine Auswahl für Unterordner und versteckte Dateien. Du erfährst, wenn eine Datei nicht entfernt werden konnte.
- Die Web-App behält das Original, wenn beim Verschieben nur ein Download starten würde.
- Wenn du den Videoexport beim letzten Clip abbrichst, verwirft die App das unvollständige Video.
- Beim Rückgängigmachen bleiben verwaltete Kopien im Papierkorb der App erhalten. Für Downloads und Entfernungen, die die App nicht rückgängig machen kann, entfällt die Aktion.
- Lizenzangaben passen auf schmale Bildschirme. Die Einführung berücksichtigt beim Scrollen deine Einstellung für reduzierte Bewegung.
- Löschen, Bearbeiten, Netzwerkzugriff und Bildversand lassen sich erst nach deiner Bestätigung im Systemdialog aktivieren.
- Geschwärzte PDFs enthalten keine leeren Kommentare mehr.

## 0.1.8

### English

Version numbers restart: with 0.1.8, All-in-One Media Manager (AIOMM) begins a new, clean series of releases.
Older versions were removed for compatibility reasons. Please reinstall this version if the old one cannot be updated.

AIOMM is an open source media manager for photos and videos with a built-in AI studio. If you want, everything runs
entirely on your device; every permission is off on first start.

#### Clean up and organise

- **Delete duplicates:** finds identical and near-identical photos and videos, including recompressed, resized or
  slightly edited copies. Images are compared by image fingerprints (optionally also rotated), videos by frame
  signatures with tolerance for length and size. An AI can double-check borderline cases if you want. At least one file
  of every group is always kept.
- **Sort media:** a vision AI describes every photo and video (videos as a single contact sheet), then a language AI
  suggests categories or uses your own. Folders are created from templates like `{category}/{year}`. Categories you set
  by hand survive another run.
- **People:** detects faces on the device and groups them into people you can name and merge. Optionally, names spoken
  in a video are recognised and assigned to the face visible at that moment.
- **Blurry and dark photos:** finds shaky, too dark or tiny images.
- **Batch rename:** renames files by patterns like `{date}_{counter}`, with preview, confirmation and undo.
- **Library and search:** searches file names, AI descriptions, tags, recognised text, categories and places.
- **Storage analysis:** shows what takes up space, by type, year and format.

#### Repair and protect

- **File care:** checks every file for damage, detects the real file type, finds truncated JPEGs and broken video
  tracks, repairs dates (from EXIF or file time), creates a GPS report and writes XMP sidecar files. It works on copies
  until a change has succeeded.
- **Metadata and privacy:** removes GPS data and other metadata losslessly before you share.
- **BlackMyData redaction:** redacts confidential details in PDFs, invoices and documents (e.g. names, IBANs, addresses,
  IDs) locally with AI and text recognition, in five sensitivity levels and with manual touch-up, without any cloud
  upload.
- **Trash instead of delete:** files are at most moved to the trash, never deleted permanently; many actions can be
  reverted through an undo log.

#### Videos

- **Remove intros:** detects recurring intros in a series and cuts them out losslessly or frame-accurately.
- **Auto montage:** you describe the video you want in words, AIOMM picks and orders matching clips and renders the
  montage.
- **Video thumbnail:** finds the best still as a cover, rated by sharpness, exposure, contrast and faces or chosen by an
  AI, and embeds it into the video if you want.
- **Video editor (no AI):** editing with six tracks (two video, one image, one text, two audio), fades, scaling,
  overlays and export.

#### AI studio

- **Remove background:** cuts out people and objects, with a transparent, colored or blurred background.
- **AI upscaler:** enlarges photos ×2 to ×4 with reconstructed detail, large photos in tiles with a live preview.
- **Image to video:** turns photos into short clips, locally as a gentle camera move or with generative video AI.
- **AI image editor:** edit photos with text ("make the sky more dramatic") using the AI of your choice, plus quick
  actions, classic adjustments, undo and before/after comparison.
- **Check first, then save:** results are shown first and only saved after "Keep" (can be turned off).
- Every tool has the modes **Simple** (four quality levels), **Advanced** and **Custom** and, where it makes sense, a
  fast path without an AI model (**UltraFast**).

#### The AI you choose

- **Local AI:** Ollama, LM Studio, MLX server, llama.cpp, vLLM, LocalAI, Jan, KoboldCpp, GPT4All and whisper.cpp. AIOMM
  finds running servers on the device automatically and, with your permission, on the local network.
- **Remote AI** with your own key: OpenAI, Anthropic, Google Gemini, Mistral, OpenRouter, Groq, Azure or any
  OpenAI-compatible service; for image editing also ComfyUI, Replicate and fal.ai.
- **Double Power:** the local AI sees the images, the remote AI only gets compact text. With plenty of VRAM, two local
  AIs can share the work.
- **AI on the phone:** in the Android app, models like Qwen 2.5, Phi-4 mini and Gemma 3 run directly on the device;
  Gemma 3n also understands images. No server needed.
- **Simple mode** with one switch, a **model advisor** that recommends local models for your memory, and estimates
  before every run.
- **Transparency:** AIOMM shows beforehand which data goes to which AI, and every AI request is recorded in a transfer
  log.

#### Privacy

- Every permission starts off: network, remote AI, searching the local network, sending downscaled images, audio, file
  names or locations, internet lookups (OpenStreetMap, Wikipedia), changing files and the trash. Permissions are
  enforced in the core of the app, not just in the interface.
- API keys are stored in the system keychain on macOS, Windows and iOS, and in the private app folder on Android and
  Linux (excluded from backups on Android).

#### Usage

- Seven languages: German, English, Spanish, French, Portuguese, Chinese and Arabic (with right-to-left layout).
- Light and dark design with Material You (all colors matching a base color or the system accent color), setup on first
  start and guided tours through every page.

#### Platforms and installation

- **Android:** one APK each for `arm64-v8a` (almost all current devices) and `armeabi-v7a` (older 32-bit devices).
- **macOS:** universal app for Apple Silicon and Intel (`.dmg`). The app is not notarised by Apple: on first start,
  confirm with "Open Anyway" under System Settings → Privacy & Security.
- **Windows:** installers for x64 and ARM64. They are not signed, so Windows SmartScreen asks on first start
  ("More info" → "Run anyway").
- **Linux:** `.deb` package for x86_64 and a portable version (`.tar.gz`) without installation.
- **iOS:** unsigned `.ipa` for sideloading (e.g. with AltStore or Sideloadly, which sign while installing).
- **Browser version** at [allinonemediamanager.de](https://allinonemediamanager.de/).
- All files are listed with checksums in `SHA256SUMS.txt`; that file is signed with minisign
  (`SHA256SUMS.txt.minisig`, public key `minisign.pub` in the source code).

### Deutsch

Mit Version 0.1.8 beginnt eine neue Versionsreihe. Ältere Ausgaben wurden aus Kompatibilitätsgründen entfernt. Falls sich deine bisherige Version nicht aktualisieren lässt, installiere diese Ausgabe neu.

- **Mediathek aufräumen.** Du kannst ähnliche und identische Bilder und Videos finden, Personen gruppieren und Aufnahmen nach Kategorien, Orten oder Text durchsuchen. Beim Umbenennen mehrerer Dateien siehst du vorab die neuen Namen.
- **Dateien schützen.** Prüfe Dateien auf Schäden, korrigiere Aufnahmedaten oder entferne Standortdaten vor dem Teilen. Vertrauliche Angaben in Dokumenten kannst du lokal schwärzen. Entfernte Dateien landen im Papierkorb, viele Aktionen lassen sich rückgängig machen.
- **Videos bearbeiten.** Entferne wiederkehrende Intros, wähle Titelbilder oder erstelle automatisch eine Montage. Für den manuellen Schnitt stehen sechs Spuren für Video, Bild, Text und Ton bereit.
- **KI-Studio.** Du kannst Hintergründe entfernen, Bilder vergrößern, Fotos per Texteingabe bearbeiten und kurze Videos erstellen. Prüfe das Ergebnis in der Vorschau, bevor du es speicherst.
- **Datenschutz.** Alle Berechtigungen sind anfangs ausgeschaltet. Du bestimmst, ob du lokale Modelle oder externe Dienste verwendest. Vorab siehst du, welche Daten übertragen werden. Anfragen kannst du im Protokoll nachlesen.
- **Bedienung.** Sieben Sprachen, ein helles und ein dunkles Design sowie geführte Rundgänge helfen dir beim Einstieg.
- **Installation.** Die App gibt es für Android, macOS, Windows, Linux und iOS sowie im [Browser](https://allinonemediamanager.de/). Die macOS-App ist nicht notarisiert, die Windows- und iOS-Pakete sind unsigniert. Unter iOS brauchst du ein Werkzeug zum Signieren und Installieren. Mit dem öffentlichen Schlüssel `minisign.pub` kannst du die Signatur der Prüfsummenliste `SHA256SUMS.txt` überprüfen.
