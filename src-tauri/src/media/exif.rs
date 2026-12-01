// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! EXIF reading via `kamadak-exif` (BSD-2-Clause, © KAMADA Ken'ichi) and
//! date recovery from common camera / messenger file-name patterns.

use chrono::{NaiveDate, NaiveDateTime, TimeZone, Utc};
use regex::Regex;
use std::io::BufReader;
use std::path::Path;
use std::sync::OnceLock;

#[derive(Debug, Default, Clone)]
pub struct ExifInfo {
    pub taken_at: Option<i64>,
    pub camera: Option<String>,
    pub gps: Option<(f64, f64)>,
    /// EXIF orientation 1..=8
    pub orientation: u32,
}

pub fn read(path: &Path) -> ExifInfo {
    let mut info = ExifInfo { orientation: 1, ..Default::default() };
    let Ok(file) = std::fs::File::open(path) else { return info };
    let Ok(ex) = exif::Reader::new().read_from_container(&mut BufReader::new(file)) else {
        return info;
    };
    let get = |tag| ex.get_field(tag, exif::In::PRIMARY);
    for tag in [exif::Tag::DateTimeOriginal, exif::Tag::DateTimeDigitized, exif::Tag::DateTime] {
        if let Some(f) = get(tag) {
            if let exif::Value::Ascii(ref v) = f.value {
                if let Some(ts) = v.first().and_then(|b| parse_exif_datetime(b)) {
                    info.taken_at = Some(ts);
                    break;
                }
            }
        }
    }
    let make = get(exif::Tag::Make).map(|f| f.display_value().to_string().trim_matches('"').trim().to_string());
    let model = get(exif::Tag::Model).map(|f| f.display_value().to_string().trim_matches('"').trim().to_string());
    info.camera = match (make, model) {
        (Some(ma), Some(mo)) if mo.starts_with(&ma) => Some(mo),
        (Some(ma), Some(mo)) => Some(format!("{ma} {mo}")),
        (a, b) => a.or(b),
    }
    .filter(|s| !s.is_empty());
    if let Some(o) = get(exif::Tag::Orientation).and_then(|f| f.value.get_uint(0)) {
        info.orientation = o.clamp(1, 8);
    }
    let coord = |vt, rt| -> Option<f64> {
        let v = get(vt)?;
        let r = get(rt)?.display_value().to_string();
        if let exif::Value::Rational(ref parts) = v.value {
            if parts.len() >= 3 {
                let d = parts[0].to_f64() + parts[1].to_f64() / 60.0 + parts[2].to_f64() / 3600.0;
                let neg = r.contains('S') || r.contains('W');
                return Some(if neg { -d } else { d });
            }
        }
        None
    };
    if let (Some(lat), Some(lon)) = (
        coord(exif::Tag::GPSLatitude, exif::Tag::GPSLatitudeRef),
        coord(exif::Tag::GPSLongitude, exif::Tag::GPSLongitudeRef),
    ) {
        if lat.abs() > 1e-6 || lon.abs() > 1e-6 {
            info.gps = Some((lat, lon));
        }
    }
    info
}

fn parse_exif_datetime(b: &[u8]) -> Option<i64> {
    let s = std::str::from_utf8(b).ok()?.trim();
    NaiveDateTime::parse_from_str(s, "%Y:%m:%d %H:%M:%S")
        .ok()
        .map(|dt| Utc.from_utc_datetime(&dt).timestamp())
}

fn name_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?x)
            (?P<y>(?:19|20)\d{2})[-_.]?(?P<m>\d{2})[-_.]?(?P<d>\d{2})
            (?:[\sT_-]*(?P<H>\d{2})[-_.:h]?(?P<M>\d{2})[-_.:m]?(?P<S>\d{2}))?
        ")
        .expect("static regex")
    })
}

/// Recovers a capture timestamp from names like `IMG_20210305_123456.jpg`,
/// `IMG-20210305-WA0001.jpg`, `PXL_20210305_123456789.mp4`,
/// `Screenshot_2021-03-05-12-34-56.png` or `2021-03-05 12.34.56.jpg`.
pub fn date_from_filename(name: &str) -> Option<i64> {
    for c in name_regex().captures_iter(name) {
        let num = |k: &str| c.name(k).and_then(|m| m.as_str().parse::<u32>().ok());
        let (y, m, d) = (num("y")? as i32, num("m")?, num("d")?);
        let Some(date) = NaiveDate::from_ymd_opt(y, m, d) else { continue };
        let (h, mi, s) = (num("H").unwrap_or(12), num("M").unwrap_or(0), num("S").unwrap_or(0));
        let dt = date.and_hms_opt(h, mi, s).or_else(|| date.and_hms_opt(12, 0, 0))?;
        let ts = Utc.from_utc_datetime(&dt).timestamp();
        if ts < Utc::now().timestamp() + 86_400 {
            return Some(ts);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filename_patterns() {
        let ts = |s: &str| date_from_filename(s).map(|t| Utc.timestamp_opt(t, 0).unwrap().format("%Y-%m-%d %H:%M:%S").to_string());
        assert_eq!(ts("IMG_20210305_123456.jpg").as_deref(), Some("2021-03-05 12:34:56"));
        assert_eq!(ts("IMG-20210305-WA0001.jpg").as_deref(), Some("2021-03-05 12:00:00"));
        assert_eq!(ts("Screenshot_2021-03-05-12-34-56.png").as_deref(), Some("2021-03-05 12:34:56"));
        assert_eq!(ts("2019-12-24 18.30.00.jpg").as_deref(), Some("2019-12-24 18:30:00"));
        assert_eq!(ts("holiday.jpg"), None);
        assert_eq!(ts("IMG_20211399_000000.jpg"), None);
    }
}
