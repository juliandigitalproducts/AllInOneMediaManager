// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! Core harness: drives the Rust commands end to end on a temporary media folder, without a web view.
//!
//! The commands run on Tauri's mock runtime with a real `AppState` (SQLite index, grants, settings, journal), so the
//! same code paths as in the app are exercised: scan → rename (+ undo, conflicts, > 500 files) → duplicates → trash
//! (+ undo) → quality → metadata (EXIF/GPS strip, XMP sidecars) → categorize and persons with manual precedence
//! (against a local mock AI server) → video cover. Edge cases: Unicode and decomposed (NFD) file names, quotes and
//! spaces, an empty and a fake JPEG, a hidden file, a read-only folder, a folder that was never granted, permissions
//! switched off, and a device without ffmpeg (Android, iOS, browser).
//!
//! Run: `scripts/harness.sh` (or `cargo test --lib harness -- --nocapture`). `AIOMM_HARNESS_KEEP=1` keeps the
//! temporary folder for inspection. Without ffmpeg on PATH the video steps are skipped and reported.

use crate::ai::media::video_set_cover;
use crate::db;
use crate::media::{exif, ffmpeg};
use crate::scan::{scan_sources, ScanOptions};
use crate::state::AppState;
use crate::tools::duplicates::{duplicates_find, DupOptions};
use crate::tools::fileops::{files_apply, undo_batch, Action, BatchResult, Op};
use crate::tools::library::{privacy_strip, quality_find, rename_preview, xmp_write, QualityOptions, RenameOptions, StripOptions};
use base64::Engine;
use image::{codecs::jpeg::JpegEncoder, ImageBuffer, Rgb};
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use tauri::test::{mock_app, MockRuntime};
use tauri::{App, Manager};

/// Deterministic noise texture (sharp, many edges) – the same seed gives the same picture.
fn texture(w: u32, h: u32, seed: u32) -> ImageBuffer<Rgb<u8>, Vec<u8>> {
    ImageBuffer::from_fn(w, h, |x, y| {
        let v = (x / 8 * 31 + y / 8 * 17 + seed * 97).wrapping_mul(2_654_435_761) >> 24;
        let edge = if (x / 16 + y / 16) % 2 == 0 { 60 } else { 0 };
        Rgb([(v as u8).saturating_add(edge), (v as u8 / 2).saturating_add(edge), 255 - v as u8])
    })
}

fn save_jpeg(img: &ImageBuffer<Rgb<u8>, Vec<u8>>, path: &Path, quality: u8) {
    let mut out = Vec::new();
    JpegEncoder::new_with_quality(&mut out, quality).encode_image(img).unwrap();
    std::fs::write(path, out).unwrap();
}

/// Camera EXIF with a capture date and GPS coordinates (Berlin), written the way the app itself writes EXIF.
fn add_camera_exif(path: &Path) {
    use little_exif::exif_tag::ExifTag;
    use little_exif::rational::uR64;
    let r = |n: u32, d: u32| uR64 { nominator: n, denominator: d };
    let mut md = little_exif::metadata::Metadata::new();
    md.set_tag(ExifTag::Make("Canon".into()));
    md.set_tag(ExifTag::Model("Canon EOS R6".into()));
    md.set_tag(ExifTag::DateTimeOriginal("2024:07:14 18:30:00".into()));
    md.set_tag(ExifTag::GPSLatitudeRef("N".into()));
    md.set_tag(ExifTag::GPSLatitude(vec![r(52, 1), r(31, 1), r(12, 1)]));
    md.set_tag(ExifTag::GPSLongitudeRef("E".into()));
    md.set_tag(ExifTag::GPSLongitude(vec![r(13, 1), r(24, 1), r(36, 1)]));
    md.write_to_file(path).unwrap();
}

struct Fixture {
    root: PathBuf,
    db_path: PathBuf,
    media: PathBuf,
    locked: PathBuf,
    app: App<MockRuntime>,
    ffmpeg: Option<ffmpeg::Tools>,
}

impl Fixture {
    fn new() -> Self {
        let root = std::env::temp_dir().join(format!("aiomm-harness-{}", uuid::Uuid::new_v4()));
        let media = root.join("Medien 2024");
        let locked = media.join("schreibgeschützt");
        let data = root.join("data");
        for d in [&media, &locked, &data, &root.join("not granted")] {
            std::fs::create_dir_all(d).unwrap();
        }
        let app = mock_app();
        let db_path = data.join("harness.db");
        let state = AppState::new(db::open(&db_path).unwrap(), data).unwrap();
        app.manage(state);
        Self { root, db_path, media, locked, app, ffmpeg: ffmpeg::locate(None) }
    }

