// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! AI orchestration: mode routing (local / remote / double-power), token-lean
//! prompts and the task commands used by the tools.
//!
//! Token-efficiency principles applied throughout:
//! * images are downscaled and video frames are merged into ONE contact sheet;
//! * reasoning steps (categorising, planning) send text only – never pixels;
//! * items are batched, answers use short JSON keys and category *indices*;
//! * every result is cached by content, so nothing is ever asked twice;
//! * in double-power mode the free local model does the per-item vision work and
//!   the remote model only receives compact text summaries.

pub mod client;
pub mod discovery;
pub mod keys;
pub mod media;
pub mod ondevice;
pub mod shared_model;
pub mod web;

use crate::db;
use crate::error::{AppError, AppResult};
use crate::media::ffmpeg;
use crate::state::AppState;
use client::{chat, reach_of, ChatRequest, ChatResponse, ImageInput, Provider, Reach};
use regex::Regex;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::Path;
use std::sync::OnceLock;
use tauri::{AppHandle, Manager, Runtime, State};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Stage {
    /// Per-item image understanding.
    Vision,
    /// Text reasoning over many items (categorise, plan, extract names).
    Reason,
    /// Duplicate verification.
    Verify,
}

/// Requests currently running per provider id – double-power with two local
/// servers sends each new request to the less busy one.
fn busy_map() -> &'static std::sync::Mutex<HashMap<String, usize>> {
    static BUSY: OnceLock<std::sync::Mutex<HashMap<String, usize>>> = OnceLock::new();
    BUSY.get_or_init(Default::default)
}

/// Marks a provider as busy for as long as the guard lives.
pub struct BusyGuard(String);

impl BusyGuard {
    pub fn enter(id: &str) -> Self {
        *busy_map().lock().unwrap_or_else(|e| e.into_inner()).entry(id.to_string()).or_default() += 1;
        Self(id.to_string())
    }
}

impl Drop for BusyGuard {
    fn drop(&mut self) {
        if let Some(n) = busy_map().lock().unwrap_or_else(|e| e.into_inner()).get_mut(&self.0) {
            *n = n.saturating_sub(1);
        }
    }
}

fn busy(id: &str) -> usize {
    busy_map().lock().unwrap_or_else(|e| e.into_inner()).get(id).copied().unwrap_or(0)
}

/// Orders providers by their current load (stable: ties keep the given order).
fn least_busy_first(mut list: Vec<Provider>) -> Vec<Provider> {
    list.sort_by_key(|p| busy(&p.id));
    list
}

/// Returns the providers to try, in order, for a stage under the current mode.
pub fn route(state: &AppState, stage: Stage) -> AppResult<Vec<Provider>> {
    let s = state.settings();
    let ai = &s["ai"];
    let mode = ai["mode"].as_str().unwrap_or("local");
    let get = |key: &str| -> Option<Provider> { ai[key].as_str().filter(|id| !id.is_empty()).and_then(|id| client::provider_by_id(state, id).ok()) };
    let local = get("localProvider");
    let local2 = get("localProvider2").filter(|p| local.as_ref().is_none_or(|l| l.id != p.id));
    let remote = get("remoteProvider");
    let pick = |which: &str| -> Vec<Provider> {
        match which {
            "remote" => remote.clone().into_iter().collect(),
            "cascade" => local.clone().into_iter().chain(remote.clone()).collect(),
            "local2" => local2.clone().into_iter().collect(),
            // Both local AIs share the work; the other one is the fallback.
            "both" => least_busy_first(local.clone().into_iter().chain(local2.clone()).collect()),
            _ => local.clone().into_iter().collect(),
        }
    };
    let list = match mode {
        "remote" => pick("remote"),
        "double" => {
            let d = &ai["double"];
            let key = match stage {
                Stage::Vision => d["vision"].as_str().unwrap_or("local"),
                Stage::Reason => d["reason"].as_str().unwrap_or("remote"),
                Stage::Verify => d["verify"].as_str().unwrap_or("cascade"),
            };
            pick(key)
        }
        _ => pick("local"),
    };
    if list.is_empty() {
        return Err(AppError::msg("No AI provider configured for the selected mode"));
    }
    Ok(list)
}

fn escalate_below(state: &AppState) -> f64 {
    state.settings()["ai"]["double"]["escalateBelow"].as_f64().unwrap_or(0.6)
}

fn lang_name(code: &str) -> &'static str {
    match code {
        "de" => "German",
        "es" => "Spanish",
        "fr" => "French",
        "pt" => "Portuguese",
        "zh" => "Simplified Chinese",
        "ar" => "Arabic",
        _ => "English",
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Usage {
    pub tokens_in: i64,
    pub tokens_out: i64,
    pub requests: i64,
    pub cached: i64,
    pub providers: Vec<String>,
}

impl Usage {
    fn add(&mut self, r: &ChatResponse) {
        self.tokens_in += r.tokens_in;
        self.tokens_out += r.tokens_out;
        self.requests += 1;
        self.cached += r.cached as i64;
        let label = format!("{} · {}", r.provider, r.model);
        if !self.providers.contains(&label) {
            self.providers.push(label);
        }
    }
}

fn budget(state: &AppState) -> i64 {
    state.settings()["ai"]["maxTokensPerJob"].as_i64().unwrap_or(0)
}

fn over_budget(state: &AppState, u: &Usage) -> bool {
    let b = budget(state);
    b > 0 && u.tokens_in + u.tokens_out > b
}

// ---------------------------------------------------------------- describe

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct DescribeOptions {
    pub lang: String,
    pub ocr: bool,
    pub landmarks: bool,
    pub people: bool,
    pub max_tags: u32,
    pub frames: u32,
    pub include_filename: bool,
}

#[derive(Serialize, Deserialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Description {
    pub caption: String,
    pub tags: Vec<String>,
    pub ocr: String,
    pub people: i64,
    pub landmark: String,
    pub confidence: f64,
    pub usage: Usage,
    pub escalated: bool,
}

