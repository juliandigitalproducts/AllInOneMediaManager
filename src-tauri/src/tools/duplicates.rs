// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! Duplicate and near-duplicate detection for images and videos.
//!
//! Stage 1 (exact): identical size → full BLAKE3 hash → identical bytes.
//! Stage 2 (perceptual): Hamming distance between perceptual hashes, refined by
//! aspect ratio, colour, file-size and duration constraints.
//! Stage 3 (optional AI): pairs in a configurable "uncertainty band" above the
//! threshold are returned for verification by a vision model; confirmed pairs
//! are fed back via `confirmed`.

use crate::db::{self, MediaItem};
use crate::error::{AppError, AppResult};
use crate::media::hash::{BitHash, FrameSig};
use crate::scan::{full_hash, VideoSig};
use crate::state::AppState;
use rayon::prelude::*;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};
use std::path::Path;
use tauri::{AppHandle, Manager, Runtime};

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DupOptions {
    pub roots: Vec<String>,
    pub images: bool,
    pub videos: bool,
    pub exact_only: bool,
    /// "phash" | "phash16" | "dhash" | "ahash" | "combined"
    pub algorithm: String,
    pub image_max_distance: u32,
    pub rotation_invariant: bool,
    pub aspect_tolerance: f64,
    pub color_tolerance: f64,
    pub size_tolerance_pct: f64,
    pub video_max_distance: u32,
    pub video_min_match: f64,
    pub duration_tolerance_s: f64,
    pub duration_tolerance_pct: f64,
    pub video_size_tolerance_pct: f64,
    /// "aligned" | "best"
    pub alignment: String,
    pub ignore_flat_frames: bool,
    pub flat_threshold: f32,
    pub ai_band: u32,
    pub confirmed: Vec<(i64, i64)>,
    pub rejected: Vec<(i64, i64)>,
    pub keep_rules: Vec<String>,
    pub preferred_folders: Vec<String>,
    /// UltraFast: compare only pairs whose pHash shares a 16-bit band (finds every
    /// pair up to distance 3, most up to ~6) and videos of similar length.
    pub ultra_fast: bool,
}

