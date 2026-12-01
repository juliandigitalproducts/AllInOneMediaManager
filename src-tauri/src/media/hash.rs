// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! Perceptual hashing primitives (aHash, dHash, pHash) on small RGB thumbnails.
//!
//! All hashes operate on a 64×64 RGB thumbnail that is produced either by the
//! Rust image decoder, by ffmpeg, or by the platform web view (video frames).
//! Hashes are stored as hex strings of 64-bit words so they survive JSON/SQLite
//! round-trips without precision loss.

use serde::{Deserialize, Serialize};

pub const THUMB: usize = 64;

/// A fixed-size bit hash split into 64-bit words.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct BitHash(pub Vec<u64>);

impl BitHash {
    pub fn hamming(&self, other: &BitHash) -> u32 {
        self.0
            .iter()
            .zip(other.0.iter())
            .map(|(a, b)| (a ^ b).count_ones())
            .sum()
    }

    pub fn to_hex(&self) -> String {
        self.0.iter().map(|w| format!("{w:016x}")).collect()
    }

    pub fn from_hex(s: &str) -> Option<BitHash> {
        if s.is_empty() || !s.len().is_multiple_of(16) {
            return None;
        }
        let words = (0..s.len() / 16)
            .map(|i| u64::from_str_radix(&s[i * 16..i * 16 + 16], 16).ok())
            .collect::<Option<Vec<_>>>()?;
        Some(BitHash(words))
    }

    fn from_bools(bits: &[bool]) -> BitHash {
        let mut words = vec![0u64; bits.len().div_ceil(64)];
        for (i, &b) in bits.iter().enumerate() {
            if b {
                words[i / 64] |= 1u64 << (i % 64);
            }
        }
        BitHash(words)
    }
}

/// Converts interleaved RGB (THUMB×THUMB×3) to luminance using ITU-R BT.601 weights.
pub fn rgb_to_gray(rgb: &[u8]) -> Vec<f32> {
    rgb.as_chunks::<3>()
        .0
        .iter()
        .map(|p| 0.299 * p[0] as f32 + 0.587 * p[1] as f32 + 0.114 * p[2] as f32)
        .collect()
}

/// Area-average resampling of a single-channel image.
pub fn resize_area(src: &[f32], sw: usize, sh: usize, dw: usize, dh: usize) -> Vec<f32> {
    let mut out = vec![0f32; dw * dh];
    let sx = sw as f32 / dw as f32;
    let sy = sh as f32 / dh as f32;
    for dy in 0..dh {
        let y0 = dy as f32 * sy;
        let y1 = y0 + sy;
        for dx in 0..dw {
            let x0 = dx as f32 * sx;
            let x1 = x0 + sx;
            let (mut acc, mut wsum) = (0f32, 0f32);
            let mut y = y0.floor() as usize;
            while (y as f32) < y1 && y < sh {
                let wy = (y1.min(y as f32 + 1.0) - y0.max(y as f32)).max(0.0);
                let mut x = x0.floor() as usize;
                while (x as f32) < x1 && x < sw {
                    let wx = (x1.min(x as f32 + 1.0) - x0.max(x as f32)).max(0.0);
                    acc += src[y * sw + x] * wx * wy;
                    wsum += wx * wy;
                    x += 1;
                }
                y += 1;
            }
            out[dy * dw + dx] = if wsum > 0.0 { acc / wsum } else { 0.0 };
        }
    }
    out
}

/// Average hash: 8×8 means compared to the global mean.
pub fn ahash(gray: &[f32]) -> BitHash {
    let small = resize_area(gray, THUMB, THUMB, 8, 8);
    let mean = small.iter().sum::<f32>() / small.len() as f32;
    BitHash::from_bools(&small.iter().map(|&v| v > mean).collect::<Vec<_>>())
}

/// Difference hash: 9×8 grid, each bit says whether a pixel is brighter than its right neighbour.
pub fn dhash(gray: &[f32]) -> BitHash {
    let small = resize_area(gray, THUMB, THUMB, 9, 8);
    let mut bits = Vec::with_capacity(64);
    for y in 0..8 {
        for x in 0..8 {
            bits.push(small[y * 9 + x] > small[y * 9 + x + 1]);
        }
    }
    BitHash::from_bools(&bits)
}