    fn state(&self) -> tauri::State<'_, AppState> {
        self.app.state::<AppState>()
    }

    fn settings(&self, modify: bool, delete: bool) {
        self.state().replace_settings(serde_json::json!({
            "permissions": { "modifyFiles": modify, "deleteFiles": delete },
            "trash": { "mode": "app" },
        }));
    }

    /// Permissions on, one local OpenAI-compatible AI (the mock server) for categorizing.
    fn settings_with_ai(&self, base_url: &str) {
        self.state().replace_settings(serde_json::json!({
            "permissions": { "modifyFiles": true, "deleteFiles": true },
            "trash": { "mode": "app" },
            "ai": { "mode": "local", "localProvider": "mock", "cache": false,
                    "providers": [{ "id": "mock", "name": "Mock", "kind": "openai", "baseUrl": base_url, "model": "mock-model" }] },
        }));
    }

    fn category(&self, path: &Path) -> (Option<String>, bool) {
        let m = self.media_item(path);
        (m.category, m.category_manual)
    }

    fn rename_all(&self, ids: Vec<i64>, pattern: &str, start: usize) -> Vec<crate::tools::library::Planned> {
        rename_preview(self.state(), RenameOptions { ids, pattern: pattern.into(), start, pad: 1, unknown: String::new(), order: "name".into() }).unwrap()
    }

    fn file(&self, name: &str) -> PathBuf {
        self.media.join(name)
    }

    fn id_of(&self, path: &Path) -> i64 {
        self.state()
            .db()
            .query_row("SELECT id FROM media WHERE path=?1", [path.to_string_lossy()], |r| r.get(0))
            .unwrap_or_else(|_| panic!("not indexed: {}", path.display()))
    }

    fn media_item(&self, path: &Path) -> db::MediaItem {
        // The id first: `id_of` locks the database itself, a held guard would deadlock.
        let id = self.id_of(path);
        db::media_by_id(&self.state().db(), id).unwrap().unwrap()
    }

    fn scan(&self, sources: Vec<String>, decoder: &str) -> crate::error::AppResult<crate::scan::ScanResult> {
        let o = ScanOptions { sources, decoder: decoder.into(), ..Default::default() };
        tauri::async_runtime::block_on(scan_sources(self.app.handle().clone(), uuid::Uuid::new_v4().to_string(), o))
    }

    fn apply(&self, actions: Vec<Action>) -> crate::error::AppResult<BatchResult> {
        tauri::async_runtime::block_on(files_apply(self.app.handle().clone(), actions))
    }

    fn duplicates(&self) -> crate::tools::duplicates::DupResult {
        let o = DupOptions { roots: vec![self.media.to_string_lossy().into_owned()], ..Default::default() };
        tauri::async_runtime::block_on(duplicates_find(self.app.handle().clone(), "dup".into(), o)).unwrap()
    }

    fn cover(&self, id: i64, jpeg: &[u8], embed: bool, suffix: &str) -> crate::error::AppResult<Vec<String>> {
        let b64 = base64::engine::general_purpose::STANDARD.encode(jpeg);
        tauri::async_runtime::block_on(video_set_cover(self.state(), id, b64, embed, suffix.into()))
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = std::fs::set_permissions(&self.locked, std::fs::Permissions::from_mode(0o755));
        if std::env::var_os("AIOMM_HARNESS_KEEP").is_some() {
            eprintln!("[harness] kept {}", self.root.display());
        } else {
            let _ = std::fs::remove_dir_all(&self.root);
        }
    }
}

fn step(name: &str) {
    eprintln!("[harness] {name}");
}

fn ffmpeg_run(ff: &ffmpeg::Tools, args: &[&str]) {
    ffmpeg::run(ff, &args.iter().map(|s| s.to_string()).collect::<Vec<_>>()).unwrap();
}

/// Names of the files directly in `dir` (sorted).
fn names_in(dir: &Path) -> Vec<String> {
    let mut v: Vec<String> = std::fs::read_dir(dir).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    v.sort();
    v
}

fn changed_actions(plan: &[crate::tools::library::Planned]) -> Vec<Action> {
    plan.iter().filter(|p| p.src != p.dst).map(|p| Action { op: Op::Rename, src: p.src.clone(), dst: Some(p.dst.clone()) }).collect()
}

