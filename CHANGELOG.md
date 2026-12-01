# Changelog

## 0.1.8

Neustart der Versionsnummern: Mit 0.1.8 beginnt All-in-One Media Manager (AIOMM) eine neue, saubere Release-Reihe.
Ältere Versionen wurden aus Kompatibilitätsgründen entfernt. Bitte diese Version neu installieren, falls sich die alte
nicht aktualisieren lässt.

AIOMM ist ein quelloffener Medienmanager für Fotos und Videos mit eingebautem KI-Studio. Auf Wunsch läuft alles
vollständig auf deinem Gerät; jedes Recht ist beim ersten Start ausgeschaltet.

### Aufräumen und Ordnen

- **Duplikate löschen:** findet identische und nahezu identische Fotos und Videos – auch neu komprimierte, verkleinerte
  oder leicht bearbeitete Kopien. Bilder werden über Bild-Fingerabdrücke verglichen (optional auch gedreht), Videos über
  Einzelbild-Signaturen mit Toleranz für Länge und Größe. Grenzfälle kann auf Wunsch eine KI gegenprüfen. Von jeder
  Gruppe bleibt immer mindestens eine Datei erhalten.
- **Medien sortieren:** eine Bild-KI beschreibt jedes Foto und Video (Videos als ein einziger Kontaktbogen), danach
  schlägt eine Sprach-KI Kategorien vor oder nutzt deine eigenen. Ordner entstehen aus Vorlagen wie `{category}/{year}`.
  Von Hand gesetzte Kategorien bleiben bei einem erneuten Durchlauf erhalten.
- **Personen:** erkennt Gesichter direkt auf dem Gerät und gruppiert sie zu Personen, die du benennen und zusammenführen
  kannst. Optional werden Namen aus gesprochener Sprache im Video erkannt und dem gerade sichtbaren Gesicht zugeordnet.
- **Unscharfe und dunkle Fotos:** findet verwackelte, zu dunkle oder winzige Bilder.
- **Stapel-Umbenennung:** benennt Dateien nach Mustern wie `{date}_{counter}` um – mit Vorschau, Bestätigung und
  Rückgängig-Funktion.
- **Bibliothek und Suche:** durchsucht Dateinamen, KI-Beschreibungen, Schlagwörter, erkannten Text, Kategorien und Orte.
- **Speicheranalyse:** zeigt, was Platz belegt – nach Typ, Jahr und Format.

### Reparieren und Schützen

- **Dateipflege:** prüft jede Datei auf Beschädigungen, erkennt den echten Dateityp, findet abgeschnittene JPEGs und
  fehlerhafte Videospuren, repariert Datumsangaben (aus EXIF oder Dateizeit), erstellt einen GPS-Bericht und schreibt
  XMP-Begleitdateien. Gearbeitet wird an Kopien, bis eine Änderung erfolgreich war.
- **Metadaten und Datenschutz:** entfernt GPS-Daten und andere Metadaten verlustfrei vor dem Teilen.
- **BlackMyData-Schwärzung:** schwärzt vertrauliche Angaben in PDFs, Rechnungen und Dokumenten (z. B. Namen, IBANs,
  Adressen, Kennungen) lokal mit KI und Texterkennung, in fünf Empfindlichkeitsstufen und mit manueller Nachbearbeitung –
  ohne Upload in eine Cloud.
- **Papierkorb statt Löschen:** Dateien werden höchstens in den Papierkorb verschoben, nie endgültig gelöscht; viele
  Aktionen lassen sich über ein Rückgängig-Protokoll zurücknehmen.

### Videos

- **Intro entfernen:** erkennt wiederkehrende Intros in einer Serie und schneidet sie verlustfrei oder bildgenau heraus.
- **Auto-Montage:** du beschreibst das gewünschte Video in Worten, AIOMM wählt und ordnet passende Clips und rendert die
  Montage.
- **Video-Vorschaubild:** findet das beste Standbild als Cover – bewertet nach Schärfe, Belichtung, Kontrast und
  Gesichtern oder ausgewählt von einer KI – und bettet es auf Wunsch ins Video ein.
- **Video-Editor (ohne KI):** Schnitt mit sechs Spuren (zwei Video, ein Bild, ein Text, zwei Audio), Blenden,
  Skalierung, Overlays und Export.

### KI-Studio