fn dct_matrix(n: usize) -> Vec<f32> {
    let mut m = vec![0f32; n * n];
    for u in 0..n {
        let scale = if u == 0 { (1.0 / n as f32).sqrt() } else { (2.0 / n as f32).sqrt() };
        for x in 0..n {
            m[u * n + x] = scale
                * ((std::f32::consts::PI * (2 * x + 1) as f32 * u as f32) / (2 * n) as f32).cos();
        }
    }
    m
}

/// Perceptual hash: 2-D DCT-II of a downscaled image; the lowest `size×size`
/// frequencies (without the DC term) are compared to their median.
/// `size` = 8 → 64-bit hash from a 32×32 DCT; `size` = 16 → 256-bit hash from a 64×64 DCT.
pub fn phash(gray: &[f32], size: usize) -> BitHash {
    let n = if size >= 16 { 64 } else { 32 };
    let size = size.min(n / 2);
    let img = if n == THUMB { gray.to_vec() } else { resize_area(gray, THUMB, THUMB, n, n) };
    let m = dct_matrix(n);
    // rows
    let mut tmp = vec![0f32; n * n];
    for y in 0..n {
        for u in 0..size {
            let mut s = 0f32;
            for x in 0..n {
                s += m[u * n + x] * img[y * n + x];
            }
            tmp[y * n + u] = s;
        }
    }
    // columns (only the low frequencies are needed)
    let mut coeffs = Vec::with_capacity(size * size);
    for v in 0..size {
        for u in 0..size {
            let mut s = 0f32;
            for y in 0..n {
                s += m[v * n + y] * tmp[y * n + u];
            }
            coeffs.push(s);
        }
    }
    let mut sorted: Vec<f32> = coeffs[1..].to_vec();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let median = sorted[sorted.len() / 2];
    BitHash::from_bools(&coeffs.iter().map(|&c| c > median).collect::<Vec<_>>())
}

/// The 8 dihedral transforms (rotations/mirrors) of a square gray image.
pub fn dihedral(gray: &[f32]) -> Vec<Vec<f32>> {
    let n = THUMB;
    let at = |x: usize, y: usize| gray[y * n + x];
    let mut out = Vec::with_capacity(8);
    for t in 0..8 {
        let mut v = vec![0f32; n * n];
        for y in 0..n {
            for x in 0..n {
                let (sx, sy) = match t {
                    0 => (x, y),
                    1 => (y, n - 1 - x),         // rot 90
                    2 => (n - 1 - x, n - 1 - y), // rot 180
                    3 => (n - 1 - y, x),         // rot 270
                    4 => (n - 1 - x, y),         // mirror
                    5 => (y, x),                 // transpose
                    6 => (x, n - 1 - y),         // flip vertical
                    _ => (n - 1 - y, n - 1 - x), // anti-transpose
                };
                v[y * n + x] = at(sx, sy);
            }
        }
        out.push(v);
    }
    out
}

/// Mean colour and mean luminance of an RGB thumbnail.
pub fn mean_rgb(rgb: &[u8]) -> [f32; 3] {
    let mut acc = [0f64; 3];
    for p in rgb.as_chunks::<3>().0 {
        for c in 0..3 {
            acc[c] += p[c] as f64;
        }
    }
    let n = (rgb.len() / 3).max(1) as f64;
    [(acc[0] / n) as f32, (acc[1] / n) as f32, (acc[2] / n) as f32]
}

/// Standard deviation of luminance – near zero for flat (black/white) frames.
pub fn luma_stddev(gray: &[f32]) -> f32 {
    let n = gray.len() as f32;
    let mean = gray.iter().sum::<f32>() / n;
    (gray.iter().map(|v| (v - mean).powi(2)).sum::<f32>() / n).sqrt()
}

