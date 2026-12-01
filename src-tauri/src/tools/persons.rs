// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! Person recognition. Face detection + 128-d face descriptors are computed
//! on-device in the web view (face-api, MIT); this module stores them,
//! clusters them into persons and links names (manual or from speech).

use crate::ai::NameHit;
use crate::db;
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use tauri::State;

#[derive(Deserialize)]
pub struct FaceIn {
    pub t: f64,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub score: f64,
    pub descriptor: Vec<f32>,
}

fn to_blob(d: &[f32]) -> Vec<u8> {
    d.iter().flat_map(|f| f.to_le_bytes()).collect()
}

fn from_blob(b: &[u8]) -> Vec<f32> {
    b.as_chunks::<4>().0.iter().map(|c| f32::from_le_bytes(*c)).collect()
}

fn dist(a: &[f32], b: &[f32]) -> f32 {
    a.iter().zip(b).map(|(x, y)| (x - y).powi(2)).sum::<f32>().sqrt()
}

#[tauri::command]
pub fn faces_store(state: State<'_, AppState>, media_id: i64, faces: Vec<FaceIn>) -> AppResult<usize> {
    store_faces(&state.db(), media_id, &faces)
}

/// A face box: x, y, w, h (relative).
type FaceBox = (f64, f64, f64, f64);
/// A manually assigned face before re-analysis: frame time, box, person.
type ManualFace = (f64, FaceBox, Option<i64>);

/// Overlap of two face boxes (intersection over union).
fn iou(a: FaceBox, b: FaceBox) -> f64 {
    let ix = (a.0 + a.2).min(b.0 + b.2) - a.0.max(b.0);
    let iy = (a.1 + a.3).min(b.1 + b.3) - a.1.max(b.1);
    if ix <= 0.0 || iy <= 0.0 {
        return 0.0;
    }
    let inter = ix * iy;
    inter / (a.2 * a.3 + b.2 * b.3 - inter)
}