impl Default for DupOptions {
    fn default() -> Self {
        Self {
            roots: Vec::new(),
            images: true,
            videos: true,
            exact_only: false,
            algorithm: "phash".into(),
            image_max_distance: 6,
            rotation_invariant: false,
            aspect_tolerance: 0.03,
            color_tolerance: 30.0,
            size_tolerance_pct: 0.0,
            video_max_distance: 10,
            video_min_match: 0.7,
            duration_tolerance_s: 2.0,
            duration_tolerance_pct: 2.0,
            video_size_tolerance_pct: 0.0,
            alignment: "best".into(),
            ignore_flat_frames: true,
            flat_threshold: 6.0,
            ai_band: 0,
            confirmed: Vec::new(),
            rejected: Vec::new(),
            keep_rules: vec!["resolution".into(), "size".into(), "oldest".into()],
            preferred_folders: Vec::new(),
            ultra_fast: false,
        }
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GroupItem {
    pub media: MediaItem,
    pub keep: bool,
    /// Distance to the group's keeper (perceptual units out of 64; 0 = identical).
    pub distance: f64,
    /// Size of this file relative to the keeper in percent (−50 = half as big, +100 = twice as big).
    pub size_delta_pct: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Group {
    pub kind: String,
    pub exact: bool,
    pub ai_confirmed: bool,
    pub items: Vec<GroupItem>,
    pub reclaimable: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UncertainPair {
    pub a: MediaItem,
    pub b: MediaItem,
    pub distance: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DupResult {
    pub groups: Vec<Group>,
    pub uncertain: Vec<UncertainPair>,
    pub compared: usize,
    pub missing_signatures: usize,
    pub reclaimable: i64,
}

struct Candidate {
    item: MediaItem,
    img: Option<FrameSig>,
    vid: Option<VideoSig>,
}

struct UnionFind(Vec<usize>);

impl UnionFind {
    fn new(n: usize) -> Self {
        Self((0..n).collect())
    }
    fn find(&mut self, x: usize) -> usize {
        let mut r = x;
        while self.0[r] != r {
            r = self.0[r];
        }
        let mut c = x;
        while self.0[c] != r {
            let next = self.0[c];
            self.0[c] = r;
            c = next;
        }
        r
    }
    fn union(&mut self, a: usize, b: usize) {
        let (ra, rb) = (self.find(a), self.find(b));
        if ra != rb {
            self.0[rb] = ra;
        }
    }
}

fn h(s: &str) -> BitHash {
    BitHash::from_hex(s).unwrap_or(BitHash(vec![0]))
}

fn size_delta_pct(a: i64, b: i64) -> f64 {
    let (lo, hi) = (a.min(b) as f64, a.max(b) as f64);
    if lo <= 0.0 {
        return 100.0;
    }
    (hi - lo) / lo * 100.0
}

/// Signed size difference of [other] relative to [keeper], for display. `size_delta_pct` divides by the smaller file
/// (right for the symmetric tolerance check), which showed a file a seventh of the keeper's size as "−640 %".
fn size_vs_keeper_pct(keeper: i64, other: i64) -> f64 {
    if keeper <= 0 {
        return 0.0;
    }
    (other - keeper) as f64 / keeper as f64 * 100.0
}

/// Distance normalised to a 64-bit scale.
fn image_distance(a: &FrameSig, b: &FrameSig, o: &DupOptions) -> f64 {
    let ph = |x: &FrameSig, y: &FrameSig| -> f64 {
        if o.rotation_invariant && !x.ph_t.is_empty() {
            let yb = h(&y.ph);
            x.ph_t.iter().map(|t| h(t).hamming(&yb)).min().unwrap_or(64) as f64
        } else {
            h(&x.ph).hamming(&h(&y.ph)) as f64
        }
    };
    match o.algorithm.as_str() {
        "phash16" => h(&a.ph16).hamming(&h(&b.ph16)) as f64 / 4.0,
        "dhash" => h(&a.dh).hamming(&h(&b.dh)) as f64,
        "ahash" => h(&a.ah).hamming(&h(&b.ah)) as f64,
        "combined" => (ph(a, b) + h(&a.dh).hamming(&h(&b.dh)) as f64) / 2.0,
        _ => ph(a, b),
    }
}

fn aspect(m: &MediaItem) -> Option<f64> {
    match (m.width, m.height) {
        (Some(w), Some(hh)) if w > 0 && hh > 0 => {
            let r = w as f64 / hh as f64;
            Some(if r < 1.0 { 1.0 / r } else { r })
        }
        _ => None,
    }
}

fn image_constraints_ok(a: &Candidate, b: &Candidate, o: &DupOptions) -> bool {
    if o.aspect_tolerance > 0.0 {
        if let (Some(x), Some(y)) = (aspect(&a.item), aspect(&b.item)) {
            if (x - y).abs() / x.max(y) > o.aspect_tolerance {
                return false;
            }
        }
    }
    if o.color_tolerance > 0.0 {
        if let (Some(x), Some(y)) = (&a.img, &b.img) {
            let d = ((x.rgb[0] - y.rgb[0]).powi(2) + (x.rgb[1] - y.rgb[1]).powi(2) + (x.rgb[2] - y.rgb[2]).powi(2)).sqrt();
            if d as f64 > o.color_tolerance {
                return false;
            }
        }
    }
    o.size_tolerance_pct <= 0.0 || size_delta_pct(a.item.size, b.item.size) <= o.size_tolerance_pct
}

/// Returns (match ratio, median distance) of two video signatures.
fn video_match(a: &VideoSig, b: &VideoSig, o: &DupOptions, max_d: u32) -> (f64, f64) {
    let usable = |v: &VideoSig| -> Vec<BitHash> {
        let all: Vec<&FrameSig> = v.frames.iter().collect();
        let kept: Vec<&FrameSig> = if o.ignore_flat_frames {
            all.iter().copied().filter(|f| f.flat >= o.flat_threshold).collect()
        } else {
            all.clone()
        };
        let chosen = if kept.len() * 3 >= all.len() { kept } else { all };
        chosen.iter().map(|f| h(&f.ph)).collect()
    };
    let (fa, fb) = (usable(a), usable(b));
    if fa.is_empty() || fb.is_empty() {
        return (0.0, 64.0);
    }
    let mut dists: Vec<u32> = if o.alignment == "aligned" && fa.len() == fb.len() {
        fa.iter().zip(fb.iter()).map(|(x, y)| x.hamming(y)).collect()
    } else {
        let one_way = |p: &[BitHash], q: &[BitHash]| -> Vec<u32> {
            p.iter().map(|x| q.iter().map(|y| x.hamming(y)).min().unwrap_or(64)).collect()
        };
        let mut d = one_way(&fa, &fb);
        d.extend(one_way(&fb, &fa));
        d
    };
    let ratio = dists.iter().filter(|&&d| d <= max_d).count() as f64 / dists.len() as f64;
    dists.sort_unstable();
    (ratio, dists[dists.len() / 2] as f64)
}

fn duration_ok(a: &MediaItem, b: &MediaItem, o: &DupOptions) -> bool {
    match (a.duration, b.duration) {
        (Some(x), Some(y)) => {
            let tol = o.duration_tolerance_s.max(o.duration_tolerance_pct / 100.0 * x.max(y));
            (x - y).abs() <= tol
        }
        _ => true,
    }
}

fn keep_cmp(a: &MediaItem, b: &MediaItem, o: &DupOptions) -> Ordering {
    // Ordering::Less means `a` is the better keeper.
    // N5: "/Fotos" must not match "/Fotos-alt" – compare with a trailing separator.
    let pref = |m: &MediaItem| {
        o.preferred_folders.iter().any(|f| !f.is_empty() && m.path.starts_with(crate::db::with_trailing_sep(f).as_str()))
    };
    for rule in &o.keep_rules {
        let c = match rule.as_str() {
            "preferred" => pref(b).cmp(&pref(a)),
            "resolution" => (b.width.unwrap_or(0) * b.height.unwrap_or(0)).cmp(&(a.width.unwrap_or(0) * a.height.unwrap_or(0))),
            "size" => b.size.cmp(&a.size),
            "smallest" => a.size.cmp(&b.size),
            "bitrate" => {
                let br = |m: &MediaItem| m.size as f64 / m.duration.unwrap_or(1.0).max(0.1);
                br(b).partial_cmp(&br(a)).unwrap_or(Ordering::Equal)
            }
            "sharpness" => b.sharpness.unwrap_or(0.0).partial_cmp(&a.sharpness.unwrap_or(0.0)).unwrap_or(Ordering::Equal),
            "oldest" => a.taken_at.unwrap_or_else(|| super::library::wall_clock(a.mtime)).cmp(&b.taken_at.unwrap_or_else(|| super::library::wall_clock(b.mtime))),
            "newest" => b.taken_at.unwrap_or_else(|| super::library::wall_clock(b.mtime)).cmp(&a.taken_at.unwrap_or_else(|| super::library::wall_clock(a.mtime))),
            "metadata" => (b.taken_at.is_some() as u8 + b.camera.is_some() as u8 + b.gps_lat.is_some() as u8)
                .cmp(&(a.taken_at.is_some() as u8 + a.camera.is_some() as u8 + a.gps_lat.is_some() as u8)),
            "shortpath" => a.path.len().cmp(&b.path.len()),
            _ => Ordering::Equal,
        };
        if c != Ordering::Equal {
            return c;
        }
    }
    a.path.cmp(&b.path)
}

/// Bucket key of the four 16-bit bands of a 64-bit pHash (pigeonhole: two hashes
/// within distance 3 always share at least one band).
fn bands(hex: &str) -> [u16; 4] {
    let v = h(hex).0.first().copied().unwrap_or(0);
    [v as u16, (v >> 16) as u16, (v >> 32) as u16, (v >> 48) as u16]
}

/// Candidate pairs for UltraFast: images by shared pHash band, videos by length.
fn fast_pairs(c: &[Candidate], o: &DupOptions) -> Vec<(usize, usize)> {
    let mut set: HashSet<(usize, usize)> = HashSet::new();
    let mut buckets: HashMap<(usize, u16), Vec<usize>> = HashMap::new();
    for (i, x) in c.iter().enumerate() {
        if let Some(sig) = &x.img {
            // With rotation invariance every dihedral variant is bucketed as well.
            let keys: Vec<&String> = if o.rotation_invariant && !sig.ph_t.is_empty() { sig.ph_t.iter().collect() } else { vec![&sig.ph] };
            for k in keys {
                for (b, v) in bands(k).into_iter().enumerate() {
                    buckets.entry((b, v)).or_default().push(i);
                }
            }
        }
    }
    for list in buckets.values() {
        // Huge buckets are flat/blank images; capping them keeps the pass linear.
        for (k, &i) in list.iter().enumerate().take(400) {
            for &j in list.iter().skip(k + 1).take(400) {
                if i != j {
                    set.insert((i.min(j), i.max(j)));
                }
            }
        }
    }
    let mut vids: Vec<usize> = (0..c.len()).filter(|&i| c[i].vid.is_some()).collect();
    vids.sort_by(|&a, &b| c[a].item.duration.unwrap_or(0.0).partial_cmp(&c[b].item.duration.unwrap_or(0.0)).unwrap_or(Ordering::Equal));
    for (k, &i) in vids.iter().enumerate() {
        for &j in vids.iter().skip(k + 1) {
            if !duration_ok(&c[i].item, &c[j].item, o) {
                break;
            }
            set.insert((i.min(j), i.max(j)));
        }
    }
    set.into_iter().collect()
}

/// Groups of near-identical images (burst shots, re-saves) by pHash distance.
/// Used by UltraFast sorting: only one photo per group is sent to the AI.
#[tauri::command]
pub fn media_similar_groups(state: tauri::State<'_, AppState>, ids: Vec<i64>, max_distance: u32) -> AppResult<Vec<Vec<i64>>> {
    let conn = state.db();
    let mut stmt = conn.prepare_cached("SELECT sig FROM media WHERE id=?1 AND kind='image'")?;
    let mut c = Vec::new();
    for id in ids {
        let sig: Option<String> = stmt.query_row(params![id], |r| r.get(0)).optional()?.flatten();
        if let Some(sig) = sig.and_then(|s| serde_json::from_str::<FrameSig>(&s).ok()) {
            c.push((id, sig));
        }
    }
    Ok(similar_groups(&c, max_distance))
}

/// Core of `media_similar_groups`. Union-find over the band buckets finds the candidate components; like
/// `find` (H2), each component is then split so that a group only holds images that are directly similar to its
/// anchor (the first image in input order). Otherwise A~B and B~C would chain A and C into one group although
/// they are far apart (AIO-R12), and only one of them would be sent to the AI.
fn similar_groups(c: &[(i64, FrameSig)], max_distance: u32) -> Vec<Vec<i64>> {
    let hashes: Vec<BitHash> = c.iter().map(|(_, s)| h(&s.ph)).collect();
    let close = |i: usize, j: usize| hashes[i].hamming(&hashes[j]) <= max_distance && (c[i].1.luma - c[j].1.luma).abs() < 24.0;
    let mut buckets: HashMap<(usize, u16), Vec<usize>> = HashMap::new();
    for (i, (_, s)) in c.iter().enumerate() {
        for (b, v) in bands(&s.ph).into_iter().enumerate() {
            buckets.entry((b, v)).or_default().push(i);
        }
    }
    let mut uf = UnionFind::new(c.len());
    for list in buckets.values() {
        for (k, &i) in list.iter().enumerate().take(400) {
            for &j in list.iter().skip(k + 1).take(400) {
                if close(i, j) {
                    uf.union(i, j);
                }
            }
        }
    }
    let mut components: HashMap<usize, Vec<usize>> = HashMap::new();
    for i in 0..c.len() {
        components.entry(uf.find(i)).or_default().push(i);
    }
    let mut groups = Vec::new();
    for mut rest in components.into_values() {
        // Indices are pushed in ascending order, so rest[0] is the earliest image of the component.
        while rest.len() > 1 {
            let anchor = rest[0];
            let (members, others): (Vec<usize>, Vec<usize>) = rest[1..].iter().partition(|&&k| close(anchor, k));
            if !members.is_empty() {
                groups.push(std::iter::once(anchor).chain(members).map(|k| c[k].0).collect());
            }
            rest = others;
        }
    }
    groups
}

fn load_candidates(state: &AppState, o: &DupOptions) -> AppResult<(Vec<Candidate>, usize)> {
    let conn = state.db();
    let items = db::media_under(&conn, &o.roots)?;
    let mut stmt = conn.prepare_cached("SELECT sig, vsig FROM media WHERE id=?1")?;
    let mut out = Vec::new();
    let mut missing = 0;
    for m in items {
        if !((m.kind == "image" && o.images) || (m.kind == "video" && o.videos)) {
            continue;
        }
        let (sig, vsig): (Option<String>, Option<String>) = stmt.query_row(params![m.id], |r| Ok((r.get(0)?, r.get(1)?)))?;
        let img = sig.and_then(|s| serde_json::from_str(&s).ok());
        let vid = vsig.and_then(|s| serde_json::from_str(&s).ok());
        if img.is_none() && vid.is_none() {
            missing += 1;
        }
        out.push(Candidate { item: m, img, vid });
    }
    Ok((out, missing))
}

fn exact_pairs(state: &AppState, c: &[Candidate]) -> AppResult<Vec<(usize, usize)>> {
    let mut by_size: HashMap<i64, Vec<usize>> = HashMap::new();
    for (i, x) in c.iter().enumerate() {
        by_size.entry(x.item.size).or_default().push(i);
    }
    let mut pairs = Vec::new();
    for idx in by_size.values().filter(|v| v.len() > 1) {
        let hashes: Vec<(usize, Option<String>)> = idx
            .par_iter()
            .map(|&i| {
                // N3: the stored hash only counts while the file is unchanged since the scan (size and mtime).
                let unchanged = std::fs::metadata(&c[i].item.path)
                    .ok()
                    .map(|md| {
                        let mtime = md.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs() as i64);
                        md.len() as i64 == c[i].item.size && mtime == Some(c[i].item.mtime)
                    })
                    .unwrap_or(false);
                let cached: Option<String> = if unchanged {
                    state
                        .db()
                        .query_row("SELECT fhash FROM media WHERE id=?1", params![c[i].item.id], |r| r.get(0))
                        .ok()
                        .flatten()
                } else {
                    None
                };
                (i, cached.or_else(|| full_hash(Path::new(&c[i].item.path)).ok()))
            })
            .collect();
        let mut by_hash: HashMap<&str, Vec<usize>> = HashMap::new();
        for (i, hsh) in &hashes {
            if let Some(hs) = hsh {
                state.db().execute("UPDATE media SET fhash=?2 WHERE id=?1", params![c[*i].item.id, hs])?;
                by_hash.entry(hs.as_str()).or_default().push(*i);
            }
        }
        for g in by_hash.values().filter(|g| g.len() > 1) {
            for w in g.windows(2) {
                pairs.push((w[0], w[1]));
            }
        }
    }
    Ok(pairs)
}

pub fn find<R: Runtime>(app: &AppHandle<R>, state: &AppState, job: &crate::state::Job, o: &DupOptions) -> AppResult<DupResult> {
    let (c, missing) = load_candidates(state, o)?;
    let n = c.len();
    job.progress(app, "exact", 0, n, "");
    let exact = exact_pairs(state, &c)?;
    let exact_set: HashSet<(usize, usize)> = exact.iter().copied().collect();

    let id_index: HashMap<i64, usize> = c.iter().enumerate().map(|(i, x)| (x.item.id, i)).collect();
    let norm = |a: i64, b: i64| if a < b { (a, b) } else { (b, a) };
    let rejected: HashSet<(i64, i64)> = o.rejected.iter().map(|&(a, b)| norm(a, b)).collect();

    let mut certain: Vec<(usize, usize, f64)> = exact.iter().map(|&(a, b)| (a, b, 0.0)).collect();
    let mut uncertain: Vec<(usize, usize, f64)> = Vec::new();

    if !o.exact_only {
        job.progress(app, "compare", 0, n, "");
        let done = std::sync::atomic::AtomicUsize::new(0);
        let eval = |i: usize, j: usize| -> Option<(usize, usize, f64, bool)> {
            let (a, b) = (&c[i], &c[j]);
            if exact_set.contains(&(i, j)) || rejected.contains(&norm(a.item.id, b.item.id)) {
                return None;
            }
            match (&a.img, &b.img, &a.vid, &b.vid) {
                (Some(x), Some(y), _, _) => {
                    let d = image_distance(x, y, o);
                    (d <= (o.image_max_distance + o.ai_band) as f64 && image_constraints_ok(a, b, o)).then_some((i, j, d, d <= o.image_max_distance as f64))
                }
                (_, _, Some(x), Some(y)) => {
                    if !duration_ok(&a.item, &b.item, o)
                        || (o.video_size_tolerance_pct > 0.0 && size_delta_pct(a.item.size, b.item.size) > o.video_size_tolerance_pct)
                    {
                        return None;
                    }
                    let (ratio, med) = video_match(x, y, o, o.video_max_distance);
                    if ratio >= o.video_min_match {
                        Some((i, j, med, true))
                    } else if o.ai_band > 0 {
                        let (r2, med2) = video_match(x, y, o, o.video_max_distance + o.ai_band);
                        (r2 >= o.video_min_match).then_some((i, j, med2, false))
                    } else {
                        None
                    }
                }
                _ => None,
            }
        };
        let found: Vec<(usize, usize, f64, bool)> = if o.ultra_fast {
            let pairs = fast_pairs(&c, o);
            job.progress(app, "compare", 0, pairs.len(), "");
            pairs.into_par_iter().filter_map(|(i, j)| if job.cancelled() { None } else { eval(i, j) }).collect()
        } else {
            (0..n)
                .into_par_iter()
                .flat_map_iter(|i| {
                    let mut local = Vec::new();
                    if job.cancelled() {
                        return local.into_iter();
                    }
                    for j in i + 1..n {
                        if let Some(hit) = eval(i, j) {
                            local.push(hit);
                        }
                    }
                    let k = done.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                    if k.is_multiple_of(200) {
                        job.progress(app, "compare", k, n, "");
                    }
                    local.into_iter()
                })
                .collect()
        };
        job.check()?;
        for (i, j, d, sure) in found {
            if sure {
                certain.push((i, j, d));
            } else {
                uncertain.push((i, j, d));
            }
        }
    }

    let confirmed: HashSet<(i64, i64)> = o.confirmed.iter().map(|&(a, b)| norm(a, b)).collect();
    let mut ai_confirmed_nodes = HashSet::new();
    for &(a, b) in &confirmed {
        if let (Some(&i), Some(&j)) = (id_index.get(&a), id_index.get(&b)) {
            certain.push((i, j, -1.0));
            ai_confirmed_nodes.insert(i);
            ai_confirmed_nodes.insert(j);
        }
    }
    uncertain.retain(|&(i, j, _)| !confirmed.contains(&norm(c[i].item.id, c[j].item.id)));

    let mut uf = UnionFind::new(n);
    let mut pair_dist: HashMap<(usize, usize), f64> = HashMap::new();
    for &(i, j, d) in &certain {
        uf.union(i, j);
        pair_dist.insert((i.min(j), i.max(j)), d.max(0.0));
    }
    let mut buckets: HashMap<usize, Vec<usize>> = HashMap::new();
    for &(i, j, _) in &certain {
        for k in [i, j] {
            let r = uf.find(k);
            let v = buckets.entry(r).or_default();
            if !v.contains(&k) {
                v.push(k);
            }
        }
    }
    // H2: union-find chains A~B and B~C into one group even when A and C are far apart (bursts, pans). A group
    // only holds files that are directly similar to its keeper; the rest forms its own groups.
    let direct = |a: usize, b: usize| pair_dist.contains_key(&(a.min(b), a.max(b)));
    let mut groups: Vec<Group> = buckets
        .into_values()
        .flat_map(|mut g| {
            g.sort_by(|&x, &y| keep_cmp(&c[x].item, &c[y].item, o));
            let mut clusters: Vec<Vec<usize>> = Vec::new();
            let mut rest = g;
            while rest.len() > 1 {
                let keeper = rest[0];
                let (members, others): (Vec<usize>, Vec<usize>) = rest[1..].iter().partition(|&&k| direct(keeper, k));
                if !members.is_empty() {
                    let mut cluster = vec![keeper];
                    cluster.extend(members);
                    clusters.push(cluster);
                }
                rest = others;
            }
            clusters
        })
        .filter(|g| g.len() > 1)
        .map(|g| {
            let keeper = g[0];
            let all_exact = g.windows(2).all(|w| exact_set.contains(&(w[0].min(w[1]), w[0].max(w[1]))))
                || g.iter().skip(1).all(|&k| exact_set.contains(&(keeper.min(k), keeper.max(k))));
            let items: Vec<GroupItem> = g
                .iter()
                .map(|&k| {
                    let d = if k == keeper {
                        0.0
                    } else {
                        pair_dist.get(&(keeper.min(k), keeper.max(k))).copied().unwrap_or_else(|| {
                            match (&c[keeper].img, &c[k].img) {
                                (Some(x), Some(y)) => image_distance(x, y, o),
                                _ => -1.0,
                            }
                        })
                    };
                    GroupItem {
                        media: c[k].item.clone(),
                        keep: k == keeper,
                        distance: d,
                        size_delta_pct: size_vs_keeper_pct(c[keeper].item.size, c[k].item.size),
                    }
                })
                .collect();
            let reclaimable = items.iter().filter(|i| !i.keep).map(|i| i.media.size).sum();
            Group {
                kind: c[keeper].item.kind.clone(),
                exact: all_exact,
                ai_confirmed: g.iter().any(|k| ai_confirmed_nodes.contains(k)),
                items,
                reclaimable,
            }
        })
        .collect();
    groups.sort_by_key(|g| std::cmp::Reverse(g.reclaimable));
    let reclaimable = groups.iter().map(|g| g.reclaimable).sum();
    uncertain.sort_by(|a, b| a.2.partial_cmp(&b.2).unwrap_or(Ordering::Equal));
    Ok(DupResult {
        groups,
        uncertain: uncertain
            .into_iter()
            .map(|(i, j, d)| UncertainPair { a: c[i].item.clone(), b: c[j].item.clone(), distance: d })
            .collect(),
        compared: n,
        missing_signatures: missing,
        reclaimable,
    })
}

#[tauri::command]
pub async fn duplicates_find<R: Runtime>(app: AppHandle<R>, job: String, options: DupOptions) -> AppResult<DupResult> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let j = state.start_job(&job);
        let r = find(&app, &state, &j, &options);
        state.finish_job(&job);
        r
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn union_find_groups() {
        let mut uf = UnionFind::new(5);
        uf.union(0, 1);
        uf.union(3, 4);
        uf.union(1, 4);
        assert_eq!(uf.find(0), uf.find(3));
        assert_ne!(uf.find(2), uf.find(0));
    }

    #[test]
    fn size_delta() {
        assert!((size_delta_pct(100, 105) - 5.0).abs() < 1e-9);
        assert!((size_delta_pct(105, 100) - 5.0).abs() < 1e-9);
        assert!((size_vs_keeper_pct(1000, 250) + 75.0).abs() < 1e-9);
        assert!((size_vs_keeper_pct(1000, 2000) - 100.0).abs() < 1e-9);
        assert_eq!(size_vs_keeper_pct(0, 10), 0.0);
    }

    /// End-to-end on real media (requires ffmpeg on PATH; skipped otherwise):
    /// a video re-encoded at a higher bitrate (bigger file) and a re-compressed,
    /// down-scaled photo must be recognised as duplicates; a different clip must not.
    #[test]
    fn detects_reencoded_video_and_recompressed_photo() {
        use crate::media::{ffmpeg, imageproc};
        use crate::scan::{video_sig_ffmpeg, ScanOptions};
        let Some(ff) = ffmpeg::locate(None) else { return };
        let dir = std::env::temp_dir().join(format!("allinonemediamanager-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = |n: &str| dir.join(n).to_string_lossy().into_owned();
        let run = |args: &[&str]| ffmpeg::run(&ff, &args.iter().map(|s| s.to_string()).collect::<Vec<_>>()).unwrap();
        run(&["-f", "lavfi", "-i", "testsrc2=size=640x360:rate=25:duration=8", "-c:v", "libx264", "-b:v", "800k", &p("a.mp4")]);
        run(&["-i", &p("a.mp4"), "-c:v", "libx264", "-b:v", "1600k", &p("a_bigger.mp4")]);
        run(&["-f", "lavfi", "-i", "mandelbrot=size=640x360:rate=25", "-t", "8", "-c:v", "libx264", &p("other.mp4")]);
        let size = |n: &str| std::fs::metadata(dir.join(n)).unwrap().len() as i64;
        assert!(size("a_bigger.mp4") > size("a.mp4"), "re-encode should be larger");

        let o = ScanOptions::default();
        let sig = |n: &str| video_sig_ffmpeg(&ff, &dir.join(n), &o).unwrap().1;
        let (a, b, c) = (sig("a.mp4"), sig("a_bigger.mp4"), sig("other.mp4"));
        let opts = DupOptions::default();
        let (same, _) = video_match(&a, &b, &opts, opts.video_max_distance);
        let (diff, _) = video_match(&a, &c, &opts, opts.video_max_distance);
        assert!(same >= opts.video_min_match, "re-encoded copy ratio {same}");
        assert!(diff < opts.video_min_match, "different clip ratio {diff}");

        run(&["-f", "lavfi", "-i", "testsrc2=size=1600x1200", "-frames:v", "1", "-q:v", "2", &p("photo.jpg")]);
        run(&["-i", &p("photo.jpg"), "-vf", "scale=1200:900", "-q:v", "12", &p("photo_small.jpg")]);
        let a = imageproc::analyze(&dir.join("photo.jpg"), 1, true).unwrap().sig;
        let b = imageproc::analyze(&dir.join("photo_small.jpg"), 1, true).unwrap().sig;
        let d = image_distance(&a, &b, &opts);
        assert!(d <= opts.image_max_distance as f64, "photo distance {d}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn keeper_prefers_resolution_then_size() {
        let o = DupOptions::default();
        let a = MediaItem { width: Some(100), height: Some(100), size: 10, path: "a".into(), ..Default::default() };
        let b = MediaItem { width: Some(200), height: Some(200), size: 5, path: "b".into(), ..Default::default() };
        assert_eq!(keep_cmp(&b, &a, &o), Ordering::Less);
    }

    fn sig(ph: u64) -> FrameSig {
        let hex = BitHash(vec![ph]).to_hex();
        FrameSig { t: 0.0, ph: hex.clone(), ph16: hex.clone(), dh: hex.clone(), ah: hex, ph_t: vec![], rgb: [0.0; 3], luma: 100.0, flat: 20.0 }
    }

    #[test]
    fn similar_groups_check_against_the_anchor() {
        let base = 0x1234_5678_9abc_def0u64;
        // A~B and B~C (3 bits each, all in the low band) but A and C are 6 bits apart: no transitive group.
        let a = base;
        let b = base ^ 0b111;
        let c = base ^ 0b111_111;
        let d = !base;
        let input = vec![(1, sig(a)), (2, sig(b)), (3, sig(c)), (4, sig(d))];
        let mut groups = similar_groups(&input, 3);
        groups.iter_mut().for_each(|g| g.sort());
        groups.sort();
        assert_eq!(groups, vec![vec![1, 2]]);
        // With a looser threshold all three are directly similar to the anchor.
        let mut groups = similar_groups(&input, 6);
        groups.iter_mut().for_each(|g| g.sort());
        assert_eq!(groups, vec![vec![1, 2, 3]]);
    }

    #[test]
    fn ultra_fast_pairs_keep_near_and_skip_far() {
        let cand = |id: i64, ph: u64| Candidate { item: MediaItem { id, ..Default::default() }, img: Some(sig(ph)), vid: None };
        let base = 0x1234_5678_9abc_def0u64;
        // 0 and 1 differ in 3 bits (spread over three bands), 2 differs everywhere.
        let c = vec![cand(1, base), cand(2, base ^ 0x0001_0001_0001_0000), cand(3, !base)];
        let pairs = fast_pairs(&c, &DupOptions::default());
        assert!(pairs.contains(&(0, 1)));
        assert!(!pairs.iter().any(|&(a, b)| a == 2 || b == 2));
    }
}