fn describe_prompt(o: &DescribeOptions, is_sheet: bool, context: &str) -> (String, String) {
    let system = "You label personal photos and videos for an offline organizer. Answer with one compact JSON object, no prose.".to_string();
    let mut keys = vec![
        "\"c\":caption (max 12 words)".to_string(),
        format!("\"t\":[up to {} short lowercase tags]", o.max_tags.clamp(1, 20)),
    ];
    if o.ocr {
        keys.push("\"o\":clearly readable text in the image, else \"\"".into());
    }
    if o.people {
        keys.push("\"p\":number of people visible".into());
    }
    if o.landmarks {
        keys.push("\"l\":well-known landmark or place if certain, else \"\"".into());
    }
    keys.push("\"q\":your confidence 0..1".into());
    let mut user = format!("Language for c,t: {}. Keys: {{{}}}.", lang_name(&o.lang), keys.join(", "));
    if is_sheet {
        user.push_str(&format!(" The image is a grid of {} frames from one video, in time order.", o.frames.max(1)));
    }
    if !context.is_empty() {
        user.push_str(" Context: ");
        user.push_str(context);
    }
    (system, user)
}

fn parse_description(v: &Value) -> Description {
    let s = |k: &str| v[k].as_str().unwrap_or("").trim().to_string();
    Description {
        caption: s("c"),
        tags: v["t"]
            .as_array()
            .map(|a| a.iter().filter_map(|t| t.as_str().map(|x| x.trim().to_lowercase())).filter(|t| !t.is_empty()).collect())
            .unwrap_or_default(),
        ocr: s("o"),
        people: v["p"].as_i64().unwrap_or(0),
        landmark: s("l"),
        confidence: v["q"].as_f64().unwrap_or(0.5).clamp(0.0, 1.0),
        ..Default::default()
    }
}

fn context_for(state: &AppState, m: &db::MediaItem, include_filename: bool, p: &Provider) -> String {
    let perms = state.permissions();
    let local = reach_of(&p.base_url) != Reach::Internet;
    let mut ctx = Vec::new();
    if include_filename && (local || perms.send_filenames) {
        if let Some(n) = Path::new(&m.path).file_name() {
            ctx.push(format!("file \"{}\"", n.to_string_lossy()));
        }
    }
    if let Some(place) = m.place.as_deref().filter(|p| !p.is_empty()) {
        if local || perms.send_gps {
            ctx.push(format!("place {place}"));
        }
    }
    ctx.join("; ")
}

#[tauri::command]
pub async fn ai_describe(state: State<'_, AppState>, id: i64, images: Vec<ImageInput>, options: DescribeOptions) -> AppResult<Description> {
    let item = db::media_by_id(&state.db(), id)?.ok_or_else(|| AppError::msg("unknown media"))?;
    let mut providers = route(&state, Stage::Vision)?;
    let settings = state.settings();
    // Double-power: a low-confidence local result may escalate to the remote
    // model, but only if the user explicitly allowed sending pixels for that.
    if settings["ai"]["mode"].as_str() == Some("double") && settings["ai"]["double"]["escalateImages"].as_bool().unwrap_or(false) {
        if let Some(remote) = settings["ai"]["remoteProvider"].as_str().and_then(|id| client::provider_by_id(&state, id).ok()) {
            if !providers.iter().any(|p| p.id == remote.id) {
                providers.push(remote);
            }
        }
    }
    let threshold = escalate_below(&state);
    let mut usage = Usage::default();
    let mut best: Option<Description> = None;
    let mut last_err = None;
    let mut attempts = 0;
    for p in &providers {
        attempts += 1;
        let ctx = context_for(&state, &item, options.include_filename, p);
        let (system, user) = describe_prompt(&options, item.kind == "video", &ctx);
        let req = ChatRequest { system, user, images: images.clone(), json: true, max_tokens: 300, purpose: "describe".into(), vision: true, no_cache: false };
        match chat(&state, p, req).await.and_then(|r| {
            usage.add(&r);
            client::extract_json(&r.text).map(|v| parse_description(&v))
        }) {
            Ok(d) => {
                if best.as_ref().map(|b| d.confidence >= b.confidence).unwrap_or(true) {
                    best = Some(d);
                }
                if best.as_ref().is_some_and(|b| b.confidence >= threshold) {
                    break;
                }
            }
            Err(e) => last_err = Some(e),
        }
    }
    let escalated = attempts > 1;
    let mut d = match (best, last_err) {
        (Some(d), _) => d,
        (None, Some(e)) => return Err(e),
        (None, None) => return Err(AppError::msg("No AI result")),
    };
    d.usage = usage;
    d.escalated = escalated;
    let conn = state.db();
    conn.execute(
        "UPDATE media SET caption=?2, tags=?3, ocr=?4, place=COALESCE(NULLIF(place,''), NULLIF(?5,'')) WHERE id=?1",
        params![id, d.caption, serde_json::to_string(&d.tags)?, d.ocr, d.landmark],
    )?;
    Ok(d)
}

