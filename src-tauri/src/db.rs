// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! SQLite persistence. Everything stays in the app's private data directory;
//! nothing in here is ever transmitted unless the user triggers an AI request.

use crate::error::AppResult;
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use std::path::Path;

const SCHEMA: &str = r#"
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,
  ext TEXT NOT NULL,
  size INTEGER NOT NULL,
  mtime INTEGER NOT NULL,
  qhash TEXT,
  fhash TEXT,
  width INTEGER,
  height INTEGER,
  duration REAL,
  taken_at INTEGER,
  camera TEXT,
  gps_lat REAL,
  gps_lon REAL,
  sig TEXT,
  vsig TEXT,
  sharpness REAL,
  luma REAL,
  caption TEXT,
  tags TEXT,
  ocr TEXT,
  category TEXT,
  place TEXT,
  transcript TEXT,
  decode_error TEXT
);
CREATE INDEX IF NOT EXISTS idx_media_size ON media(size);
CREATE INDEX IF NOT EXISTS idx_media_qhash ON media(qhash);
CREATE INDEX IF NOT EXISTS idx_media_mtime ON media(mtime);
CREATE INDEX IF NOT EXISTS idx_media_taken_at ON media(taken_at);
CREATE INDEX IF NOT EXISTS idx_media_time ON media(COALESCE(taken_at, mtime) DESC);
CREATE INDEX IF NOT EXISTS idx_media_kind ON media(kind);
CREATE INDEX IF NOT EXISTS idx_media_category ON media(category);
CREATE INDEX IF NOT EXISTS idx_media_path ON media(path);
CREATE TABLE IF NOT EXISTS persons (
  id INTEGER PRIMARY KEY,
  name TEXT,
  source TEXT NOT NULL DEFAULT 'auto',
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS faces (
  id INTEGER PRIMARY KEY,
  media_id INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  t REAL NOT NULL DEFAULT 0,
  x REAL, y REAL, w REAL, h REAL,
  score REAL,
  descriptor BLOB NOT NULL,
  person_id INTEGER REFERENCES persons(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_faces_media ON faces(media_id);
CREATE INDEX IF NOT EXISTS idx_faces_person ON faces(person_id);
CREATE TABLE IF NOT EXISTS ai_cache (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS transfer_log (
  id INTEGER PRIMARY KEY,
  ts INTEGER NOT NULL,
  provider TEXT NOT NULL,
  host TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  model TEXT,
  purpose TEXT NOT NULL,
  local INTEGER NOT NULL,
  bytes_out INTEGER NOT NULL,
  bytes_in INTEGER NOT NULL,
  images INTEGER NOT NULL,
  payload TEXT NOT NULL,
  audio_secs REAL,
  tokens_in INTEGER,
  tokens_out INTEGER,
  ms INTEGER,
  ok INTEGER NOT NULL,
  error TEXT
);
CREATE TABLE IF NOT EXISTS journal (
  id INTEGER PRIMARY KEY,
  batch TEXT NOT NULL,
  ts INTEGER NOT NULL,
  op TEXT NOT NULL,
  src TEXT NOT NULL,
  dst TEXT,
  undone INTEGER NOT NULL DEFAULT 0,
  snapshot TEXT
);
CREATE INDEX IF NOT EXISTS idx_journal_batch ON journal(batch);
"#;

pub fn open(path: &Path) -> AppResult<Connection> {
    let conn = Connection::open(path)?;
    conn.execute_batch(SCHEMA)?;
    // Additive migrations for databases created by earlier versions.
    const MIGRATIONS: &[&str] = &[
        "ALTER TABLE media ADD COLUMN faces_scanned INTEGER NOT NULL DEFAULT 0",
        "ALTER TABLE journal ADD COLUMN snapshot TEXT",
        "CREATE INDEX IF NOT EXISTS idx_media_mtime ON media(mtime)",
        "CREATE INDEX IF NOT EXISTS idx_media_taken_at ON media(taken_at)",
        "CREATE INDEX IF NOT EXISTS idx_media_time ON media(COALESCE(taken_at, mtime) DESC)",
        "CREATE INDEX IF NOT EXISTS idx_media_kind ON media(kind)",
        "CREATE INDEX IF NOT EXISTS idx_media_category ON media(category)",
        "CREATE INDEX IF NOT EXISTS idx_media_path ON media(path)",
        "CREATE INDEX IF NOT EXISTS idx_faces_person ON faces(person_id)",
        // V3: what the user set by hand wins over automatic detection (categorize, re-clustering).
        "ALTER TABLE media ADD COLUMN category_manual INTEGER NOT NULL DEFAULT 0",
        "ALTER TABLE faces ADD COLUMN manual INTEGER NOT NULL DEFAULT 0",
    ];
    for sql in MIGRATIONS {
        if let Err(e) = conn.execute(sql, []) {
            if !e.to_string().contains("duplicate column") {
                return Err(e.into());
            }
        }
    }
    Ok(conn)
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaItem {
    pub id: i64,
    pub path: String,
    pub kind: String,
    pub ext: String,
    pub size: i64,
    pub mtime: i64,
    pub qhash: Option<String>,
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub duration: Option<f64>,
    pub taken_at: Option<i64>,
    pub camera: Option<String>,
    pub gps_lat: Option<f64>,
    pub gps_lon: Option<f64>,
    pub has_sig: bool,
    pub sharpness: Option<f64>,
    pub luma: Option<f64>,
    pub caption: Option<String>,
    pub tags: Vec<String>,
    pub ocr: Option<String>,
    pub category: Option<String>,
    pub place: Option<String>,
    pub transcript: Option<String>,
    pub decode_error: Option<String>,
    /// The category was set by hand; automatic categorizing leaves it alone.
    #[serde(default)]
    pub category_manual: bool,
}

pub const MEDIA_COLS: &str = "id, path, kind, ext, size, mtime, qhash, width, height, duration, taken_at, camera, gps_lat, gps_lon, (sig IS NOT NULL OR vsig IS NOT NULL), sharpness, luma, caption, tags, ocr, category, place, transcript, decode_error, category_manual";

pub fn media_from_row(r: &Row) -> rusqlite::Result<MediaItem> {
    let tags: Option<String> = r.get(18)?;
    Ok(MediaItem {
        id: r.get(0)?,
        path: r.get(1)?,
        kind: r.get(2)?,
        ext: r.get(3)?,
        size: r.get(4)?,
        mtime: r.get(5)?,
        qhash: r.get(6)?,
        width: r.get(7)?,
        height: r.get(8)?,
        duration: r.get(9)?,
        taken_at: r.get(10)?,
        camera: r.get(11)?,
        gps_lat: r.get(12)?,
        gps_lon: r.get(13)?,
        has_sig: r.get(14)?,
        sharpness: r.get(15)?,
        luma: r.get(16)?,
        caption: r.get(17)?,
        tags: tags.and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default(),
        ocr: r.get(19)?,
        category: r.get(20)?,
        place: r.get(21)?,
        transcript: r.get(22)?,
        decode_error: r.get(23)?,
        category_manual: r.get(24)?,
    })
}

pub fn media_by_id(conn: &Connection, id: i64) -> AppResult<Option<MediaItem>> {
    Ok(conn
        .query_row(&format!("SELECT {MEDIA_COLS} FROM media WHERE id = ?1"), params![id], media_from_row)
        .optional()?)
}

pub fn media_by_ids(conn: &Connection, ids: &[i64]) -> AppResult<Vec<MediaItem>> {
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let mut map: std::collections::HashMap<i64, MediaItem> = std::collections::HashMap::with_capacity(ids.len());
    for chunk in ids.chunks(500) {
        let placeholders = chunk.iter().map(|_| "?").collect::<Vec<_>>().join(",");
        let sql = format!("SELECT {MEDIA_COLS} FROM media WHERE id IN ({placeholders})");
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(rusqlite::params_from_iter(chunk.iter()), media_from_row)?;
        for r in rows {
            let m = r?;
            map.insert(m.id, m);
        }
    }
    let mut out = Vec::with_capacity(ids.len());
    for id in ids {
        if let Some(m) = map.remove(id) {
            out.push(m);
        }
    }
    Ok(out)
}

/// Media whose path lies below one of the given roots (or equals a selected file).
pub fn media_under(conn: &Connection, roots: &[String]) -> AppResult<Vec<MediaItem>> {
    let mut out = Vec::new();
    let mut stmt = conn.prepare_cached(&format!(
        "SELECT {MEDIA_COLS} FROM media WHERE path = ?1 OR substr(path, 1, length(?2)) = ?2"
    ))?;
    let mut seen = std::collections::HashSet::new();
    for root in roots {
        let prefix = with_trailing_sep(root);
        for m in stmt.query_map(params![root, prefix], media_from_row)? {
            let m = m?;
            if seen.insert(m.id) {
                out.push(m);
            }
        }
    }
    Ok(out)
}

pub fn with_trailing_sep(p: &str) -> String {
    if p.ends_with('/') || p.ends_with('\\') {
        p.to_string()
    } else {
        format!("{p}{}", std::path::MAIN_SEPARATOR)
    }
}

pub fn now() -> i64 {
    chrono::Utc::now().timestamp()
}

#[cfg(test)]
mod migration_tests {
    use super::*;

    fn columns(conn: &Connection, table: &str) -> Vec<String> {
        let mut stmt = conn.prepare(&format!("PRAGMA table_info({table})")).unwrap();
        let cols = stmt.query_map([], |r| r.get::<_, String>(1)).unwrap().collect::<Result<Vec<_>, _>>().unwrap();
        cols
    }

    /// A database of an earlier version (SCHEMA without the additive columns) opens, gets the new columns with
    /// their defaults, keeps its data and works with the current queries – also when opened again.
    #[test]
    fn upgrade_from_an_earlier_database() {
        let dir = std::env::temp_dir().join(format!("aiomm-migrate-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("index.db");
        {
            let old = Connection::open(&path).unwrap();
            old.execute_batch(SCHEMA).unwrap();
            old.execute("ALTER TABLE media ADD COLUMN faces_scanned INTEGER NOT NULL DEFAULT 0", []).unwrap();
            assert!(!columns(&old, "media").contains(&"category_manual".to_string()));
            assert!(!columns(&old, "faces").contains(&"manual".to_string()));
            old.execute("INSERT INTO media(path, kind, ext, size, mtime, category) VALUES ('/a.jpg','image','jpg',1,1,'Natur')", []).unwrap();
            old.execute("INSERT INTO persons(name, created) VALUES ('Mia', 1)", []).unwrap();
            old.execute("INSERT INTO faces(media_id, descriptor, person_id) VALUES (1, x'00', 1)", []).unwrap();
        }
        for _ in 0..2 {
            let conn = open(&path).unwrap();
            assert!(columns(&conn, "media").contains(&"category_manual".to_string()));
            assert!(columns(&conn, "faces").contains(&"manual".to_string()));
            let m = media_by_id(&conn, 1).unwrap().unwrap();
            assert_eq!((m.category.as_deref(), m.category_manual), (Some("Natur"), false), "old categories count as automatic");
            let (pid, manual): (Option<i64>, bool) = conn.query_row("SELECT person_id, manual FROM faces WHERE id=1", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
            assert_eq!((pid, manual), (Some(1), false), "old face assignments count as automatic");
        }
        std::fs::remove_dir_all(&dir).ok();
    }

    /// The oldest layout (before faces_scanned and journal snapshots) is upgraded in one go.
    #[test]
    fn upgrade_from_the_first_database_layout() {
        let dir = std::env::temp_dir().join(format!("aiomm-migrate-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("index.db");
        {
            let old = Connection::open(&path).unwrap();
            old.execute_batch(&SCHEMA.replace("  undone INTEGER NOT NULL DEFAULT 0,\n  snapshot TEXT", "  undone INTEGER NOT NULL DEFAULT 0")).unwrap();
            assert!(!columns(&old, "journal").contains(&"snapshot".to_string()));
            old.execute("INSERT INTO media(path, kind, ext, size, mtime) VALUES ('/b.jpg','image','jpg',1,1)", []).unwrap();
        }
        let conn = open(&path).unwrap();
        let cols = columns(&conn, "media");
        assert!(cols.contains(&"category_manual".to_string()) && cols.contains(&"faces_scanned".to_string()));
        assert!(columns(&conn, "journal").contains(&"snapshot".to_string()));
        assert!(!media_by_id(&conn, 1).unwrap().unwrap().category_manual);
        std::fs::remove_dir_all(&dir).ok();
    }
}