/// A local OpenAI-compatible server that answers every categorize request with category 0 for all lines. Before
/// answering the first request it runs `on_first` – used to set a category by hand while the AI is busy.
fn mock_ai(on_first: impl FnOnce() + Send + 'static) -> (String, std::sync::Arc<std::sync::atomic::AtomicUsize>) {
    use std::io::{BufRead, BufReader, Read, Write};
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://127.0.0.1:{}/v1", listener.local_addr().unwrap().port());
    let hits = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let counter = hits.clone();
    std::thread::spawn(move || {
        let mut on_first = Some(on_first);
        for stream in listener.incoming() {
            let Ok(stream) = stream else { continue };
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut len = 0usize;
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                    break;
                }
                if let Some(v) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                    len = v.trim().parse().unwrap_or(0);
                }
            }
            let mut body = vec![0u8; len];
            let _ = reader.read_exact(&mut body);
            counter.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            if let Some(f) = on_first.take() {
                f();
            }
            let content = serde_json::json!({ "a": vec![0; 120] }).to_string();
            let reply = serde_json::json!({ "choices": [{ "message": { "content": content } }], "usage": { "prompt_tokens": 10, "completion_tokens": 5 } }).to_string();
            let mut w = stream;
            let _ = write!(w, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}", reply.len());
        }
    });
    (url, hits)
}

fn streams(ff: &ffmpeg::Tools, file: &Path) -> usize {
    let out = ffmpeg::command(&ff.ffprobe)
        .args(["-v", "error", "-show_entries", "stream=index", "-of", "csv=p=0"])
        .arg(file)
        .output()
        .unwrap();
    String::from_utf8_lossy(&out.stdout).lines().filter(|l| !l.trim().is_empty()).count()
}

