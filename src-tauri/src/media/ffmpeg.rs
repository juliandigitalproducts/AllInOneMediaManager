// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! Optional ffmpeg/ffprobe integration (desktop only). ffmpeg is never bundled;
//! All-in-One Media Manager uses an installation found on the system or a user-specified path.
//! FFmpeg is a trademark of Fabrice Bellard; ffmpeg itself is LGPL/GPL software.

use crate::error::{AppError, AppResult};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::time::{Duration, Instant};

/// Upper bounds for ffmpeg/ffprobe calls (AIO-6). A broken file or a hanging network path must not keep a process and
/// a blocking thread alive until the app quits.
const PROBE_TIMEOUT: Duration = Duration::from_secs(60);
const FRAME_TIMEOUT: Duration = Duration::from_secs(120);
const DECODE_TIMEOUT: Duration = Duration::from_secs(2 * 3600);
/// Rendering/remuxing: generous, long montages take a while – cancellation is the normal way out.
pub const RUN_TIMEOUT: Duration = Duration::from_secs(6 * 3600);

/// Runs [cmd] like `Command::output`, but kills the child when [timeout] passes or [cancel] returns true.
pub fn output_bounded(cmd: &mut Command, timeout: Duration, cancel: Option<&dyn Fn() -> bool>) -> AppResult<Output> {
    let mut child = cmd.stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()?;
    // Both pipes are drained on their own threads, so a chatty process can never block on a full pipe.
    let drain = |pipe: Option<Box<dyn Read + Send>>| {
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            if let Some(mut p) = pipe {
                let _ = p.read_to_end(&mut buf);
            }
            buf
        })
    };
    let out_t = drain(child.stdout.take().map(|p| Box::new(p) as Box<dyn Read + Send>));
    let err_t = drain(child.stderr.take().map(|p| Box::new(p) as Box<dyn Read + Send>));
    let started = Instant::now();
    let status = loop {
        if let Some(st) = child.try_wait()? {
            break st;
        }
        let cancelled = cancel.is_some_and(|c| c());
        if cancelled || started.elapsed() >= timeout {
            let _ = child.kill();
            let _ = child.wait();
            let _ = out_t.join();
            let _ = err_t.join();
            return Err(if cancelled {
                AppError::Cancelled
            } else {
                AppError::msg(format!("ffmpeg did not finish within {} s and was stopped", timeout.as_secs()))
            });
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    let stdout = out_t.join().unwrap_or_default();
    let stderr = err_t.join().unwrap_or_default();
    Ok(Output { status, stdout, stderr })
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tools {
    pub ffmpeg: PathBuf,
    pub ffprobe: PathBuf,
    pub version: String,
}

fn exe(name: &str) -> String {
    if cfg!(windows) {
        format!("{name}.exe")
    } else {
        name.to_string()
    }
}

fn candidates(custom: Option<&str>) -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(c) = custom.filter(|c| !c.is_empty()) {
        let p = PathBuf::from(c);
        dirs.push(if p.is_file() { p.parent().map(Path::to_path_buf).unwrap_or(p) } else { p });
    }
    if let Some(path) = std::env::var_os("PATH") {
        dirs.extend(std::env::split_paths(&path));
    }
    for d in [
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/usr/bin",
        "/opt/local/bin",
        "C:\\ffmpeg\\bin",
        "C:\\Program Files\\ffmpeg\\bin",
    ] {
        dirs.push(PathBuf::from(d));
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        dirs.push(PathBuf::from(local).join("Microsoft").join("WinGet").join("Links"));
    }
    dirs
}

/// A regular file the user may execute. The ffmpeg folder comes from settings the web view can write, so a file
/// that merely carries the right name (e.g. one written through `save_bytes`, which never sets the execute bit) must
/// not be started. On Windows the name check (`ffmpeg.exe`) plus `save_bytes` refusing non-media extensions covers it.
fn is_executable(p: &Path) -> bool {
    let Ok(md) = std::fs::metadata(p) else { return false };
    if !md.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        md.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

#[cfg(test)]
thread_local! {
    /// Lets tests on this thread behave as on a device without ffmpeg (Android, iOS, no install).
    pub static HIDE_FOR_TEST: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

fn hidden_for_test() -> bool {
    #[cfg(test)]
    {
        HIDE_FOR_TEST.with(|h| h.get())
    }
    #[cfg(not(test))]
    {
        false
    }
}

/// Locates ffmpeg + ffprobe. Returns `None` on mobile or when not installed.
pub fn locate(custom: Option<&str>) -> Option<Tools> {
    if cfg!(any(target_os = "android", target_os = "ios")) || hidden_for_test() {
        return None;
    }
    for dir in candidates(custom) {
        let ffmpeg = dir.join(exe("ffmpeg"));
        let ffprobe = dir.join(exe("ffprobe"));
        if is_executable(&ffmpeg) && is_executable(&ffprobe) {
            let version = output_bounded(command(&ffmpeg).arg("-version"), PROBE_TIMEOUT, None)
                .ok()
                .and_then(|o| String::from_utf8(o.stdout).ok())
                .and_then(|s| s.lines().next().map(str::to_string))
                .unwrap_or_default();
            if !version.is_empty() {
                return Some(Tools { ffmpeg, ffprobe, version });
            }
        }
    }
    None
}

/// Creates a command without a console window flashing up on Windows.
pub fn command(program: &Path) -> Command {
    #[allow(unused_mut)]
    let mut c = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        c.creation_flags(CREATE_NO_WINDOW);
    }
    c.stdin(Stdio::null());
    c
}

#[derive(Debug, Default, Clone)]
pub struct Probe {
    pub duration: f64,
    pub width: i64,
    pub height: i64,
    pub has_audio: bool,
}

pub fn probe(t: &Tools, file: &Path) -> AppResult<Probe> {
    let out = output_bounded(
        command(&t.ffprobe).args(["-v", "error", "-print_format", "json", "-show_format", "-show_streams"]).arg(file),
        PROBE_TIMEOUT,
        None,
    )?;
    if !out.status.success() {
        return Err(AppError::msg(String::from_utf8_lossy(&out.stderr).trim().to_string()));
    }
    let v: serde_json::Value = serde_json::from_slice(&out.stdout)?;
    let mut p = Probe {
        duration: v["format"]["duration"].as_str().and_then(|s| s.parse().ok()).unwrap_or(0.0),
        ..Default::default()
    };
    for s in v["streams"].as_array().into_iter().flatten() {
        match s["codec_type"].as_str() {
            Some("video") if p.width == 0 => {
                p.width = s["width"].as_i64().unwrap_or(0);
                p.height = s["height"].as_i64().unwrap_or(0);
                if p.duration <= 0.0 {
                    p.duration = s["duration"].as_str().and_then(|d| d.parse().ok()).unwrap_or(0.0);
                }
            }
            Some("audio") => p.has_audio = true,
            _ => {}
        }
    }
    Ok(p)
}

/// Extracts one frame at `t` seconds scaled to `size×size` RGB24.
pub fn frame_rgb(t: &Tools, file: &Path, at: f64, size: u32) -> AppResult<Vec<u8>> {
    let out = output_bounded(command(&t.ffmpeg)
        .args(["-v", "error", "-ss", &format!("{at:.3}")])
        .arg("-i")
        .arg(file)
        .args([
            "-frames:v",
            "1",
            "-vf",
            &format!("scale={size}:{size}:flags=area"),
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "-",
        ])
        , FRAME_TIMEOUT, None)?;
    let need = (size * size * 3) as usize;
    if out.stdout.len() < need {
        return Err(AppError::msg(format!("ffmpeg returned no frame at {at:.1}s")));
    }
    Ok(out.stdout[..need].to_vec())
}

/// Extracts frames every `interval` seconds within `[start, start+len]` as `size×size` RGB24.
pub fn frames_dense(t: &Tools, file: &Path, start: f64, len: f64, interval: f64, size: u32) -> AppResult<Vec<(f32, Vec<u8>)>> {
    let out = output_bounded(command(&t.ffmpeg)
        .args(["-v", "error", "-ss", &format!("{start:.3}"), "-t", &format!("{len:.3}")])
        .arg("-i")
        .arg(file)
        .args([
            "-vf",
            &format!("fps=1/{interval},scale={size}:{size}:flags=area"),
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "-",
        ])
        , DECODE_TIMEOUT, None)?;
    let n = (size * size * 3) as usize;
    Ok(out
        .stdout
        .chunks_exact(n)
        .enumerate()
        .map(|(i, c)| ((start + i as f64 * interval) as f32, c.to_vec()))
        .collect())
}

/// Full decode test; returns the error lines ffmpeg reports (empty = healthy).
pub fn verify(t: &Tools, file: &Path) -> AppResult<Vec<String>> {
    let out = output_bounded(command(&t.ffmpeg)
        .args(["-v", "error", "-xerror"])
        .arg("-i")
        .arg(file)
        .args(["-f", "null", "-"])
        , DECODE_TIMEOUT, None)?;
    let err = String::from_utf8_lossy(&out.stderr);
    let mut lines: Vec<String> = err.lines().map(str::to_string).filter(|l| !l.trim().is_empty()).collect();
    if !out.status.success() && lines.is_empty() {
        lines.push(format!("ffmpeg exit status {}", out.status));
    }
    lines.truncate(20);
    Ok(lines)
}

/// Runs ffmpeg with the given arguments, returning stderr on failure. Stopped after `RUN_TIMEOUT`.
pub fn run(t: &Tools, args: &[String]) -> AppResult<()> {
    run_cancellable(t, args, None)
}

/// Like [run], but the process is killed as soon as [cancel] returns true (job cancelled) – AIO-6.
pub fn run_cancellable(t: &Tools, args: &[String], cancel: Option<&dyn Fn() -> bool>) -> AppResult<()> {
    let out = output_bounded(command(&t.ffmpeg).args(["-y", "-hide_banner", "-v", "error"]).args(args), RUN_TIMEOUT, cancel)?;
    if out.status.success() {
        Ok(())
    } else {
        Err(AppError::msg(String::from_utf8_lossy(&out.stderr).trim().chars().take(2000).collect::<String>()))
    }
}

/// 16 kHz mono WAV of the audio track (for speech recognition).
pub fn audio_wav(t: &Tools, file: &Path, max_secs: f64) -> AppResult<Vec<u8>> {
    let out = output_bounded(command(&t.ffmpeg)
        .args(["-v", "error"])
        .arg("-i")
        .arg(file)
        .args(["-t", &format!("{max_secs:.0}"), "-vn", "-ac", "1", "-ar", "16000", "-f", "wav", "-"])
        , DECODE_TIMEOUT, None)?;
    if out.stdout.len() < 100 {
        return Err(AppError::msg("No audio track"));
    }
    Ok(out.stdout)
}
