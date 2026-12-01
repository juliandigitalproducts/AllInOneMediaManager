// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! Optional internet assistance (off by default):
//! * reverse geocoding via OpenStreetMap Nominatim – data © OpenStreetMap
//!   contributors, ODbL; usage policy: max. 1 request/s, identifying User-Agent;
//! * name verification via the Wikipedia REST API – content CC BY-SA 4.0.

use super::client;
use crate::db;
use crate::error::{AppError, AppResult};
use crate::settings::Permissions;
use crate::state::AppState;
use rusqlite::params;
use serde::Serialize;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, State};

fn require(state: &AppState, gps: bool) -> AppResult<()> {
    let p = state.permissions();
    Permissions::require(p.network, "network")?;
    Permissions::require(p.internet_lookup, "internetLookup")?;
    if gps {
        Permissions::require(p.send_gps, "sendGps")?;
    }
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GeoResult {
    pub updated: usize,
    pub failed: usize,
}

/// Fills `place` for media with GPS coordinates. Coordinates are rounded to
/// ~100 m before sending, and results are cached per rounded coordinate.
#[tauri::command]
pub async fn geo_reverse(app: AppHandle, job: String, ids: Vec<i64>, lang: String) -> AppResult<GeoResult> {
    let state = app.state::<AppState>();
    require(&state, true)?;
    let j = state.start_job(&job);
    // N9: the job entry is released on every exit, also when a database call fails.
    let r = geocode(&app, &state, &j, &ids, &lang).await;
    state.finish_job(&job);
    r
}

async fn geocode(app: &AppHandle, state: &AppState, j: &crate::state::Job, ids: &[i64], lang: &str) -> AppResult<GeoResult> {
    let items = db::media_by_ids(&state.db(), ids)?;
    let todo: Vec<_> = items.into_iter().filter(|m| m.gps_lat.is_some() && m.place.as_deref().map(str::is_empty).unwrap_or(true)).collect();
    let mut res = GeoResult { updated: 0, failed: 0 };
    let mut last = Instant::now() - Duration::from_secs(2);
    for (i, m) in todo.iter().enumerate() {
        if j.cancelled() {
            break;
        }
        j.progress(app, "geocode", i, todo.len(), &m.path);
        let (lat, lon) = (m.gps_lat.unwrap_or(0.0), m.gps_lon.unwrap_or(0.0));
        // N7: the language goes into the URL – only a plain language tag is accepted (no parameter injection).
        let lang: String = lang.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').take(16).collect();
        let lang = if lang.is_empty() { "en".to_string() } else { lang };
        let key = format!("geo:{lat:.3},{lon:.3}:{lang}");
        let place = match client::cache_get(state, &key) {
            Some(p) => Some(p),
            None => {
                let wait = Duration::from_millis(1100).saturating_sub(last.elapsed());
                tokio::time::sleep(wait).await;
                last = Instant::now();
                let url = format!(
                    "https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&lat={lat:.3}&lon={lon:.3}&accept-language={lang}"
                );
                let r: Option<serde_json::Value> = async { state.http.get(&url).timeout(Duration::from_secs(15)).send().await.ok()?.json().await.ok() }.await;
                r.and_then(|v| {
                    let a = &v["address"];
                    let city = ["city", "town", "village", "municipality", "county"].iter().find_map(|k| a[*k].as_str());
                    let parts: Vec<&str> = [a["suburb"].as_str().filter(|_| city.is_some()), city, a["country"].as_str()].into_iter().flatten().collect();
                    (!parts.is_empty()).then(|| parts.join(", "))
                })
                .inspect(|p| client::cache_put(state, &key, p))
            }
        };
        match place {
            Some(p) => {
                state.db().execute("UPDATE media SET place=?2 WHERE id=?1", params![m.id, p])?;
                res.updated += 1;
            }
            None => res.failed += 1,
        }
    }
    Ok(res)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WikiSummary {
    pub title: String,
    pub description: String,
    pub extract: String,
    pub url: String,
}

/// Looks up a name on Wikipedia to confirm/clarify an AI guess (landmark or public figure).
#[tauri::command]
pub async fn wiki_lookup(state: State<'_, AppState>, query: String, lang: String) -> AppResult<Option<WikiSummary>> {
    require(&state, false)?;
    let lang: String = lang.chars().filter(|c| c.is_ascii_lowercase()).take(3).collect();
    let lang = if lang.is_empty() { "en".to_string() } else { lang };
    let search = format!(
        "https://{lang}.wikipedia.org/w/api.php?action=opensearch&format=json&limit=1&search={}",
        url::form_urlencoded::byte_serialize(query.as_bytes()).collect::<String>()
    );
    let v: serde_json::Value = state.http.get(&search).timeout(Duration::from_secs(10)).send().await?.json().await?;
    let Some(title) = v[1][0].as_str() else { return Ok(None) };
    let sum_url = format!(
        "https://{lang}.wikipedia.org/api/rest_v1/page/summary/{}",
        url::form_urlencoded::byte_serialize(title.replace(' ', "_").as_bytes()).collect::<String>()
    );
    let s: serde_json::Value = state.http.get(&sum_url).timeout(Duration::from_secs(10)).send().await?.json().await?;
    if s["type"].as_str() == Some("disambiguation") {
        return Err(AppError::msg("ambiguous"));
    }
    Ok(Some(WikiSummary {
        title: s["title"].as_str().unwrap_or(title).to_string(),
        description: s["description"].as_str().unwrap_or("").to_string(),
        extract: s["extract"].as_str().unwrap_or("").chars().take(500).collect(),
        url: s["content_urls"]["desktop"]["page"].as_str().unwrap_or("").to_string(),
    }))
}