pub fn store_faces(conn: &rusqlite::Connection, media_id: i64, faces: &[FaceIn]) -> AppResult<usize> {
    let tx = conn.unchecked_transaction()?;
    // V3: faces the user assigned by hand keep their person when the file is analysed again – the new detection
    // at the same spot (same frame, boxes overlap) inherits it.
    let manual: Vec<ManualFace> = {
        let mut stmt = tx.prepare("SELECT t, x, y, w, h, person_id FROM faces WHERE media_id=?1 AND manual=1")?;
        let rows = stmt
            .query_map(params![media_id], |r| {
                Ok((
                    r.get::<_, f64>(0)?,
                    (r.get::<_, Option<f64>>(1)?.unwrap_or(0.0), r.get::<_, Option<f64>>(2)?.unwrap_or(0.0), r.get::<_, Option<f64>>(3)?.unwrap_or(0.0), r.get::<_, Option<f64>>(4)?.unwrap_or(0.0)),
                    r.get::<_, Option<i64>>(5)?,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };
    tx.execute("DELETE FROM faces WHERE media_id=?1", params![media_id])?;
    let mut used = vec![false; manual.len()];
    for f in faces {
        if f.descriptor.len() != 128 {
            return Err(AppError::msg("face descriptor must have 128 values"));
        }
        let keep = manual.iter().enumerate().find(|(i, (t, b, _))| !used[*i] && (t - f.t).abs() < 0.05 && iou(*b, (f.x, f.y, f.w, f.h)) > 0.5).map(|(i, m)| (i, m.2));
        if let Some((i, _)) = keep {
            used[i] = true;
        }
        tx.execute(
            "INSERT INTO faces(media_id, t, x, y, w, h, score, descriptor, person_id, manual) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,(SELECT id FROM persons WHERE id=?9),?10)",
            params![media_id, f.t, f.x, f.y, f.w, f.h, f.score, to_blob(&f.descriptor), keep.and_then(|k| k.1), keep.is_some()],
        )?;
    }
    // Remember that this file was analysed even if it has no faces, so it is skipped next time.
    tx.execute("UPDATE media SET faces_scanned=1 WHERE id=?1", params![media_id])?;
    tx.commit()?;
    Ok(faces.len())
}

#[tauri::command]
pub fn faces_done(state: State<'_, AppState>, ids: Vec<i64>) -> AppResult<Vec<i64>> {
    let conn = state.db();
    let mut stmt = conn.prepare_cached("SELECT faces_scanned FROM media WHERE id=?1")?;
    let mut done = Vec::new();
    for id in ids {
        let scanned: i64 = stmt.query_row(params![id], |r| r.get(0)).unwrap_or(0);
        if scanned != 0 {
            done.push(id);
        }
    }
    Ok(done)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClusterOptions {
    /// Euclidean distance below which two faces count as the same person (face-api: ~0.5–0.6).
    pub threshold: f32,
    pub min_faces: usize,
    pub min_score: f64,
    /// Keep faces already assigned to a *named* person.
    pub keep_named: bool,
}

/// Greedy centroid clustering: each face joins the nearest cluster whose
/// running-mean descriptor is within `threshold`, otherwise starts a new one.
pub fn cluster(descs: &[(i64, Vec<f32>)], seeds: Vec<(i64, Vec<f32>, usize)>, threshold: f32) -> HashMap<i64, usize> {
    let mut centroids: Vec<(Vec<f32>, usize)> = seeds.iter().map(|s| (s.1.clone(), s.2)).collect();
    let mut assign = HashMap::new();
    for (fid, d) in descs {
        let best = centroids
            .iter()
            .enumerate()
            .map(|(i, (c, _))| (i, dist(c, d)))
            .min_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));
        let idx = match best {
            Some((i, dd)) if dd < threshold => {
                let (c, n) = &mut centroids[i];
                for (cv, dv) in c.iter_mut().zip(d) {
                    *cv = (*cv * *n as f32 + dv) / (*n as f32 + 1.0);
                }
                *n += 1;
                i
            }
            _ => {
                centroids.push((d.clone(), 1));
                centroids.len() - 1
            }
        };
        assign.insert(*fid, idx);
    }
    assign
}

#[tauri::command]
pub fn persons_cluster(state: State<'_, AppState>, options: ClusterOptions) -> AppResult<usize> {
    cluster_db(&state.db(), &options)
}

pub fn cluster_db(conn: &rusqlite::Connection, options: &ClusterOptions) -> AppResult<usize> {
    let tx = conn.unchecked_transaction()?;
    // V3: faces the user assigned by hand are never touched – not reset, not re-clustered – and a person holding
    // such a face survives. Everything else detected automatically is released (all of it, or only what belongs to
    // unnamed persons with "keep named").
    if options.keep_named {
        tx.execute("UPDATE faces SET person_id=NULL WHERE manual=0 AND person_id IN (SELECT id FROM persons WHERE name IS NULL OR name='')", [])?;
    } else {
        tx.execute("UPDATE faces SET person_id=NULL WHERE manual=0", [])?;
    }
    tx.execute("DELETE FROM persons WHERE id NOT IN (SELECT person_id FROM faces WHERE person_id IS NOT NULL)", [])?;
    // The remaining persons (named ones, ones with manual faces) act as fixed seeds so their identities survive.
    let mut seeds: Vec<(i64, Vec<f32>, usize)> = Vec::new();
    {
        let mut stmt = tx.prepare("SELECT person_id, descriptor FROM faces WHERE person_id IS NOT NULL ORDER BY person_id")?;
        let mut acc: Vec<(i64, Vec<f32>, usize)> = Vec::new();
        for row in stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, Vec<u8>>(1)?)))? {
            let (pid, blob) = row?;
            let d = from_blob(&blob);
            if acc.last().map(|a| a.0) != Some(pid) {
                acc.push((pid, vec![0.0; d.len()], 0));
            }
            let e = acc.last_mut().unwrap();
            for (a, b) in e.1.iter_mut().zip(&d) {
                *a += b;
            }
            e.2 += 1;
        }
        for (pid, sum, n) in acc {
            seeds.push((pid, sum.iter().map(|v| v / n as f32).collect(), n));
        }
    }
    let descs: Vec<(i64, Vec<f32>)> = {
        // A face the user took out of a person by hand (manual, no person) stays unassigned.
        let mut stmt = tx.prepare("SELECT id, descriptor FROM faces WHERE person_id IS NULL AND manual=0 AND score >= ?1 ORDER BY score DESC")?;
        let rows = stmt
            .query_map(params![options.min_score], |r| Ok((r.get::<_, i64>(0)?, from_blob(&r.get::<_, Vec<u8>>(1)?))))?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };
    let assign = cluster(&descs, seeds.clone(), options.threshold);
    let mut members: HashMap<usize, Vec<i64>> = HashMap::new();
    for (fid, c) in assign {
        members.entry(c).or_default().push(fid);
    }
    let mut created = 0;
    for (c, faces) in members {
        let pid = if c < seeds.len() {
            seeds[c].0
        } else {
            if faces.len() < options.min_faces.max(1) {
                continue;
            }
            tx.execute("INSERT INTO persons(name, source, created) VALUES (NULL, 'auto', ?1)", params![db::now()])?;
            created += 1;
            tx.last_insert_rowid()
        };
        for f in faces {
            tx.execute("UPDATE faces SET person_id=?2 WHERE id=?1", params![f, pid])?;
        }
    }
    tx.commit()?;
    Ok(created)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FaceRef {
    pub face_id: i64,
    pub media_id: i64,
    pub path: String,
    pub kind: String,
    pub t: f64,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonInfo {
    pub id: i64,
    pub name: Option<String>,
    pub source: String,
    pub faces: i64,
    pub media: i64,
    pub samples: Vec<FaceRef>,
}

/// Lists people. With `roots`, only faces from media below those sources count,
/// so the view matches the current selection instead of the whole library.
#[tauri::command]
pub fn persons_list(state: State<'_, AppState>, samples: usize, roots: Vec<String>) -> AppResult<Vec<PersonInfo>> {
    let conn = state.db();
    let allowed: Option<std::collections::HashSet<i64>> =
        (!roots.is_empty()).then(|| db::media_under(&conn, &roots).map(|v| v.into_iter().map(|m| m.id).collect())).transpose()?;
    let mut people: Vec<PersonInfo> = conn
        .prepare("SELECT id, name, source FROM persons")?
        .query_map([], |r| Ok(PersonInfo { id: r.get(0)?, name: r.get(1)?, source: r.get(2)?, faces: 0, media: 0, samples: Vec::new() }))?
        .collect::<Result<Vec<_>, _>>()?;
    let mut stmt = conn.prepare(
        "SELECT f.id, f.media_id, m.path, m.kind, f.t, f.x, f.y, f.w, f.h, f.person_id FROM faces f JOIN media m ON m.id=f.media_id
         WHERE f.person_id IS NOT NULL ORDER BY f.score DESC",
    )?;
    let mut by_person: HashMap<i64, (Vec<FaceRef>, std::collections::HashSet<i64>, i64)> = HashMap::new();
    for row in stmt.query_map([], |r| {
        Ok((
            r.get::<_, i64>(9)?,
            FaceRef { face_id: r.get(0)?, media_id: r.get(1)?, path: r.get(2)?, kind: r.get(3)?, t: r.get(4)?, x: r.get(5)?, y: r.get(6)?, w: r.get(7)?, h: r.get(8)? },
        ))
    })? {
        let (pid, face) = row?;
        if allowed.as_ref().is_some_and(|a| !a.contains(&face.media_id)) {
            continue;
        }
        let e = by_person.entry(pid).or_default();
        e.1.insert(face.media_id);
        e.2 += 1;
        if e.0.len() < samples.max(1) {
            e.0.push(face);
        }
    }
    people.retain_mut(|p| match by_person.remove(&p.id) {
        Some((faces, media, n)) => {
            p.samples = faces;
            p.media = media.len() as i64;
            p.faces = n;
            true
        }
        None => false,
    });
    people.sort_by_key(|p| (p.name.is_none(), std::cmp::Reverse(p.faces)));
    Ok(people)
}

#[tauri::command]
pub fn person_rename(state: State<'_, AppState>, id: i64, name: Option<String>) -> AppResult<()> {
    let name = name.map(|n| n.trim().to_string()).filter(|n| !n.is_empty());
    state.db().execute("UPDATE persons SET name=?2, source='manual' WHERE id=?1", params![id, name])?;
    Ok(())
}

#[tauri::command]
pub fn person_merge(state: State<'_, AppState>, target: i64, sources: Vec<i64>) -> AppResult<()> {
    let mut conn = state.db();
    // N8: all or nothing – a failure halfway no longer leaves a partly merged person.
    let tx = conn.transaction()?;
    for s in sources.into_iter().filter(|s| *s != target) {
        tx.execute("UPDATE faces SET person_id=?1 WHERE person_id=?2", params![target, s])?;
        tx.execute("DELETE FROM persons WHERE id=?1", params![s])?;
    }
    tx.commit()?;
    Ok(())
}

/// Assigns faces to a person by hand ("Assign to another person"): to `person_id`, to a new person called
/// `new_name`, or to nobody. Marked manual, so re-clustering and re-analysis keep it. Returns the person id.
#[tauri::command]
pub fn face_assign(state: State<'_, AppState>, face_ids: Vec<i64>, person_id: Option<i64>, new_name: Option<String>) -> AppResult<Option<i64>> {
    assign_faces(&state.db(), &face_ids, person_id, new_name)
}

pub fn assign_faces(conn: &rusqlite::Connection, face_ids: &[i64], person_id: Option<i64>, new_name: Option<String>) -> AppResult<Option<i64>> {
    let tx = conn.unchecked_transaction()?;
    let new_name = new_name.map(|n| n.trim().to_string()).filter(|n| !n.is_empty());
    let pid = match new_name {
        Some(name) => {
            tx.execute("INSERT INTO persons(name, source, created) VALUES (?1, 'manual', ?2)", params![name, db::now()])?;
            Some(tx.last_insert_rowid())
        }
        None => person_id,
    };
    if let Some(p) = pid {
        let exists: bool = tx.query_row("SELECT EXISTS(SELECT 1 FROM persons WHERE id=?1)", params![p], |r| r.get(0))?;
        if !exists {
            return Err(AppError::msg("person not found"));
        }
    }
    for f in face_ids {
        tx.execute("UPDATE faces SET person_id=?2, manual=1 WHERE id=?1", params![f, pid])?;
    }
    // A person that lost its last face disappears, like after merging.
    tx.execute("DELETE FROM persons WHERE id NOT IN (SELECT person_id FROM faces WHERE person_id IS NOT NULL)", [])?;
    tx.commit()?;
    Ok(pid)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeechLink {
    pub name: String,
    pub person_id: Option<i64>,
    pub applied: bool,
    pub reason: String,
}

/// Links names heard in a video to the face cluster visible around that moment.
#[tauri::command]
pub fn persons_from_speech(state: State<'_, AppState>, media_id: i64, names: Vec<NameHit>, window: f64, overwrite: bool) -> AppResult<Vec<SpeechLink>> {
    let conn = state.db();
    let faces: Vec<(f64, Option<i64>)> = {
        let mut stmt = conn.prepare("SELECT t, person_id FROM faces WHERE media_id=?1")?;
        let rows = stmt.query_map(params![media_id], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<Vec<_>, _>>()?;
        rows
    };
    let mut out = Vec::new();
    for hit in names {
        let near: Vec<i64> = faces
            .iter()
            .filter(|(t, _)| hit.t < 0.0 || (t - hit.t).abs() <= window)
            .filter_map(|(_, p)| *p)
            .collect();
        let pool = if near.is_empty() { faces.iter().filter_map(|(_, p)| *p).collect::<Vec<_>>() } else { near };
        let mut counts: HashMap<i64, usize> = HashMap::new();
        for p in &pool {
            *counts.entry(*p).or_default() += 1;
        }
        let mut ranked: Vec<(i64, usize)> = counts.into_iter().collect();
        ranked.sort_by_key(|r| std::cmp::Reverse(r.1));
        let unique = ranked.len() == 1 || (ranked.len() > 1 && ranked[0].1 >= ranked[1].1 * 2);
        let Some(&(pid, _)) = ranked.first().filter(|_| unique) else {
            out.push(SpeechLink { name: hit.name, person_id: None, applied: false, reason: "ambiguous".into() });
            continue;
        };
        let current: Option<String> = conn.query_row("SELECT name FROM persons WHERE id=?1", params![pid], |r| r.get(0))?;
        if current.as_deref().is_some_and(|c| !c.is_empty()) && !overwrite {
            out.push(SpeechLink { name: hit.name, person_id: Some(pid), applied: false, reason: "already named".into() });
            continue;
        }
        conn.execute("UPDATE persons SET name=?2, source='voice' WHERE id=?1", params![pid, hit.name])?;
        out.push(SpeechLink { name: hit.name, person_id: Some(pid), applied: true, reason: String::new() });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clusters_separate_people() {
        let a = vec![0.0f32; 128];
        let mut b = vec![0.0f32; 128];
        b[0] = 1.0;
        let mut a2 = a.clone();
        a2[1] = 0.1;
        let r = cluster(&[(1, a), (2, b), (3, a2)], vec![], 0.5);
        assert_eq!(r[&1], r[&3]);
        assert_ne!(r[&1], r[&2]);
    }

    fn db() -> rusqlite::Connection {
        let dir = std::env::temp_dir().join(format!("aiomm-persons-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        crate::db::open(&dir.join("t.db")).unwrap()
    }

    fn face(v: f32, x: f64) -> FaceIn {
        let mut d = vec![0.0f32; 128];
        d[0] = v;
        FaceIn { t: 0.0, x, y: 0.1, w: 0.2, h: 0.2, score: 0.9, descriptor: d }
    }

    fn person_of(conn: &rusqlite::Connection, face: i64) -> Option<i64> {
        conn.query_row("SELECT person_id FROM faces WHERE id=?1", params![face], |r| r.get(0)).unwrap()
    }

    fn opts(keep_named: bool) -> ClusterOptions {
        ClusterOptions { threshold: 0.5, min_faces: 1, min_score: 0.0, keep_named }
    }

    #[test]
    fn manual_face_assignment_survives_reclustering() {
        let conn = db();
        conn.execute("INSERT INTO media(path, kind, ext, size, mtime) VALUES ('/a.jpg','image','jpg',1,1)", []).unwrap();
        let mid = conn.last_insert_rowid();
        // Two faces that look alike (auto clustering puts them together) and one that does not.
        store_faces(&conn, mid, &[face(0.0, 0.1), face(0.05, 0.5), face(1.0, 0.8)]).unwrap();
        let ids: Vec<i64> = conn.prepare("SELECT id FROM faces ORDER BY id").unwrap().query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect();
        cluster_db(&conn, &opts(false)).unwrap();
        assert_eq!(person_of(&conn, ids[0]), person_of(&conn, ids[1]));
        // The user says face 2 is somebody else – a new person "Mia".
        let mia = assign_faces(&conn, &[ids[1]], None, Some("Mia".into())).unwrap().unwrap();
        let src: String = conn.query_row("SELECT source FROM persons WHERE id=?1", params![mia], |r| r.get(0)).unwrap();
        assert_eq!(src, "manual");
        // Re-clustering from scratch (also "keep named" off) must not move it back.
        for keep in [false, true] {
            cluster_db(&conn, &opts(keep)).unwrap();
            assert_eq!(person_of(&conn, ids[1]), Some(mia), "keep_named={keep}");
            assert_ne!(person_of(&conn, ids[2]), Some(mia));
        }
        // Re-analysing the file (new face rows) keeps the manual person for the face at the same spot.
        store_faces(&conn, mid, &[face(0.0, 0.1), face(0.05, 0.5), face(1.0, 0.8)]).unwrap();
        let (pid, manual): (Option<i64>, bool) = conn.query_row("SELECT person_id, manual FROM faces WHERE x=0.5", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert_eq!((pid, manual), (Some(mia), true));
        cluster_db(&conn, &opts(false)).unwrap();
        let pid: Option<i64> = conn.query_row("SELECT person_id FROM faces WHERE x=0.5", [], |r| r.get(0)).unwrap();
        assert_eq!(pid, Some(mia));
    }

    #[test]
    fn face_removed_by_hand_stays_unassigned() {
        let conn = db();
        conn.execute("INSERT INTO media(path, kind, ext, size, mtime) VALUES ('/b.jpg','image','jpg',1,1)", []).unwrap();
        store_faces(&conn, conn.last_insert_rowid(), &[face(0.0, 0.1), face(0.01, 0.5)]).unwrap();
        cluster_db(&conn, &opts(false)).unwrap();
        let f: i64 = conn.query_row("SELECT id FROM faces WHERE x=0.5", [], |r| r.get(0)).unwrap();
        assign_faces(&conn, &[f], None, None).unwrap();
        cluster_db(&conn, &opts(false)).unwrap();
        assert_eq!(person_of(&conn, f), None);
        assert!(assign_faces(&conn, &[f], Some(9999), None).is_err());
    }

    #[test]
    fn blob_roundtrip() {
        let d = vec![0.25f32, -1.5, 3.0];
        assert_eq!(from_blob(&to_blob(&d)), d);
    }
}
