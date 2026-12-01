// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! Lossless JPEG metadata stripping by removing APPn/COM segments.
//! The compressed image data is copied byte-for-byte; no re-encoding happens.

use crate::error::{AppError, AppResult};

/// Which segments to drop.
#[derive(Clone, Copy, Debug)]
pub struct StripOptions {
    pub exif: bool,
    pub xmp: bool,
    pub icc: bool,
    pub comments: bool,
    pub other_app: bool,
}

pub fn strip(data: &[u8], o: StripOptions) -> AppResult<Vec<u8>> {
    if data.len() < 4 || data[0] != 0xFF || data[1] != 0xD8 {
        return Err(AppError::msg("not a JPEG"));
    }
    let mut out = Vec::with_capacity(data.len());
    out.extend_from_slice(&data[..2]);
    let mut i = 2;
    while i + 4 <= data.len() {
        if data[i] != 0xFF {
            return Err(AppError::msg("corrupt JPEG marker"));
        }
        let marker = data[i + 1];
        if marker == 0xFF {
            i += 1; // fill byte
            continue;
        }
        if marker == 0xDA {
            // Start of scan: the rest is entropy-coded data, copy verbatim.
            out.extend_from_slice(&data[i..]);
            return Ok(out);
        }
        if (0xD0..=0xD7).contains(&marker) || marker == 0x01 {
            out.extend_from_slice(&data[i..i + 2]);
            i += 2;
            continue;
        }
        let len = u16::from_be_bytes([data[i + 2], data[i + 3]]) as usize;
        if len < 2 {
            return Err(AppError::msg("invalid JPEG segment length"));
        }
        let end = i + 2 + len;
        if end > data.len() {
            return Err(AppError::msg("truncated JPEG segment"));
        }
        let payload = &data[i + 4..end];
        let drop = match marker {
            0xE1 if payload.starts_with(b"Exif\0") => o.exif,
            0xE1 if payload.starts_with(b"http://ns.adobe.com/") => o.xmp,
            0xE2 if payload.starts_with(b"ICC_PROFILE") => o.icc,
            0xFE => o.comments,
            0xE0 => false, // JFIF/JFXX header is required by some decoders
            0xE1..=0xEF => o.other_app,
            _ => false,
        };
        if !drop {
            out.extend_from_slice(&data[i..end]);
        }
        i = end;
    }
    Err(AppError::msg("JPEG without image data"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_exif_keeps_rest() {
        let exif = [b"Exif\0\0".as_slice(), &[1, 2, 3]].concat();
        let mut jpg = vec![0xFF, 0xD8];
        jpg.extend_from_slice(&[0xFF, 0xE1]);
        jpg.extend_from_slice(&((exif.len() + 2) as u16).to_be_bytes());
        jpg.extend_from_slice(&exif);
        jpg.extend_from_slice(&[0xFF, 0xDA, 0x00, 0x02, 0xAA, 0xBB, 0xFF, 0xD9]);
        let o = StripOptions { exif: true, xmp: true, icc: false, comments: true, other_app: false };
        let out = strip(&jpg, o).unwrap();
        assert_eq!(out, vec![0xFF, 0xD8, 0xFF, 0xDA, 0x00, 0x02, 0xAA, 0xBB, 0xFF, 0xD9]);
    }

    #[test]
    fn corrupt_segment_length_does_not_panic() {
        let o = StripOptions { exif: true, xmp: true, icc: false, comments: true, other_app: false };
        // Segment length 0
        let jpg_zero_len = vec![0xFF, 0xD8, 0xFF, 0xE1, 0x00, 0x00, 0xAA, 0xBB];
        assert!(strip(&jpg_zero_len, o).is_err());
        // Segment length 1
        let jpg_one_len = vec![0xFF, 0xD8, 0xFF, 0xE1, 0x00, 0x01, 0xAA, 0xBB];
        assert!(strip(&jpg_one_len, o).is_err());
    }
}