// ---------------------------------------------------------------- verify duplicate

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Verdict {
    pub same: bool,
    pub confidence: f64,
    pub reason: String,
    pub usage: Usage,
}

#[tauri::command]
pub async fn ai_verify_pair(state: State<'_, AppState>, image: ImageInput, kind: String) -> AppResult<Verdict> {
    let mut usage = Usage::default();
    let mut last: Option<Verdict> = None;
    for p in route(&state, Stage::Verify)? {
        let what = if kind == "video" { "two frame grids from two videos (left/right)" } else { "two images side by side (left/right)" };
        let req = ChatRequest {
            system: "You compare media for a duplicate finder. Answer with compact JSON only.".into(),
            user: format!(
                "The picture shows {what}. Are they the same shot/content (re-encoded, resized, cropped slightly or recompressed counts as same; a different moment or angle is NOT the same)? Return {{\"s\":true|false,\"q\":confidence 0..1,\"r\":\"max 8 words\"}}."
            ),
            images: vec![image.clone()],
            json: true,
            max_tokens: 60,
            purpose: "verify-duplicate".into(),
            vision: true,
            no_cache: false,
        };
        let r = chat(&state, &p, req).await?;
        usage.add(&r);
        let v = client::extract_json(&r.text)?;
        let verdict = Verdict {
            same: v["s"].as_bool().unwrap_or(false),
            confidence: v["q"].as_f64().unwrap_or(0.5),
            reason: v["r"].as_str().unwrap_or("").to_string(),
            usage: Usage::default(),
        };
        let confident = verdict.confidence >= escalate_below(&state);
        last = Some(verdict);
        if confident {
            break;
        }
    }
    let mut v = last.ok_or_else(|| AppError::msg("No AI result"))?;
    v.usage = usage;
    Ok(v)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FramePick {
    pub index: usize,
    pub reason: String,
    pub usage: Usage,
}

/// Chooses the most attractive cover frame from a numbered contact sheet.
#[tauri::command]
pub async fn ai_pick_frame(state: State<'_, AppState>, sheet: ImageInput, count: usize, hint: String, lang: String) -> AppResult<FramePick> {
    let p = route(&state, Stage::Vision)?.into_iter().next().ok_or_else(|| AppError::msg("No AI provider configured"))?;
    let hint = if hint.trim().is_empty() { String::new() } else { format!(" Preference of the user: {}.", hint.trim()) };
    let req = ChatRequest {
        system: "You pick video thumbnails. Answer with compact JSON only.".into(),
        user: format!(
            "The grid shows {count} numbered frames (1..{count}, left to right, top to bottom) of one video. Pick the frame that makes the best cover: sharp, well lit, clear subject, open eyes, no motion blur, no text overlays or transitions.{hint} Return {{\"i\":number,\"r\":\"max 10 words in {}\"}}.",
            lang_name(&lang)
        ),
        images: vec![sheet],
        json: true,
        max_tokens: 60,
        purpose: "video-cover".into(),
        vision: true,
        no_cache: false,
    };
    let r = chat(&state, &p, req).await?;
    let mut usage = Usage::default();
    usage.add(&r);
    let v = client::extract_json(&r.text)?;
    let i = v["i"].as_u64().unwrap_or(1).clamp(1, count.max(1) as u64) as usize;
    Ok(FramePick { index: i - 1, reason: v["r"].as_str().unwrap_or("").to_string(), usage })
}

// ---------------------------------------------------------------- taxonomy + categorise

fn item_line(m: &db::MediaItem, allow_names: bool) -> Option<String> {
    let mut parts = Vec::new();
    if let Some(c) = m.caption.as_deref().filter(|c| !c.is_empty()) {
        parts.push(c.to_string());
    }
    if !m.tags.is_empty() {
        parts.push(m.tags.iter().take(8).cloned().collect::<Vec<_>>().join(","));
    }
    if let Some(o) = m.ocr.as_deref().filter(|o| !o.is_empty()) {
        parts.push(format!("text:{}", o.chars().take(60).collect::<String>()));
    }
    if parts.is_empty() && allow_names {
        let p = Path::new(&m.path);
        let folder = p.parent().and_then(|x| x.file_name()).map(|x| x.to_string_lossy().into_owned()).unwrap_or_default();
        parts.push(format!("{folder}/{}", p.file_stem().map(|x| x.to_string_lossy().into_owned()).unwrap_or_default()));
    }
    if parts.is_empty() {
        return None;
    }
    Some(format!("{}|{}", if m.kind == "video" { "v" } else { "i" }, parts.join("|")))
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct TaxonomyOptions {
    pub ids: Vec<i64>,
    pub count: u32,
    pub lang: String,
    pub hint: String,
    pub sample: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Taxonomy {
    pub categories: Vec<String>,
    pub usage: Usage,
}

#[tauri::command]
pub async fn ai_taxonomy(state: State<'_, AppState>, options: TaxonomyOptions) -> AppResult<Taxonomy> {
    let p = route(&state, Stage::Reason)?.remove(0);
    let allow_names = reach_of(&p.base_url) != Reach::Internet || state.permissions().send_filenames;
    let items = db::media_by_ids(&state.db(), &options.ids)?;
    let mut lines: Vec<String> = items.iter().filter_map(|m| item_line(m, allow_names)).collect();
    lines.sort();
    lines.dedup();
    let sample = options.sample.clamp(10, 400);
    if lines.len() > sample {
        let step = lines.len() as f64 / sample as f64;
        lines = (0..sample).map(|i| lines[(i as f64 * step) as usize].clone()).collect();
    }
    if lines.is_empty() {
        return Err(AppError::msg("Analyse media first (no descriptions available)"));
    }
    let req = ChatRequest {
        system: "You design folder categories for a personal media library. Answer with compact JSON only.".into(),
        user: format!(
            "Propose exactly {} mutually exclusive, practical categories in {} covering these items (i=image, v=video).{} Return {{\"c\":[names]}}.\n{}",
            options.count.clamp(2, 80),
            lang_name(&options.lang),
            if options.hint.is_empty() { String::new() } else { format!(" User wish: {}.", options.hint) },
            lines.join("\n")
        ),
        json: true,
        max_tokens: 40 + options.count * 12,
        purpose: "taxonomy".into(),
        ..Default::default()
    };
    let r = chat(&state, &p, req).await?;
    let mut usage = Usage::default();
    usage.add(&r);
    let v = client::extract_json(&r.text)?;
    let categories = v["c"].as_array().or_else(|| v.as_array()).into_iter().flatten().filter_map(|c| c.as_str().map(|s| s.trim().to_string())).filter(|s| !s.is_empty()).collect();
    Ok(Taxonomy { categories, usage })
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct CategorizeOptions {
    pub ids: Vec<i64>,
    pub categories: Vec<String>,
    pub allow_other: bool,
    pub other_label: String,
    pub batch: usize,
    pub lang: String,
    pub overwrite: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Categorized {
    pub assigned: HashMap<i64, String>,
    pub skipped: Vec<i64>,
    pub usage: Usage,
}

#[tauri::command]
pub async fn ai_categorize<R: Runtime>(app: AppHandle<R>, job: String, options: CategorizeOptions) -> AppResult<Categorized> {
    let state = app.state::<AppState>();
    let j = state.start_job(&job);
    let result = categorize(&app, &state, &j, options).await;
    state.finish_job(&job);
    result
}

async fn categorize<R: Runtime>(app: &AppHandle<R>, state: &AppState, j: &crate::state::Job, o: CategorizeOptions) -> AppResult<Categorized> {
    if o.categories.is_empty() {
        return Err(AppError::msg("No categories"));
    }
    let providers = route(state, Stage::Reason)?;
    // Double-power with both local AIs: two batches run at the same time, one per server.
    let both = state.settings()["ai"]["mode"].as_str() == Some("double") && state.settings()["ai"]["double"]["reason"].as_str() == Some("both");
    let lanes: Vec<Provider> = if both { providers.iter().take(2).cloned().collect() } else { providers.iter().take(1).cloned().collect() };
    let allow_names = lanes.iter().all(|p| reach_of(&p.base_url) != Reach::Internet) || state.permissions().send_filenames;
    let items = db::media_by_ids(&state.db(), &o.ids)?;
    let mut usage = Usage::default();
    let mut assigned = HashMap::new();
    let mut skipped = Vec::new();
    let todo: Vec<(&db::MediaItem, String)> = items
        .iter()
        .filter(|m| needs_category(m, o.overwrite))
        .filter_map(|m| match item_line(m, allow_names) {
            Some(l) => Some((m, l)),
            None => {
                skipped.push(m.id);
                None
            }
        })
        .collect();
    let cats = o.categories.iter().enumerate().map(|(i, c)| format!("{i}={c}")).collect::<Vec<_>>().join("; ");
    let batch = o.batch.clamp(5, 120);
    let total = todo.len();
    let chunks: Vec<&[(&db::MediaItem, String)]> = todo.chunks(batch).collect();
    let request = |chunk: &[(&db::MediaItem, String)]| {
        let lines = chunk.iter().enumerate().map(|(k, (_, l))| format!("{k}|{l}")).collect::<Vec<_>>().join("\n");
        ChatRequest {
            system: "You sort media into given categories. Answer with compact JSON only.".into(),
            user: format!(
                "Categories: {cats}{}. For each line (index|type|description) pick the best category number. Return {{\"a\":[category number per line, in order]}}.\n{lines}",
                if o.allow_other { "; -1=none fits" } else { "" }
            ),
            json: true,
            max_tokens: 20 + chunk.len() as u32 * 4,
            purpose: "categorize".into(),
            ..Default::default()
        }
    };
    let mut done = 0;
    for group in chunks.chunks(lanes.len().max(1)) {
        j.check()?;
        if over_budget(state, &usage) {
            return Err(AppError::msg("Token budget for this job exhausted"));
        }
        j.progress(app, "categorize", done, total, "");
        let results: Vec<AppResult<ChatResponse>> = match group {
            [a, b] => {
                let (ra, rb) = tokio::join!(chat(state, &lanes[0], request(a)), chat(state, &lanes[1], request(b)));
                vec![ra, rb]
            }
            _ => vec![chat(state, &lanes[0], request(group[0])).await],
        };
        for (chunk, r) in group.iter().zip(results) {
            let r = r?;
            usage.add(&r);
            let v = client::extract_json(&r.text)?;
            let arr = v["a"].as_array().or_else(|| v.as_array()).cloned().unwrap_or_default();
            let conn = state.db();
            for (k, (m, _)) in chunk.iter().enumerate() {
                let idx = arr.get(k).and_then(|x| x.as_i64().or_else(|| x.as_str().and_then(|s| s.parse().ok()))).unwrap_or(-1);
                let cat = if idx >= 0 && (idx as usize) < o.categories.len() {
                    o.categories[idx as usize].clone()
                } else if o.allow_other {
                    o.other_label.clone()
                } else {
                    continue;
                };
                // The user may have set it by hand while the AI was busy.
                if conn.execute("UPDATE media SET category=?2 WHERE id=?1 AND category_manual=0", params![m.id, cat])? == 0 {
                    continue;
                }
                assigned.insert(m.id, cat);
            }
            done += chunk.len();
        }
    }
    j.progress(app, "done", total, total, "");
    Ok(Categorized { assigned, skipped, usage })
}

// ---------------------------------------------------------------- speech → names

#[tauri::command]
pub async fn ai_transcribe(state: State<'_, AppState>, id: i64, wav_b64: Option<String>, lang: Option<String>) -> AppResult<Vec<client::Segment>> {
    let item = db::media_by_id(&state.db(), id)?.ok_or_else(|| AppError::msg("unknown media"))?;
    let pid = state.settings()["ai"]["sttProvider"].as_str().map(str::to_string).ok_or_else(|| AppError::msg("No speech-recognition provider configured"))?;
    let p = client::provider_by_id(&state, &pid)?;
    let max_secs = state.settings()["tools"]["persons"]["maxAudioSeconds"].as_f64().unwrap_or(600.0);
    let wav = match wav_b64 {
        Some(b) => {
            use base64::Engine;
            base64::engine::general_purpose::STANDARD.decode(b).map_err(|e| AppError::msg(e.to_string()))?
        }
        None => {
            let ff = ffmpeg::locate(state.settings()["video"]["ffmpegPath"].as_str()).ok_or_else(|| AppError::msg("ffmpeg not available"))?;
            let path = item.path.clone();
            tauri::async_runtime::spawn_blocking(move || ffmpeg::audio_wav(&ff, Path::new(&path), max_secs))
                .await
                .map_err(|e| AppError::msg(e.to_string()))??
        }
    };
    let segs = client::transcribe(&state, &p, wav, lang, "transcribe").await?;
    state.db().execute("UPDATE media SET transcript=?2 WHERE id=?1", params![id, serde_json::to_string(&segs)?])?;
    Ok(segs)
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct NameHit {
    pub name: String,
    pub t: f64,
}

fn intro_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(concat!(
            r"(?:(?i:ich bin|ich heiße|ich heisse|mein name ist|das ist|hier ist|hier spricht|my name is|i am|i'm|this is|here is|",
            r"me llamo|mi nombre es|soy|je m'appelle|je suis|c'est|voici|meu nome é|eu sou|este é|esta é)\s+)",
            r"(\p{Lu}[\p{Ll}'-]+(?:\s\p{Lu}[\p{Ll}'-]+)?)",
            r"|(?:我叫|我是|这是)(\p{Han}{2,4})",
            r"|(?:اسمي|أنا|هذا|هذه)\s+(\p{Arabic}{2,}(?:\s\p{Arabic}{2,})?)"
        ))
        .expect("static regex")
    })
}

const NOT_NAMES: &[&str] = &[
    "Leute", "Freunde", "Zusammen", "Alle", "Welt", "Everyone", "Guys", "World", "Here", "Hier", "Heute", "Today", "Ready", "Fertig",
    "Sorry", "Back", "Zurück", "Mama", "Papa", "Gonna", "Going", "Not", "Nicht", "Und", "And", "Gut", "Good", "Fine", "Okay", "Ok",
];

pub fn names_heuristic(segs: &[client::Segment]) -> Vec<NameHit> {
    let mut out = Vec::new();
    for s in segs {
        for c in intro_regex().captures_iter(&s.text) {
            let Some(m) = c.get(1).or_else(|| c.get(2)).or_else(|| c.get(3)) else { continue };
            let name = m.as_str().trim().to_string();
            let first = name.split_whitespace().next().unwrap_or("");
            if NOT_NAMES.iter().any(|n| n.eq_ignore_ascii_case(first)) {
                continue;
            }
            let hit = NameHit { name, t: (s.start + s.end) / 2.0 };
            if !out.iter().any(|h: &NameHit| h.name == hit.name) {
                out.push(hit);
            }
        }
    }
    out
}

#[tauri::command]
pub async fn ai_names(state: State<'_, AppState>, id: i64, use_llm: bool) -> AppResult<Vec<NameHit>> {
    let item = db::media_by_id(&state.db(), id)?.ok_or_else(|| AppError::msg("unknown media"))?;
    let segs: Vec<client::Segment> = item.transcript.as_deref().and_then(|t| serde_json::from_str(t).ok()).unwrap_or_default();
    let mut hits = names_heuristic(&segs);
    if use_llm && !segs.is_empty() {
        let p = route(&state, Stage::Reason)?.remove(0);
        let text = segs.iter().map(|s| format!("[{:.0}] {}", s.start, s.text)).collect::<Vec<_>>().join("\n");
        let req = ChatRequest {
            system: "You extract the names people use to introduce themselves or address someone present. Answer with compact JSON only.".into(),
            user: format!(
                "Transcript with [seconds]. Return {{\"n\":[{{\"n\":name,\"t\":seconds}}]}} only for names of people who are present/speaking; ignore celebrities mentioned in passing.\n{}",
                text.chars().take(6000).collect::<String>()
            ),
            json: true,
            max_tokens: 200,
            purpose: "names-from-speech".into(),
            ..Default::default()
        };
        let r = chat(&state, &p, req).await?;
        let v = client::extract_json(&r.text)?;
        for n in v["n"].as_array().into_iter().flatten() {
            if let Some(name) = n["n"].as_str().map(str::trim).filter(|s| !s.is_empty()) {
                if !hits.iter().any(|h| h.name.eq_ignore_ascii_case(name)) {
                    hits.push(NameHit { name: name.to_string(), t: n["t"].as_f64().unwrap_or(-1.0) });
                }
            }
        }
    }
    Ok(hits)
}

// ---------------------------------------------------------------- montage planning

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct PlanOptions {
    pub prompt: String,
    pub ids: Vec<i64>,
    pub target_seconds: f64,
    pub image_seconds: f64,
    pub clip_max_seconds: f64,
    pub max_candidates: usize,
    pub use_ai: bool,
    pub lang: String,
    pub chronological: bool,
    /// UltraFast: blurry/badly exposed shots and repeated captions are dropped
    /// algorithmically and the AI sees at most 40 candidates.
    pub ultra_fast: bool,
}

/// UltraFast pre-selection: technically usable shots, one per caption.
fn prefilter(items: &mut Vec<db::MediaItem>) {
    let before = items.clone();
    let mut seen = std::collections::HashSet::new();
    items.retain(|m| {
        let sharp_ok = m.kind != "image" || m.sharpness.is_none_or(|s| s >= 30.0);
        let light_ok = m.luma.is_none_or(|l| (20.0..=245.0).contains(&l));
        let key = m.caption.as_deref().unwrap_or("").trim().to_lowercase();
        sharp_ok && light_ok && (key.is_empty() || seen.insert(key))
    });
    // Never filter everything away – fall back to the full list.
    if items.len() < 3 {
        *items = before;
    }
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PlanItem {
    pub id: i64,
    pub path: String,
    pub kind: String,
    pub start: f64,
    pub end: f64,
    pub caption: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub title: String,
    pub items: Vec<PlanItem>,
    pub usage: Usage,
}

fn score(m: &db::MediaItem, kws: &[String]) -> f64 {
    let hay = format!(
        "{} {} {} {} {} {}",
        m.caption.as_deref().unwrap_or(""),
        m.tags.join(" "),
        m.ocr.as_deref().unwrap_or(""),
        m.category.as_deref().unwrap_or(""),
        m.place.as_deref().unwrap_or(""),
        Path::new(&m.path).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default()
    )
    .to_lowercase();
    kws.iter().filter(|k| k.len() > 2 && hay.contains(k.as_str())).count() as f64
}

#[tauri::command]
pub async fn ai_montage_plan(state: State<'_, AppState>, options: PlanOptions) -> AppResult<Plan> {
    let o = options;
    let mut items = db::media_by_ids(&state.db(), &o.ids)?;
    items.retain(|m| m.kind == "image" || m.kind == "video");
    if items.is_empty() {
        return Err(AppError::msg("No media selected"));
    }
    if o.ultra_fast {
        prefilter(&mut items);
    }
    let mut usage = Usage::default();
    let mut kws: Vec<String> = o.prompt.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|w| w.len() > 2).map(str::to_string).collect();
    let provider = if o.use_ai { Some(route(&state, Stage::Reason)?.remove(0)) } else { None };
    if let Some(p) = &provider {
        let req = ChatRequest {
            system: "You turn a video wish into search keywords. Answer with compact JSON only.".into(),
            user: format!("Wish: \"{}\". Return {{\"k\":[up to 25 lowercase keywords/synonyms in English and {}]}}.", o.prompt, lang_name(&o.lang)),
            json: true,
            max_tokens: 160,
            purpose: "montage-keywords".into(),
            ..Default::default()
        };
        let r = chat(&state, p, req).await?;
        usage.add(&r);
        if let Ok(v) = client::extract_json(&r.text) {
            kws.extend(v["k"].as_array().into_iter().flatten().filter_map(|k| k.as_str().map(str::to_lowercase)));
        }
    }
    let mut scored: Vec<(f64, &db::MediaItem)> = items.iter().map(|m| (score(m, &kws), m)).collect();
    scored.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
    let has_hits = scored.first().map(|s| s.0 > 0.0).unwrap_or(false);
    let cands: Vec<&db::MediaItem> = scored
        .into_iter()
        .filter(|(s, _)| !has_hits || *s > 0.0)
        .take(if o.ultra_fast { o.max_candidates.clamp(5, 40) } else { o.max_candidates.clamp(5, 300) })
        .map(|(_, m)| m)
        .collect();
    let dur_of = |m: &db::MediaItem| -> f64 {
        if m.kind == "video" {
            m.duration.unwrap_or(o.clip_max_seconds).min(o.clip_max_seconds.max(1.0))
        } else {
            o.image_seconds.max(0.5)
        }
    };
    let mut title = o.prompt.clone();
    let mut chosen: Vec<PlanItem> = Vec::new();
    if let Some(p) = &provider {
        let lines = cands
            .iter()
            .map(|m| {
                let len = if m.kind == "video" { format!("v{:.0}s", m.duration.unwrap_or(0.0)) } else { "i".into() };
                format!("{}|{}|{}|{}", m.id, len, m.caption.as_deref().unwrap_or(""), m.tags.iter().take(5).cloned().collect::<Vec<_>>().join(","))
            })
            .collect::<Vec<_>>()
            .join("\n");
        let req = ChatRequest {
            system: "You are a video editor planning a montage from a library. Answer with compact JSON only.".into(),
            user: format!(
                "Wish: \"{}\". Target length ≈{:.0}s; images show {:.1}s; video clips ≤{:.0}s. Pick and order the best items (id|type+length|caption|tags). For videos give in/out seconds. Return {{\"title\":\"short title in {}\",\"i\":[[id,in,out],...]}}.\n{}",
                o.prompt, o.target_seconds, o.image_seconds, o.clip_max_seconds, lang_name(&o.lang), lines
            ),
            json: true,
            max_tokens: 600,
            purpose: "montage-plan".into(),
            ..Default::default()
        };
        let r = chat(&state, p, req).await?;
        usage.add(&r);
        let v = client::extract_json(&r.text)?;
        if let Some(t) = v["title"].as_str().filter(|t| !t.is_empty()) {
            title = t.to_string();
        }
        let by_id: HashMap<i64, &db::MediaItem> = cands.iter().map(|m| (m.id, *m)).collect();
        for e in v["i"].as_array().into_iter().flatten() {
            let Some(id) = e[0].as_i64() else { continue };
            let Some(m) = by_id.get(&id) else { continue };
            let (start, end) = if m.kind == "video" {
                let d = m.duration.unwrap_or(o.clip_max_seconds);
                let s = e[1].as_f64().unwrap_or(0.0).clamp(0.0, (d - 0.5).max(0.0));
                let en = e[2].as_f64().unwrap_or(s + dur_of(m)).clamp(s + 0.5, d.max(s + 0.5)).min(s + o.clip_max_seconds.max(1.0));
                (s, en)
            } else {
                (0.0, o.image_seconds.max(0.5))
            };
            chosen.push(PlanItem { id, path: m.path.clone(), kind: m.kind.clone(), start, end, caption: m.caption.clone().unwrap_or_default() });
        }
    }
    if chosen.is_empty() {
        let mut total = 0.0;
        for m in &cands {
            if total >= o.target_seconds {
                break;
            }
            let d = dur_of(m);
            total += d;
            chosen.push(PlanItem { id: m.id, path: m.path.clone(), kind: m.kind.clone(), start: 0.0, end: d, caption: m.caption.clone().unwrap_or_default() });
        }
    }
    if o.chronological {
        let when: HashMap<i64, i64> = items.iter().map(|m| (m.id, m.taken_at.unwrap_or(m.mtime))).collect();
        chosen.sort_by_key(|c| when.get(&c.id).copied().unwrap_or(0));
    }
    Ok(Plan { title, items: chosen, usage })
}

// ---------------------------------------------------------------- utilities

#[tauri::command]
pub async fn ai_models(state: State<'_, AppState>, provider: Provider) -> AppResult<Vec<String>> {
    client::list_models(&state, &provider).await
}

#[tauri::command]
pub async fn ai_test(state: State<'_, AppState>, provider_id: String) -> AppResult<ChatResponse> {
    let p = client::provider_by_id(&state, &provider_id)?;
    let req = ChatRequest {
        system: "Reply with the single word OK.".into(),
        user: "ping".into(),
        max_tokens: 5,
        purpose: "connection-test".into(),
        no_cache: true,
        ..Default::default()
    };
    chat(&state, &p, req).await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogEntry {
    pub id: i64,
    pub ts: i64,
    pub provider: String,
    pub host: String,
    pub endpoint: String,
    pub model: Option<String>,
    pub purpose: String,
    pub local: bool,
    pub bytes_out: i64,
    pub bytes_in: i64,
    pub images: i64,
    pub payload: String,
    pub audio_secs: Option<f64>,
    pub tokens_in: Option<i64>,
    pub tokens_out: Option<i64>,
    pub ms: Option<i64>,
    pub ok: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub fn transfer_log(state: State<'_, AppState>, limit: usize) -> AppResult<Vec<LogEntry>> {
    let conn = state.db();
    let mut stmt = conn.prepare(
        "SELECT id, ts, provider, host, endpoint, model, purpose, local, bytes_out, bytes_in, images, payload, audio_secs, tokens_in, tokens_out, ms, ok, error
         FROM transfer_log ORDER BY id DESC LIMIT ?1",
    )?;
    let rows = stmt
        .query_map(params![limit.clamp(1, 5000) as i64], |r| {
            Ok(LogEntry {
                id: r.get(0)?,
                ts: r.get(1)?,
                provider: r.get(2)?,
                host: r.get(3)?,
                endpoint: r.get(4)?,
                model: r.get(5)?,
                purpose: r.get(6)?,
                local: r.get(7)?,
                bytes_out: r.get(8)?,
                bytes_in: r.get(9)?,
                images: r.get(10)?,
                payload: r.get(11)?,
                audio_secs: r.get(12)?,
                tokens_in: r.get(13)?,
                tokens_out: r.get(14)?,
                ms: r.get(15)?,
                ok: r.get(16)?,
                error: r.get(17)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

#[tauri::command]
pub fn ai_cache_clear(state: State<'_, AppState>) -> AppResult<usize> {
    Ok(state.db().execute("DELETE FROM ai_cache", [])?)
}

#[tauri::command]
pub fn media_set_category(state: State<'_, AppState>, ids: Vec<i64>, category: Option<String>) -> AppResult<()> {
    set_category(&state.db(), &ids, category)
}

/// Whether automatic categorizing may (re)assign this item. A category the user set by hand always wins – also
/// with "overwrite".
pub fn needs_category(m: &db::MediaItem, overwrite: bool) -> bool {
    !m.category_manual && (overwrite || m.category.as_deref().map(str::is_empty).unwrap_or(true))
}

/// Sets a category by hand (marked manual, so automatic categorizing keeps it). `None` clears it and hands the
/// item back to the automatic detection.
pub fn set_category(conn: &rusqlite::Connection, ids: &[i64], category: Option<String>) -> AppResult<()> {
    let category = category.map(|c| c.trim().to_string()).filter(|c| !c.is_empty());
    let manual = category.is_some();
    for id in ids {
        conn.execute("UPDATE media SET category=?2, category_manual=?3 WHERE id=?1", params![id, category, manual])?;
    }
    Ok(())
}

/// Copies the AI description of one item to near-identical ones (UltraFast sorting).
#[tauri::command]
pub fn media_copy_description(state: State<'_, AppState>, from: i64, to: Vec<i64>) -> AppResult<usize> {
    let conn = state.db();
    let mut n = 0;
    for id in to {
        n += conn.execute(
            "UPDATE media SET caption=s.caption, tags=s.tags, ocr=s.ocr, place=COALESCE(NULLIF(media.place,''), s.place) FROM (SELECT caption, tags, ocr, place FROM media WHERE id=?1) AS s WHERE media.id=?2",
            params![from, id],
        )?;
    }
    Ok(n)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn seg(t: &str) -> client::Segment {
        client::Segment { start: 1.0, end: 3.0, text: t.into() }
    }

    #[test]
    fn least_busy_provider_goes_first() {
        let p = |id: &str| Provider { id: id.into(), ..Default::default() };
        let _a = BusyGuard::enter("test-a");
        let order = least_busy_first(vec![p("test-a"), p("test-b")]);
        assert_eq!(order[0].id, "test-b");
        drop(_a);
        assert_eq!(least_busy_first(vec![p("test-a"), p("test-b")])[0].id, "test-a");
    }

    #[test]
    fn heuristic_names() {
        let hits = names_heuristic(&[seg("Hallo Leute, ich bin Lena Schmidt und das ist mein Kanal"), seg("Hi, my name is Tom.")]);
        let names: Vec<_> = hits.iter().map(|h| h.name.as_str()).collect();
        assert!(names.contains(&"Lena Schmidt"));
        assert!(names.contains(&"Tom"));
        assert!(!names.iter().any(|n| n.starts_with("Leute")));
    }

    #[test]
    fn no_name_from_lowercase() {
        assert!(names_heuristic(&[seg("this is great")]).is_empty());
    }

    #[test]
    fn description_parsing() {
        let d = parse_description(&json!({"c": "Beach at sunset", "t": ["Beach", " sunset "], "q": 0.9, "p": 2}));
        assert_eq!(d.tags, vec!["beach", "sunset"]);
        assert_eq!(d.people, 2);
        assert!((d.confidence - 0.9).abs() < 1e-9);
    }

    #[test]
    fn manual_category_wins_over_automatic_categorizing() {
        let dir = std::env::temp_dir().join(format!("aiomm-cat-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let conn = crate::db::open(&dir.join("t.db")).unwrap();
        conn.execute("INSERT INTO media(path, kind, ext, size, mtime, category) VALUES ('/a.jpg','image','jpg',1,1,'Natur')", []).unwrap();
        let id = conn.last_insert_rowid();
        let item = |c: &rusqlite::Connection| crate::db::media_by_id(c, id).unwrap().unwrap();
        // Automatic category: overwrite may replace it.
        assert!(!item(&conn).category_manual);
        assert!(needs_category(&item(&conn), true));
        assert!(!needs_category(&item(&conn), false));
        set_category(&conn, &[id], Some("Familie".into())).unwrap();
        let m = item(&conn);
        assert_eq!((m.category.as_deref(), m.category_manual), (Some("Familie"), true));
        assert!(!needs_category(&m, true), "overwrite must not touch a manual category");
        // Clearing hands it back to the automatic detection.
        set_category(&conn, &[id], None).unwrap();
        let m = item(&conn);
        assert_eq!((m.category.as_deref(), m.category_manual), (None, false));
        assert!(needs_category(&m, false));
        std::fs::remove_dir_all(&dir).ok();
    }
}
