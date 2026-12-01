// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! `media://` URI scheme: streams local media into the web view with HTTP range
//! support (required for video seeking) and CORS headers (required so canvas
//! pixel reads for hashing/face detection are not blocked as "tainted").

use crate::media::magic;
use crate::state::AppState;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use tauri::http::{header, Request, Response, StatusCode};

const MAX_CHUNK: u64 = 4 * 1024 * 1024;
/// Largest file answered in full when the request has no Range header (images, small clips). Bigger files get their
/// first MAX_CHUNK as 206 – media elements then continue with range requests instead of the whole file (several GB
/// for long videos) being read into memory at once.
const MAX_FULL: u64 = 16 * 1024 * 1024;

fn mime(ext: &str) -> &'static str {
    match ext {
        "jpg" | "jpeg" | "jpe" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "tif" | "tiff" => "image/tiff",
        "heic" | "heif" => "image/heic",
        "avif" => "image/avif",
        "mp4" | "m4v" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "avi" => "video/x-msvideo",
        "3gp" => "video/3gpp",
        "ts" | "mts" | "m2ts" => "video/mp2t",
        "mp3" => "audio/mpeg",
        "m4a" | "aac" => "audio/mp4",
        "wav" => "audio/wav",
        "ogg" | "opus" => "audio/ogg",
        "flac" => "audio/flac",
        "pdf" => "application/pdf",
        "json" => "application/json",
        _ => "application/octet-stream",
    }
}

fn error(status: StatusCode) -> Response<Vec<u8>> {
    Response::builder().status(status).header("Access-Control-Allow-Origin", "*").body(Vec::new()).unwrap_or_default()
}

fn decode_path(req: &Request<Vec<u8>>) -> Option<PathBuf> {
    let raw = req.uri().path().trim_start_matches('/');
    let decoded = percent_encoding::percent_decode_str(raw).decode_utf8().ok()?.into_owned();
    // On Unix the encoded path lost its leading slash when it was trimmed above.
    let p = if cfg!(windows) || decoded.starts_with('/') { decoded } else { format!("/{decoded}") };
    Some(PathBuf::from(p))
}

fn parse_range(h: &str, size: u64) -> Option<(u64, u64)> {
    let spec = h.strip_prefix("bytes=")?.split(',').next()?.trim();
    let (a, b) = spec.split_once('-')?;
    let (start, end) = if a.is_empty() {
        let n: u64 = b.parse().ok()?;
        (size.saturating_sub(n), size - 1)
    } else {
        let s: u64 = a.parse().ok()?;
        let e = if b.is_empty() { size - 1 } else { b.parse::<u64>().ok()?.min(size - 1) };
        (s, e)
    };
    (start <= end && start < size).then_some((start, end))
}

/// Only media files (by extension) from granted places are served – plus model files (.json/.bin/.onnx) from the
/// app data folder, the face-model folder the user chose, or a model file picked directly (AIO-3). Anything else is
/// refused.
fn allowed(path: &Path, state: &AppState) -> bool {
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    if magic::kind_of_ext(&ext).is_some() {
        return state.is_path_allowed(path);
    }
    if matches!(ext.as_str(), "json" | "bin" | "onnx") {
        return state.is_model_path_allowed(path);
    }
    false
}

pub fn handle(req: Request<Vec<u8>>, state: &AppState) -> Response<Vec<u8>> {
    if req.method() == "OPTIONS" {
        return Response::builder()
            .status(StatusCode::NO_CONTENT)
            .header("Access-Control-Allow-Origin", "*")
            .header("Access-Control-Allow-Headers", "Range")
            .body(Vec::new())
            .unwrap_or_default();
    }
    let Some(raw_path) = decode_path(&req) else { return error(StatusCode::BAD_REQUEST) };
    let Ok(path) = raw_path.canonicalize() else { return error(StatusCode::NOT_FOUND) };
    if !path.is_file() {
        return error(StatusCode::FORBIDDEN);
    }
    if !allowed(&path, state) {
        return error(StatusCode::FORBIDDEN);
    }
    let Ok(mut file) = std::fs::File::open(&path) else { return error(StatusCode::NOT_FOUND) };
    let size = file.metadata().map(|m| m.len()).unwrap_or(0);
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    let range = req
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string)
        .or_else(|| (size > MAX_FULL).then(|| "bytes=0-".to_string()));
    let builder = Response::builder()
        .header(header::CONTENT_TYPE, mime(&ext))
        .header(header::ACCEPT_RANGES, "bytes")
        .header("Access-Control-Allow-Origin", "*")
        .header("Access-Control-Expose-Headers", "Content-Range, Content-Length, Accept-Ranges")
        .header(header::CACHE_CONTROL, "no-store");
    let result = match range {
        Some(r) if size > 0 => {
            let Some((start, mut end)) = parse_range(&r, size) else {
                return Response::builder()
                    .status(StatusCode::RANGE_NOT_SATISFIABLE)
                    .header("Access-Control-Allow-Origin", "*")
                    .header(header::CONTENT_RANGE, format!("bytes */{size}"))
                    .body(Vec::new())
                    .unwrap_or_default();
            };
            end = end.min(start + MAX_CHUNK - 1);
            let mut buf = vec![0u8; (end - start + 1) as usize];
            if file.seek(SeekFrom::Start(start)).and_then(|_| file.read_exact(&mut buf)).is_err() {
                return error(StatusCode::INTERNAL_SERVER_ERROR);
            }
            builder
                .status(StatusCode::PARTIAL_CONTENT)
                .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{size}"))
                .header(header::CONTENT_LENGTH, buf.len())
                .body(buf)
        }
        _ => {
            let mut buf = Vec::with_capacity(size as usize);
            if file.read_to_end(&mut buf).is_err() {
                return error(StatusCode::INTERNAL_SERVER_ERROR);
            }
            builder.status(StatusCode::OK).header(header::CONTENT_LENGTH, buf.len()).body(buf)
        }
    };
    result.unwrap_or_else(|_| error(StatusCode::INTERNAL_SERVER_ERROR))
}