/// Variance of the 3×3 Laplacian – a classic focus/sharpness measure.
pub fn laplacian_variance(gray: &[f32], w: usize, h: usize) -> f32 {
    if w < 3 || h < 3 {
        return 0.0;
    }
    let mut vals = Vec::with_capacity((w - 2) * (h - 2));
    for y in 1..h - 1 {
        for x in 1..w - 1 {
            let c = gray[y * w + x];
            let l = gray[y * w + x - 1] + gray[y * w + x + 1] + gray[(y - 1) * w + x]
                + gray[(y + 1) * w + x]
                - 4.0 * c;
            vals.push(l);
        }
    }
    let n = vals.len() as f32;
    let mean = vals.iter().sum::<f32>() / n;
    vals.iter().map(|v| (v - mean).powi(2)).sum::<f32>() / n
}

/// Signature of one still image or one video frame.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct FrameSig {
    #[serde(default)]
    pub t: f32,
    pub ph: String,
    pub ph16: String,
    pub dh: String,
    pub ah: String,
    /// pHash of the 8 dihedral transforms (index 0 = identity).
    #[serde(default)]
    pub ph_t: Vec<String>,
    pub rgb: [f32; 3],
    pub luma: f32,
    pub flat: f32,
}

pub fn frame_signature(rgb: &[u8], t: f32, with_transforms: bool) -> FrameSig {
    let gray = rgb_to_gray(rgb);
    let ph_t = if with_transforms {
        dihedral(&gray).iter().map(|g| phash(g, 8).to_hex()).collect()
    } else {
        Vec::new()
    };
    let mean = gray.iter().sum::<f32>() / gray.len() as f32;
    FrameSig {
        t,
        ph: phash(&gray, 8).to_hex(),
        ph16: phash(&gray, 16).to_hex(),
        dh: dhash(&gray).to_hex(),
        ah: ahash(&gray).to_hex(),
        ph_t,
        rgb: mean_rgb(rgb),
        luma: mean,
        flat: luma_stddev(&gray),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A textured test scene (smooth ramps are degenerate for pHash because
    /// most DCT coefficients are ~0 and the median becomes noise).
    fn gradient(shift: u8) -> Vec<u8> {
        let mut v = Vec::with_capacity(THUMB * THUMB * 3);
        for y in 0..THUMB {
            for x in 0..THUMB {
                let t = (x as f32 * 0.31).sin() * (y as f32 * 0.17).cos() * 60.0 + ((x / 16 + y / 16) % 2) as f32 * 40.0;
                let g = (t + 100.0) as u8 + shift;
                v.extend_from_slice(&[g, g / 2, 255 - g]);
            }
        }
        v
    }

    #[test]
    fn different_images_are_far() {
        let a = frame_signature(&gradient(0), 0.0, false);
        let mut flipped = gradient(0);
        flipped.reverse();
        let b = frame_signature(&flipped, 0.0, false);
        let d = BitHash::from_hex(&a.ph).unwrap().hamming(&BitHash::from_hex(&b.ph).unwrap());
        assert!(d > 10, "distance {d}");
    }

    #[test]
    fn identical_images_have_zero_distance() {
        let a = frame_signature(&gradient(0), 0.0, false);
        let b = frame_signature(&gradient(0), 0.0, false);
        assert_eq!(BitHash::from_hex(&a.ph).unwrap().hamming(&BitHash::from_hex(&b.ph).unwrap()), 0);
    }

    #[test]
    fn slight_brightness_change_is_close() {
        let a = frame_signature(&gradient(0), 0.0, false);
        let b = frame_signature(&gradient(4), 0.0, false);
        let d = BitHash::from_hex(&a.ph).unwrap().hamming(&BitHash::from_hex(&b.ph).unwrap());
        assert!(d <= 10, "distance {d}");
    }

    #[test]
    fn hex_roundtrip() {
        let h = BitHash(vec![0xdead_beef, u64::MAX]);
        assert_eq!(BitHash::from_hex(&h.to_hex()), Some(h));
    }

    #[test]
    fn dihedral_identity_matches() {
        let g = rgb_to_gray(&gradient(0));
        let t = dihedral(&g);
        assert_eq!(t[0], g);
        assert_eq!(phash(&t[0], 8), phash(&g, 8));
    }
}