#[test]
fn harness_core_end_to_end() {
    let fx = Fixture::new();

    // ---------- sample folder ----------
    step("sample files");
    let photo = fx.file("IMG_0001.jpg");
    save_jpeg(&texture(800, 600, 1), &photo, 92);
    add_camera_exif(&photo);
    let exact_copy = fx.file("IMG_0001 Kopie.jpg");
    std::fs::copy(&photo, &exact_copy).unwrap();
    let small = fx.file("IMG_0001_klein.jpg");
    save_jpeg(&image::imageops::resize(&texture(800, 600, 1), 400, 300, image::imageops::FilterType::Triangle), &small, 70);
    let unicode = fx.file("Ürlaub 🏖 日本.jpg");
    save_jpeg(&texture(640, 480, 7), &unicode, 90);
    let nfd = fx.file("Cafe\u{301} \"Zum Hafen\" it's (1).jpg");
    save_jpeg(&texture(640, 480, 11), &nfd, 90);
    let blurry = fx.file("verwackelt.jpg");
    save_jpeg(&ImageBuffer::from_fn(800, 600, |x, _| Rgb([(x / 4) as u8, 120, 140])), &blurry, 90);
    let dark = fx.file("dunkel.jpg");
    save_jpeg(&ImageBuffer::from_fn(800, 600, |x, y| Rgb([((x ^ y) % 16) as u8, 4, 6])), &dark, 90);
    let tiny = fx.file("winzig.png");
    image::DynamicImage::ImageRgb8(texture(32, 32, 3)).save(&tiny).unwrap();
    let empty = fx.file("leer.jpg");
    std::fs::write(&empty, b"").unwrap();
    let fake = fx.file("kein-bild.jpg");
    std::fs::write(&fake, b"this is not a JPEG").unwrap();
    std::fs::write(fx.file(".versteckt.jpg"), std::fs::read(&photo).unwrap()).unwrap();
    let locked = fx.locked.join("gesperrt.jpg");
    save_jpeg(&texture(640, 480, 5), &locked, 90);
    let locked_copy = fx.locked.join("gesperrt Kopie.jpg");
    std::fs::copy(&locked, &locked_copy).unwrap();
    let video = fx.file("Clip 🎬.mp4");
    let video_copy = fx.file("Clip 🎬 (Kopie).mp4");
    if let Some(ff) = &fx.ffmpeg {
        ffmpeg_run(ff, &["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=25:duration=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", &video.to_string_lossy()]);
        std::fs::copy(&video, &video_copy).unwrap();
    } else {
        eprintln!("[harness] ffmpeg not found: video steps skipped");
    }

    // ---------- scan ----------
    step("scan: a folder that was never chosen is rejected");
    let err = fx.scan(vec![fx.root.join("not granted").to_string_lossy().into_owned()], "auto").err().expect("ungranted folder must be rejected");
    assert!(err.to_string().contains("not chosen"), "{err}");
    let err = fx.scan(vec!["/".into()], "auto").err().expect("root must be rejected");
    assert!(!err.to_string().is_empty());

    step("scan: granted folder, no ffmpeg (Android/browser path: videos are decoded by the web view)");
    fx.state().grant_sources([&fx.media]).unwrap();
    let res = fx.scan(vec![fx.media.to_string_lossy().into_owned()], "webview").unwrap();
    let videos = if fx.ffmpeg.is_some() { 2 } else { 0 };
    assert_eq!(res.found, 12 + videos, "hidden file must be skipped: {:?}", res.errors);
    assert!(res.pending.iter().filter(|p| p.kind == "video").count() == videos, "videos wait for web view frames");

    step("scan: again with ffmpeg – unchanged images are not analysed twice");
    let res = fx.scan(vec![fx.media.to_string_lossy().into_owned()], "auto").unwrap();
    assert_eq!(res.found, 12 + videos);
    assert!(res.unchanged >= 10, "incremental scan, unchanged={}", res.unchanged);
    if fx.ffmpeg.is_some() {
        assert!(res.pending.iter().all(|p| p.kind != "video"), "ffmpeg decodes the videos itself");
    }
    let m = fx.media_item(&photo);
    assert_eq!(m.camera.as_deref(), Some("Canon EOS R6"));
    assert!(m.gps_lat.is_some_and(|l| (l - 52.52).abs() < 0.01), "GPS from EXIF: {:?}", m.gps_lat);
    assert_eq!((m.width, m.height), (Some(800), Some(600)));
    assert!(fx.media_item(&unicode).has_sig && fx.media_item(&nfd).has_sig, "Unicode/NFD names are analysed");
    assert!(fx.media_item(&fake).decode_error.is_some() || !fx.media_item(&fake).has_sig, "a fake JPEG gets no signature");

    // ---------- rename ----------
    step("rename: permission off");
    fx.settings(false, false);
    let ids: Vec<i64> = [&unicode, &nfd, &blurry].iter().map(|p| fx.id_of(p)).collect();
    let plan = rename_preview(fx.state(), RenameOptions { ids: ids.clone(), pattern: "Reise {counter} – {name}".into(), start: 1, pad: 2, unknown: "unbekannt".into(), order: "name".into() }).unwrap();
    let to_actions = |plan: &[crate::tools::library::Planned]| plan.iter().map(|p| Action { op: Op::Rename, src: p.src.clone(), dst: Some(p.dst.clone()) }).collect::<Vec<_>>();
    assert!(fx.apply(to_actions(&plan)).is_err(), "rename without modifyFiles must be refused");

    step("rename: Unicode/NFD names, then undo");
    fx.settings(true, true);
    assert_eq!(plan.len(), 3);
    assert!(plan.iter().any(|p| p.dst.ends_with("Reise 03 – Ürlaub 🏖 日本.jpg")), "{:?}", plan.iter().map(|p| &p.dst).collect::<Vec<_>>());
    let res = fx.apply(to_actions(&plan)).unwrap();
    assert_eq!((res.ok, res.failed.len()), (3, 0), "{:?}", res.failed);
    for p in &plan {
        assert!(Path::new(&p.dst).exists() && !Path::new(&p.src).exists());
        assert_eq!(fx.id_of(Path::new(&p.dst)), p.id, "the index follows the rename");
    }
    let undo = undo_batch(&fx.state(), &res.batch).unwrap();
    assert_eq!(undo.ok, 3);
    assert!(plan.iter().all(|p| Path::new(&p.src).exists() && !Path::new(&p.dst).exists()));

    step("rename: the same target twice gets _2, a second apply of the same plan fails per file");
    let ids2 = vec![fx.id_of(&unicode), fx.id_of(&nfd)];
    let plan = rename_preview(fx.state(), RenameOptions { ids: ids2, pattern: "Urlaub".into(), start: 1, pad: 1, unknown: String::new(), order: "none".into() }).unwrap();
    let names: Vec<String> = plan.iter().map(|p| Path::new(&p.dst).file_name().unwrap().to_string_lossy().into_owned()).collect();
    assert!(names.contains(&"Urlaub.jpg".to_string()) && names.contains(&"Urlaub_2.jpg".to_string()), "{names:?}");
    let first = fx.apply(to_actions(&plan)).unwrap();
    assert_eq!(first.ok, 2);
    let again = fx.apply(to_actions(&plan)).unwrap();
    assert_eq!(again.ok, 0, "a double tap must not rename anything twice");
    assert_eq!(again.failed.len(), 2);
    undo_batch(&fx.state(), &first.batch).unwrap();

    step("rename: read-only folder – the failure names the original path (the UI keeps the file in its list)");
    fx.scan(vec![fx.media.to_string_lossy().into_owned()], "auto").unwrap();
    std::fs::set_permissions(&fx.locked, std::fs::Permissions::from_mode(0o555)).unwrap();
    let src = locked.to_string_lossy().into_owned();
    let res = fx.apply(vec![Action { op: Op::Rename, src: src.clone(), dst: Some(fx.locked.join("neu.jpg").to_string_lossy().into_owned()) }]).unwrap();
    assert_eq!(res.ok, 0);
    assert_eq!(res.failed.first().map(|f| f.0.as_str()), Some(src.as_str()));
    assert!(locked.exists());

    // ---------- duplicates ----------
    step("duplicates: exact copy, re-compressed smaller copy, read-only copies, video copy");
    let dup = fx.duplicates();
    let group_of = |p: &Path| dup.groups.iter().find(|g| g.items.iter().any(|i| i.media.path == p.to_string_lossy()));
    let g = group_of(&photo).expect("the photo has duplicates");
    let paths: Vec<&str> = g.items.iter().map(|i| i.media.path.as_str()).collect();
    assert!(paths.contains(&exact_copy.to_str().unwrap()), "{paths:?}");
    assert!(paths.contains(&small.to_str().unwrap()), "smaller re-compressed copy found: {paths:?}");
    let keeper = g.items.iter().find(|i| i.keep).unwrap();
    assert_ne!(keeper.media.path, small.to_string_lossy(), "the bigger resolution is kept");
    for i in &g.items {
        let expected = (i.media.size - keeper.media.size) as f64 / keeper.media.size as f64 * 100.0;
        assert!((i.size_delta_pct - expected).abs() < 1e-6, "size relative to the keeper");
        assert!(i.size_delta_pct >= -100.0, "never below −100 %: {}", i.size_delta_pct);
    }
    assert!(group_of(&blurry).is_none() && group_of(&dark).is_none(), "different pictures are no duplicates");
    assert!(group_of(&locked).is_some_and(|g| g.exact));
    if fx.ffmpeg.is_some() {
        assert!(group_of(&video).is_some_and(|g| g.items.len() == 2 && g.kind == "video"));
    }

    step("duplicates: trash the copies – the read-only one fails and stays, undo restores the others");
    fx.settings(true, false);
    let trash = |p: &Path| Action { op: Op::Trash, src: p.to_string_lossy().into_owned(), dst: None };
    assert!(fx.apply(vec![trash(&exact_copy)]).is_err(), "trash without deleteFiles must be refused");
    fx.settings(true, true);
    let res = fx.apply(vec![trash(&exact_copy), trash(&locked_copy)]).unwrap();
    assert_eq!(res.ok, 1);
    assert_eq!(res.failed.iter().map(|f| f.0.as_str()).collect::<Vec<_>>(), vec![locked_copy.to_str().unwrap()]);
    assert!(!exact_copy.exists() && locked_copy.exists());
    assert!(fx.state().db().query_row("SELECT 1 FROM media WHERE path=?1", [exact_copy.to_string_lossy()], |_| Ok(())).is_err(), "trashed files leave the index");
    assert_eq!(undo_batch(&fx.state(), &res.batch).unwrap().ok, 1);
    assert!(exact_copy.exists());
    std::fs::set_permissions(&fx.locked, std::fs::Permissions::from_mode(0o755)).unwrap();

    // ---------- quality ----------
    step("quality: blurry, dark and small pictures (preset 'balanced')");
    fx.scan(vec![fx.media.to_string_lossy().into_owned()], "auto").unwrap();
    let hits = quality_find(fx.state(), QualityOptions { roots: vec![fx.media.to_string_lossy().into_owned()], sharpness_max: 60.0, dark_max: 35.0, bright_min: 235.0, min_pixels: 640 * 480 }).unwrap();
    let reasons = |p: &Path| hits.iter().find(|h| h.media.path == p.to_string_lossy()).map(|h| h.reasons.clone()).unwrap_or_default();
    assert!(reasons(&blurry).contains(&"blurry".to_string()), "blurry: {:?} (sharpness {:?})", reasons(&blurry), fx.media_item(&blurry).sharpness);
    assert!(reasons(&dark).contains(&"dark".to_string()), "dark: {:?}", reasons(&dark));
    assert!(reasons(&tiny).contains(&"small".to_string()), "small: {:?}", reasons(&tiny));
    assert!(reasons(&photo).is_empty(), "a sharp, well exposed photo is fine: {:?}", reasons(&photo));
    assert!(hits.iter().all(|h| h.media.kind == "image"));

    // ---------- metadata ----------
    step("metadata: strip GPS only into a copy, then everything in place");
    let id = fx.id_of(&photo);
    let out = privacy_strip(fx.state(), StripOptions { ids: vec![id], keep_icc: true, gps_only: true, as_copy: true }).unwrap();
    assert!(out[0].ok, "{:?}", out[0].error);
    let copy = PathBuf::from(&out[0].output);
    assert!(copy.file_name().unwrap().to_string_lossy().ends_with("_clean.jpg"));
    assert!(exif::read(&copy).gps.is_none(), "GPS gone in the copy");
    assert_eq!(exif::read(&copy).camera.as_deref(), Some("Canon EOS R6"), "only GPS is removed");
    assert!(exif::read(&photo).gps.is_some(), "the original keeps its GPS");
    let out = privacy_strip(fx.state(), StripOptions { ids: vec![id, fx.id_of(&fake)], keep_icc: false, gps_only: false, as_copy: false }).unwrap();
    let ok_photo = out.iter().find(|r| r.id == id).unwrap();
    assert!(ok_photo.ok && exif::read(&photo).camera.is_none() && exif::read(&photo).gps.is_none());
    assert!(fx.media_item(&photo).gps_lat.is_none(), "the index forgets the GPS position");
    assert!(out.iter().any(|r| r.id == fx.id_of(&fake) && !r.ok), "a fake JPEG is reported, not silently 'cleaned'");

    step("metadata: XMP sidecars with escaped text; a sidecar of another program is never overwritten");
    crate::ai::media_set_category(fx.state(), vec![fx.id_of(&unicode)], Some("Reise & <Strand>".into())).unwrap();
    assert_eq!(xmp_write(fx.state(), vec![fx.id_of(&unicode)]).unwrap(), 1);
    let xmp = std::fs::read_to_string(unicode.with_extension("xmp")).unwrap();
    assert!(xmp.contains("Reise &amp; &lt;Strand&gt;"), "{xmp}");
    assert_eq!(xmp_write(fx.state(), vec![fx.id_of(&unicode)]).unwrap(), 1, "its own sidecar is replaced");
    std::fs::write(nfd.with_extension("xmp"), "<x:xmpmeta x:xmptk=\"Lightroom\"/>").unwrap();
    std::fs::write(fx.media.join(format!("{}.xmp", nfd.file_name().unwrap().to_string_lossy())), "<x:xmpmeta x:xmptk=\"darktable\"/>").unwrap();
    assert_eq!(xmp_write(fx.state(), vec![fx.id_of(&nfd)]).unwrap(), 0);
    assert!(std::fs::read_to_string(nfd.with_extension("xmp")).unwrap().contains("Lightroom"));


    // ---------- rename: conflicts and many files ----------
    step("rename: a name that exists outside the batch is skipped, the file keeps its name");
    let conflict_dir = fx.root.join("Konflikt");
    std::fs::create_dir_all(&conflict_dir).unwrap();
    for (n, seed) in [("b.jpg", 21), ("c.jpg", 22), ("neu1.jpg", 23)] {
        save_jpeg(&texture(64, 48, seed), &conflict_dir.join(n), 80);
    }
    let foreign = std::fs::read(conflict_dir.join("neu1.jpg")).unwrap();
    fx.state().grant_sources([&conflict_dir]).unwrap();
    fx.scan(vec![conflict_dir.to_string_lossy().into_owned()], "auto").unwrap();
    // Only b and c are renamed; "neu1.jpg" belongs to someone else.
    let plan = fx.rename_all(vec![fx.id_of(&conflict_dir.join("b.jpg")), fx.id_of(&conflict_dir.join("c.jpg"))], "neu{counter}", 1);
    assert!(plan[0].conflict && plan[0].dst == plan[0].src, "b → neu1 is taken: {:?}", plan[0].dst);
    assert!(!plan[1].conflict && plan[1].dst.ends_with("neu2.jpg"));
    let res = fx.apply(changed_actions(&plan)).unwrap();
    assert_eq!((res.ok, res.failed.len()), (1, 0));
    assert_eq!(names_in(&conflict_dir), vec!["b.jpg", "neu1.jpg", "neu2.jpg"]);
    assert_eq!(std::fs::read(conflict_dir.join("neu1.jpg")).unwrap(), foreign, "an existing file is never overwritten");
    undo_batch(&fx.state(), &res.batch).unwrap();
    assert_eq!(names_in(&conflict_dir), vec!["b.jpg", "c.jpg", "neu1.jpg"]);

    step("rename: more than 500 files – all of them are renamed, undo restores every old name");
    let mass = fx.root.join("Massen 520");
    std::fs::create_dir_all(&mass).unwrap();
    const MASS: usize = 520;
    for i in 0..MASS {
        save_jpeg(&texture(24, 16, 1000 + i as u32), &mass.join(format!("IMG_{i:04}.jpg")), 60);
    }
    let before = names_in(&mass);
    fx.state().grant_sources([&mass]).unwrap();
    let res = fx.scan(vec![mass.to_string_lossy().into_owned()], "auto").unwrap();
    assert_eq!(res.found, MASS);
    let plan = fx.rename_all(res.ids.clone(), "Reise {counter}", 1);
    assert_eq!(plan.len(), MASS);
    assert!(plan.len() > 500, "beyond the 500-row preview");
    assert_eq!(plan.iter().map(|p| p.dst.clone()).collect::<std::collections::HashSet<_>>().len(), MASS, "unique targets");
    let res = fx.apply(changed_actions(&plan)).unwrap();
    assert_eq!((res.ok, res.failed.len()), (MASS, 0), "{:?}", res.failed.first());
    let after = names_in(&mass);
    assert!(after.iter().all(|n| n.starts_with("Reise ")) && after.len() == MASS, "every file renamed");
    assert_eq!(undo_batch(&fx.state(), &res.batch).unwrap().ok, MASS);
    assert_eq!(names_in(&mass), before, "the exact old names are back");

    // ---------- categorize: manual precedence ----------
    step("categorize: a category set by hand wins over the AI – also with 'overwrite' and while the AI is busy");
    let set = |p: &Path, c: Option<&str>| crate::ai::media_set_category(fx.state(), vec![fx.id_of(p)], c.map(str::to_string)).unwrap();
    set(&unicode, Some("Familie"));
    set(&photo, None);
    let (busy_db, busy_path) = (fx.db_path.clone(), blurry.to_string_lossy().into_owned());
    // While the AI works, the user changes the category of "verwackelt.jpg" by hand (second connection, like the UI).
    let (url, hits) = mock_ai(move || {
        let c = rusqlite::Connection::open(busy_db).unwrap();
        c.execute("UPDATE media SET category='Urlaub', category_manual=1 WHERE path=?1", [busy_path]).unwrap();
    });
    fx.settings_with_ai(&url);
    let ids: Vec<i64> = [&photo, &unicode, &blurry, &dark].iter().map(|p| fx.id_of(p)).collect();
    let categorize = |overwrite: bool| {
        let o = crate::ai::CategorizeOptions { ids: ids.clone(), categories: vec!["Natur".into(), "Familie".into()], batch: 10, lang: "de".into(), overwrite, ..Default::default() };
        tauri::async_runtime::block_on(crate::ai::ai_categorize(fx.app.handle().clone(), "cat".into(), o)).unwrap()
    };
    let out = categorize(true);
    assert!(hits.load(std::sync::atomic::Ordering::SeqCst) >= 1, "the mock AI was asked");
    assert_eq!(fx.category(&unicode), (Some("Familie".into()), true), "manual category untouched");
    assert_eq!(fx.category(&blurry), (Some("Urlaub".into()), true), "set by hand while the AI was busy – not overwritten");
    assert_eq!(fx.category(&photo), (Some("Natur".into()), false));
    assert_eq!(fx.category(&dark), (Some("Natur".into()), false));
    assert!(!out.assigned.contains_key(&fx.id_of(&unicode)) && !out.assigned.contains_key(&fx.id_of(&blurry)), "{:?}", out.assigned);
    step("categorize: removing the category by hand hands the file back to the AI");
    set(&unicode, None);
    assert_eq!(fx.category(&unicode), (None, false));
    categorize(false);
    assert_eq!(fx.category(&unicode), (Some("Natur".into()), false));
    assert_eq!(fx.category(&blurry), (Some("Urlaub".into()), true));
    step("categorize: trash + undo keeps the manual flag");
    let res = fx.apply(vec![Action { op: Op::Trash, src: blurry.to_string_lossy().into_owned(), dst: None }]).unwrap();
    assert_eq!(res.ok, 1);
    assert!(!blurry.exists());
    undo_batch(&fx.state(), &res.batch).unwrap();
    assert!(blurry.exists());
    assert_eq!(fx.category(&blurry), (Some("Urlaub".into()), true));

    // ---------- persons: manual precedence ----------
    step("persons: a face assigned by hand survives re-clustering and re-analysis");
    {
        use crate::tools::persons::{assign_faces, cluster_db, store_faces, ClusterOptions, FaceIn};
        let mid = fx.id_of(&unicode);
        let state = fx.state();
        let conn = state.db(); // held for the whole block – no fx.id_of() in here
        let face = |v: f32, x: f64| {
            let mut d = vec![0.0f32; 128];
            d[0] = v;
            FaceIn { t: 0.0, x, y: 0.1, w: 0.2, h: 0.2, score: 0.9, descriptor: d }
        };
        store_faces(&conn, mid, &[face(0.0, 0.1), face(0.02, 0.5), face(1.0, 0.8)]).unwrap();
        let opts = |keep_named| ClusterOptions { threshold: 0.5, min_faces: 1, min_score: 0.0, keep_named };
        cluster_db(&conn, &opts(false)).unwrap();
        let fid: i64 = conn.query_row("SELECT id FROM faces WHERE media_id=?1 AND x=0.5", [mid], |r| r.get(0)).unwrap();
        let mia = assign_faces(&conn, &[fid], None, Some(" Mia ".into())).unwrap().unwrap();
        for keep in [false, true] {
            cluster_db(&conn, &opts(keep)).unwrap();
        }
        store_faces(&conn, mid, &[face(0.0, 0.1), face(0.02, 0.51), face(1.0, 0.8)]).unwrap();
        cluster_db(&conn, &opts(false)).unwrap();
        let (pid, manual): (Option<i64>, bool) = conn.query_row("SELECT person_id, manual FROM faces WHERE media_id=?1 AND x=0.51", [mid], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert_eq!((pid, manual), (Some(mia), true));
        let name: String = conn.query_row("SELECT name FROM persons WHERE id=?1", [mia], |r| r.get(0)).unwrap();
        assert_eq!(name, "Mia");
    }
    fx.settings(true, true);

    // ---------- cover ----------
    let Some(ff) = fx.ffmpeg.clone() else {
        step("cover: skipped (no ffmpeg)");
        return;
    };
    step("cover: JPG only, embedded copy, bad input, no ffmpeg");
    let vid = fx.id_of(&video);
    let mut jpeg = Vec::new();
    JpegEncoder::new_with_quality(&mut jpeg, 85).encode_image(&texture(320, 240, 9)).unwrap();
    fx.settings(false, false);
    assert!(fx.cover(vid, &jpeg, false, "_cover").is_err(), "needs modifyFiles");
    fx.settings(true, true);
    assert!(fx.cover(vid, b"<svg/>", false, "_cover").is_err(), "only JPEG bytes become a .jpg");
    assert!(fx.cover(vid, &jpeg, true, "../x").is_err(), "no path in the suffix");
    let out = fx.cover(vid, &jpeg, false, "_cover").unwrap();
    assert_eq!(out.len(), 1);
    assert!(out[0].ends_with("Clip 🎬.jpg"));
    let out = fx.cover(vid, &jpeg, true, "_cover").unwrap();
    assert_eq!(out.len(), 2, "{out:?}");
    assert!(out[0].ends_with("Clip 🎬 (2).jpg"), "an existing cover is never overwritten: {out:?}");
    let embedded = PathBuf::from(&out[1]);
    assert!(embedded.file_name().unwrap().to_string_lossy().contains("_cover"));
    assert_eq!(streams(&ff, &embedded), streams(&ff, &video) + 1, "the cover is an extra (attached picture) stream");
    assert_eq!(std::fs::metadata(&video).unwrap().len(), std::fs::metadata(&video_copy).unwrap().len(), "the original video is untouched");
    assert!(std::fs::read_dir(&fx.media).unwrap().flatten().all(|e| !e.file_name().to_string_lossy().contains("aiomm-part")), "no temporary files left");

    let before = std::fs::read_dir(&fx.media).unwrap().count();
    ffmpeg::HIDE_FOR_TEST.with(|h| h.set(true));
    let err = fx.cover(vid, &jpeg, true, "_cover").expect_err("embedding without ffmpeg fails");
    assert!(err.to_string().contains("ffmpeg"), "{err}");
    assert_eq!(std::fs::read_dir(&fx.media).unwrap().count(), before, "nothing is written when embedding is impossible");
    let out = fx.cover(vid, &jpeg, false, "_cover").unwrap();
    assert_eq!(out.len(), 1, "the JPG still works without ffmpeg");
    ffmpeg::HIDE_FOR_TEST.with(|h| h.set(false));
    step("done");
}