- **Hintergrund entfernen:** stellt Personen und Objekte frei – transparent, mit Farbe oder unscharfem Hintergrund.
- **KI-Upscaler:** vergrößert Fotos ×2 bis ×4 mit rekonstruierten Details, große Fotos in Kacheln mit Live-Vorschau.
- **Bild zu Video:** macht aus Fotos kurze Clips – lokal als sanfte Kamerafahrt oder mit generativer Video-KI.
- **KI-Bildeditor:** Fotos per Text bearbeiten („Himmel dramatischer“) mit der KI deiner Wahl, dazu Schnellaktionen,
  klassische Anpassungen, Rückgängig und Vorher/Nachher-Vergleich.
- **Erst prüfen, dann speichern:** Ergebnisse werden zuerst angezeigt und erst nach „Behalten“ gespeichert
  (abschaltbar).
- Jedes Werkzeug bietet die Modi **Einfach** (vier Qualitätsstufen), **Erweitert** und **Eigen** sowie, wo es sinnvoll
  ist, einen schnellen Weg ohne KI-Modell (**UltraFast**).

### KI nach deiner Wahl

- **Lokale KI:** Ollama, LM Studio, MLX-Server, llama.cpp, vLLM, LocalAI, Jan, KoboldCpp, GPT4All und whisper.cpp.
  AIOMM findet laufende Server auf dem Gerät automatisch und – mit deiner Erlaubnis – im lokalen Netz.
- **Remote-KI** mit deinem eigenen Schlüssel: OpenAI, Anthropic, Google Gemini, Mistral, OpenRouter, Groq, Azure oder
  jeder OpenAI-kompatible Dienst; für Bildbearbeitung außerdem ComfyUI, Replicate und fal.ai.
- **Double-Power:** die lokale KI sieht die Bilder, die Remote-KI bekommt nur kompakten Text. Mit viel Grafikspeicher
  können sich auch zwei lokale KIs die Arbeit teilen.
- **KI auf dem Handy:** in der Android-App laufen Modelle wie Qwen 2.5, Phi-4 mini und Gemma 3 direkt auf dem Gerät;
  Gemma 3n versteht auch Bilder. Kein Server nötig.
- **Einfacher Modus** mit einem Schalter, ein **Modellberater**, der passende lokale Modelle für deinen Arbeitsspeicher
  empfiehlt, und Schätzungen vor jedem Lauf.
- **Transparenz:** AIOMM zeigt vorher, welche Daten an welche KI gehen, und jede KI-Anfrage landet in einem
  Übertragungsprotokoll.

### Privatsphäre

- Jedes Recht startet ausgeschaltet: Netzwerk, Remote-KI, Suche im lokalen Netz, Senden verkleinerter Bilder, von Audio,
  Dateinamen oder Standorten, Internet-Abfragen (OpenStreetMap, Wikipedia), Dateien ändern und Papierkorb. Die Rechte
  werden im Kern der App durchgesetzt, nicht nur in der Oberfläche.
- API-Schlüssel liegen unter macOS, Windows und iOS im Schlüsselbund des Systems, unter Android und Linux im privaten
  App-Ordner (unter Android von Backups ausgenommen).

### Bedienung

- Sieben Sprachen: Deutsch, Englisch, Spanisch, Französisch, Portugiesisch, Chinesisch und Arabisch (mit
  Rechts-nach-links-Darstellung).
- Helles und dunkles Design mit Material You (alle Farben passend zu einer Grundfarbe oder zur Akzentfarbe des
  Systems), Einrichtung beim ersten Start und geführte Touren durch jede Seite.

### Plattformen und Installation

- **Android:** je eine APK für `arm64-v8a` (fast alle aktuellen Geräte) und `armeabi-v7a` (ältere 32-Bit-Geräte).
- **macOS:** universelle App für Apple Silicon und Intel (`.dmg`). Die App ist nicht von Apple beglaubigt: beim ersten
  Start unter Systemeinstellungen → Datenschutz & Sicherheit mit „Dennoch öffnen“ bestätigen.
- **Windows:** Installationsprogramme für x64 und ARM64. Sie sind nicht signiert; Windows SmartScreen fragt deshalb
  beim ersten Start nach („Weitere Informationen“ → „Trotzdem ausführen“).
- **Linux:** `.deb`-Paket für x86_64 und eine portable Version (`.tar.gz`) ohne Installation.
- **iOS:** unsignierte `.ipa` zum Sideloading (z. B. mit AltStore oder Sideloadly, die beim Installieren signieren).
- **Browser-Version** auf [allinonemediamanager.de](https://allinonemediamanager.de/).
- Alle Dateien sind mit Prüfsummen in `SHA256SUMS.txt` aufgeführt; die Datei ist mit minisign signiert
  (`SHA256SUMS.txt.minisig`, öffentlicher Schlüssel `minisign.pub` im Quellcode).