/// Bounded pool for media:// requests (see lib.rs).
pub fn pool() -> &'static rayon::ThreadPool {
    static POOL: std::sync::OnceLock<rayon::ThreadPool> = std::sync::OnceLock::new();
    POOL.get_or_init(|| {
        rayon::ThreadPoolBuilder::new()
            .num_threads(6)
            .thread_name(|i| format!("media-proto-{i}"))
            .build()
            .expect("media protocol thread pool")
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranges() {
        assert_eq!(parse_range("bytes=0-99", 1000), Some((0, 99)));
        assert_eq!(parse_range("bytes=500-", 1000), Some((500, 999)));
        assert_eq!(parse_range("bytes=-100", 1000), Some((900, 999)));
        assert_eq!(parse_range("bytes=2000-", 1000), None);
    }

    #[test]
    fn unsatisfiable_range_keeps_cors_header() {
        let tmp = std::env::temp_dir().join(format!("aiomm-proto-416-{}", uuid::Uuid::new_v4()));
        let data_dir = tmp.join("data");
        let media_dir = tmp.join("media");
        std::fs::create_dir_all(&data_dir).unwrap();
        std::fs::create_dir_all(&media_dir).unwrap();
        let photo = media_dir.join("small.jpg");
        std::fs::write(&photo, "0123456789").unwrap();
        let state = AppState::new(crate::db::open(&data_dir.join("test.db")).unwrap(), data_dir).unwrap();
        state.allow_path(&media_dir).unwrap();
        let encoded = percent_encoding::utf8_percent_encode(&photo.canonicalize().unwrap().to_string_lossy(), percent_encoding::NON_ALPHANUMERIC).to_string();
        let req = Request::builder().uri(format!("http://media.localhost/{encoded}")).header(header::RANGE, "bytes=100-").body(Vec::new()).unwrap();
        let res = handle(req, &state);
        assert_eq!(res.status(), StatusCode::RANGE_NOT_SATISFIABLE);
        assert_eq!(res.headers().get("Access-Control-Allow-Origin").and_then(|v| v.to_str().ok()), Some("*"));
        assert_eq!(res.headers().get(header::CONTENT_RANGE).and_then(|v| v.to_str().ok()), Some("bytes */10"));
        std::fs::remove_dir_all(&tmp).ok();
    }

    #[test]
    fn dynamic_whitelist_allows_session_and_rejects_unauthorized() {
        let tmp = std::env::temp_dir().join(format!("aiomm-proto-{}", uuid::Uuid::new_v4()));
        let data_dir = tmp.join("data");
        let external_dir = tmp.join("external");
        let unauthorized_dir = tmp.join("unauth");
        std::fs::create_dir_all(&data_dir).unwrap();
        std::fs::create_dir_all(&external_dir).unwrap();
        std::fs::create_dir_all(&unauthorized_dir).unwrap();

        let allowed_photo = external_dir.join("photo.jpg");
        let unauth_photo = unauthorized_dir.join("secret.jpg");
        std::fs::write(&allowed_photo, "photo data").unwrap();
        std::fs::write(&unauth_photo, "secret data").unwrap();

        let conn = crate::db::open(&data_dir.join("test.db")).unwrap();
        let state = AppState::new(conn, data_dir).unwrap();

        // Initially, external_dir is not whitelisted
        assert!(!state.is_path_allowed(&allowed_photo));
        assert!(!state.is_path_allowed(&unauth_photo));

        // After user picks external_dir in SourcePicker / dialog
        state.allow_path(&external_dir).unwrap();
        assert!(state.is_path_allowed(&allowed_photo));
        // unauthorized file remains blocked
        assert!(!state.is_path_allowed(&unauth_photo));

        // Path traversal is blocked
        let traversal = external_dir.join("../unauth/secret.jpg");
        assert!(!state.is_path_allowed(&traversal));

        std::fs::remove_dir_all(&tmp).ok();
    }

    #[test]
    fn model_files_only_from_data_dir_or_picked() {
        let tmp = std::env::temp_dir().join(format!("aiomm-proto-model-{}", uuid::Uuid::new_v4()));
        let data_dir = tmp.join("data");
        let media_dir = tmp.join("media");
        std::fs::create_dir_all(data_dir.join("models")).unwrap();
        std::fs::create_dir_all(&media_dir).unwrap();
        let in_media = media_dir.join("config.json");
        let in_data = data_dir.join("models").join("m.onnx");
        let picked = media_dir.join("own.onnx");
        for f in [&in_media, &in_data, &picked] {
            std::fs::write(f, "x").unwrap();
        }
        let state = AppState::new(crate::db::open(&data_dir.join("test.db")).unwrap(), data_dir).unwrap();
        state.allow_path(&media_dir).unwrap();
        // A granted media folder exposes media, not JSON/model files lying in it.
        assert!(!allowed(&in_media, &state));
        assert!(allowed(&in_data, &state));
        assert!(!allowed(&picked, &state));
        state.allow_path(&picked).unwrap();
        assert!(allowed(&picked, &state));
        std::fs::remove_dir_all(&tmp).ok();
    }
}
