// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! File type detection from magic bytes (independent of the file extension).

use std::io::Read;
use std::path::Path;

pub const IMAGE_EXT: &[&str] = &[
    "jpg", "jpeg", "jpe", "png", "gif", "webp", "bmp", "tif", "tiff", "heic", "heif", "avif",
];
pub const VIDEO_EXT: &[&str] = &[
    "mp4", "m4v", "mov", "mkv", "webm", "avi", "wmv", "mts", "m2ts", "ts", "3gp", "mpg", "mpeg", "flv",
];
pub const DOC_EXT: &[&str] = &["pdf"];

pub const AUDIO_EXT: &[&str] = &["mp3", "m4a", "aac", "wav", "flac", "ogg", "opus"];

/// Formats the Rust decoder handles natively; others are decoded by ffmpeg or the web view.
pub const RUST_DECODABLE: &[&str] = &["jpg", "jpeg", "jpe", "png", "gif", "webp", "bmp", "tif", "tiff"];

pub fn kind_of_ext(ext: &str) -> Option<&'static str> {
    let e = ext.to_ascii_lowercase();
    if IMAGE_EXT.contains(&e.as_str()) {
        Some("image")
    } else if VIDEO_EXT.contains(&e.as_str()) {
        Some("video")
    } else if AUDIO_EXT.contains(&e.as_str()) {
        Some("audio")
    } else if DOC_EXT.contains(&e.as_str()) {
        Some("document")
    } else {
        None
    }
}

/// Returns the canonical extension that matches the file's actual content.
pub fn sniff(path: &Path) -> Option<&'static str> {
    let mut buf = [0u8; 32];
    let n = std::fs::File::open(path).and_then(|mut f| f.read(&mut buf)).ok()?;
    sniff_bytes(&buf[..n])
}

pub fn sniff_bytes(b: &[u8]) -> Option<&'static str> {
    let starts = |sig: &[u8]| b.len() >= sig.len() && &b[..sig.len()] == sig;
    if starts(b"%PDF") {
        return Some("pdf");
    }
    if starts(&[0xFF, 0xD8, 0xFF]) {
        return Some("jpg");
    }
    if starts(&[0x89, b'P', b'N', b'G']) {
        return Some("png");
    }
    if starts(b"GIF8") {
        return Some("gif");
    }
    if starts(b"BM") && b.len() > 14 {
        return Some("bmp");
    }
    if starts(b"II*\0") || starts(b"MM\0*") {
        return Some("tif");
    }
    if starts(&[0x1A, 0x45, 0xDF, 0xA3]) {
        // Matroska and WebM share EBML; the doctype is usually within the first bytes.
        return Some(if b.windows(4).any(|w| w == b"webm") { "webm" } else { "mkv" });
    }
    if starts(&[0x30, 0x26, 0xB2, 0x75]) {
        return Some("wmv");
    }
    if starts(b"fLaC") {
        return Some("flac");
    }
    if starts(b"OggS") {
        return Some("ogg");
    }
    if starts(b"ID3") || starts(&[0xFF, 0xFB]) || starts(&[0xFF, 0xF3]) {
        return Some("mp3");
    }
    if starts(b"RIFF") && b.len() >= 12 {
        return match &b[8..12] {
            b"WEBP" => Some("webp"),
            b"AVI " => Some("avi"),
            b"WAVE" => Some("wav"),
            _ => None,
        };
    }
    if b.len() >= 12 && &b[4..8] == b"ftyp" {
        return Some(match &b[8..12] {
            b"heic" | b"heix" | b"hevc" | b"heim" | b"heis" | b"mif1" | b"msf1" => "heic",
            b"avif" | b"avis" => "avif",
            b"qt  " => "mov",
            b"M4A " | b"M4B " => "m4a",
            b"3gp4" | b"3gp5" | b"3gp6" | b"3g2a" => "3gp",
            _ => "mp4",
        });
    }
    if b.first() == Some(&0x47) {
        return Some("ts");
    }
    None
}

/// Whether two extensions denote the same container family (jpg ≙ jpeg, mp4 ≙ m4v …).
pub fn same_family(a: &str, b: &str) -> bool {
    fn norm(e: &str) -> String {
        let e = e.to_ascii_lowercase();
        match e.as_str() {
            "jpeg" | "jpe" => "jpg".into(),
            "tiff" => "tif".into(),
            "heif" => "heic".into(),
            "m4v" | "mov" | "3gp" => "mp4".into(),
            "mts" | "m2ts" => "ts".into(),
            "mpeg" => "mpg".into(),
            "opus" => "ogg".into(),
            _ => e,
        }
    }
    norm(a) == norm(b)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_common_formats() {
        assert_eq!(sniff_bytes(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("jpg"));
        assert_eq!(sniff_bytes(b"\x89PNG\r\n\x1a\n"), Some("png"));
        assert_eq!(sniff_bytes(b"RIFF\0\0\0\0WEBPVP8 "), Some("webp"));
        assert_eq!(sniff_bytes(b"\0\0\0\x18ftypheic\0\0\0\0"), Some("heic"));
        assert_eq!(sniff_bytes(b"\0\0\0\x18ftypisom\0\0\0\0"), Some("mp4"));
    }

    #[test]
    fn families() {
        assert!(same_family("JPEG", "jpg"));
        assert!(same_family("mov", "mp4"));
        assert!(!same_family("png", "jpg"));
    }
}
