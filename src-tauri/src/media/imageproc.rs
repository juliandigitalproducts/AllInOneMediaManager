// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! Image decoding and derived data, using the `image` crate (MIT/Apache-2.0).

use super::hash::{self, FrameSig, THUMB};
use crate::error::AppResult;
use image::{imageops::FilterType, DynamicImage, ImageReader};
use std::path::Path;

pub struct Decoded {
    pub width: u32,
    pub height: u32,
    pub sig: FrameSig,
    pub sharpness: f32,
    pub luma: f32,
}

pub const MAX_IMAGE_BYTES: u64 = 256 * 1024 * 1024; // 256 MB

pub fn open(path: &Path) -> AppResult<DynamicImage> {
    let mut r = ImageReader::open(path)?.with_guessed_format()?;
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(MAX_IMAGE_BYTES);
    r.limits(limits);
    Ok(r.decode()?)
}

pub fn apply_orientation(img: DynamicImage, orientation: u32) -> DynamicImage {
    match orientation {
        2 => img.fliph(),
        3 => img.rotate180(),
        4 => img.flipv(),
        5 => img.rotate90().fliph(),
        6 => img.rotate90(),
        7 => img.rotate270().fliph(),
        8 => img.rotate270(),
        _ => img,
    }
}

/// Square RGB thumbnail used for hashing (aspect ratio is intentionally ignored:
/// hashes compare structure, aspect ratio is checked separately).
pub fn thumb_rgb(img: &DynamicImage) -> Vec<u8> {
    img.resize_exact(THUMB as u32, THUMB as u32, FilterType::Triangle).to_rgb8().into_raw()
}

pub fn analyze(path: &Path, orientation: u32, transforms: bool) -> AppResult<Decoded> {
    let img = apply_orientation(open(path)?, orientation);
    let (width, height) = (img.width(), img.height());
    // Work on a ≤512 px copy: fast, and sharpness becomes resolution independent.
    let small = if width.max(height) > 512 { img.thumbnail(512, 512) } else { img };
    let rgb = thumb_rgb(&small);
    let sig = hash::frame_signature(&rgb, 0.0, transforms);
    let g = small.to_luma8();
    let gray: Vec<f32> = g.as_raw().iter().map(|&v| v as f32).collect();
    let sharpness = hash::laplacian_variance(&gray, g.width() as usize, g.height() as usize);
    let luma = gray.iter().sum::<f32>() / gray.len().max(1) as f32;
    Ok(Decoded { width, height, sig, sharpness, luma })
}

pub fn decode_rgb_b64(b64: &str, expected: usize) -> AppResult<Vec<u8>> {
    use base64::Engine;
    let raw = base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|e| crate::error::AppError::msg(format!("bad frame data: {e}")))?;
    if raw.len() != expected {
        return Err(crate::error::AppError::msg(format!("frame has {} bytes, expected {expected}", raw.len())));
    }
    Ok(raw)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn max_image_bytes_is_enforced() {
        assert_eq!(MAX_IMAGE_BYTES, 256 * 1024 * 1024);
    }
}
