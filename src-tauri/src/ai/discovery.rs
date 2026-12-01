// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! Auto-discovery of AI servers running on this device (always allowed, no
//! data leaves the machine) and – only with explicit permission – in the LAN.

use super::client::{check_reach, reach_of, Reach};
use crate::error::AppResult;
use crate::state::AppState;
use serde::Serialize;
use serde_json::Value;
use std::net::{Ipv4Addr, UdpSocket};
use std::time::Duration;
use tauri::State;

struct Probe {
    name: &'static str,
    port: u16,
    kind: &'static str,
    path: &'static str,
    base: &'static str,
}

const PROBES: &[Probe] = &[
    Probe {
        name: "Ollama",
        port: 11434,
        kind: "ollama",
        path: "/api/tags",
        base: "",
    },
    Probe {
        name: "oMLX (Apple Silicon)",
        port: 1060,
        kind: "openai",
        path: "/v1/models",
        base: "/v1",
    },
    Probe {
        name: "LM Studio",
        port: 1234,
        kind: "openai",
        path: "/v1/models",
        base: "/v1",
    },
    Probe {
        name: "llama.cpp / MLX / LocalAI",
        port: 8080,
        kind: "openai",
        path: "/v1/models",
        base: "/v1",
    },
    Probe {
        name: "vLLM / mlx-openai-server / speaches",
        port: 8000,
        kind: "openai",
        path: "/v1/models",
        base: "/v1",
    },
    Probe {
        name: "Jan",
        port: 1337,
        kind: "openai",
        path: "/v1/models",
        base: "/v1",
    },
    Probe {
        name: "KoboldCpp",
        port: 5001,
        kind: "openai",
        path: "/v1/models",
        base: "/v1",
    },
    Probe {
        name: "text-generation-webui",
        port: 5000,
        kind: "openai",
        path: "/v1/models",
        base: "/v1",
    },
    Probe {
        name: "GPT4All",
        port: 4891,
        kind: "openai",
        path: "/v1/models",
        base: "/v1",
    },
    Probe {
        name: "whisper.cpp server",
        port: 8081,
        kind: "whispercpp",
        path: "/",
        base: "",
    },
    Probe {
        name: "ComfyUI",
        port: 8188,
        kind: "comfyui",
        path: "/system_stats",
        base: "",
    },
];

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    pub name: String,
    pub kind: String,
    pub base_url: String,
    pub models: Vec<String>,
    /// Models that accept images (Ollama reports this via /api/show capabilities).
    pub vision: Vec<String>,
    pub reach: Reach,
    /// Hint about the inference engine, e.g. "mlx" for Apple-Silicon optimised servers.
    pub engine: String,
}

/// `token`: bearer token the user typed for a server that requires one (manual check only; auto-discovery sends none).
async fn probe(
    client: &reqwest::Client,
    host: &str,
    p: &Probe,
    timeout: Duration,
    token: Option<&str>,
) -> Option<Found> {
    let token = token.map(str::trim).filter(|t| !t.is_empty());
    let with_token = |req: reqwest::RequestBuilder| match token {
        Some(t) => req.bearer_auth(t),
        None => req,
    };
    let url = format!("http://{host}:{}{}", p.port, p.path);
    let resp = with_token(client.get(&url)).timeout(timeout).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let text = resp.text().await.ok()?;
    let v: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    let models: Vec<String> = if p.kind == "ollama" {
        v["models"]
            .as_array()?
            .iter()
            .filter_map(|m| m["name"].as_str().map(str::to_string))
            .collect()
    } else if p.kind == "whispercpp" {
        if !text.to_lowercase().contains("whisper") {
            return None;
        }
        vec!["whisper".into()]
    } else if p.kind == "comfyui" {
        if !v["system"].is_object() {
            return None;
        }
        Vec::new()
    } else {
        v["data"]
            .as_array()?
            .iter()
            .filter_map(|m| m["id"].as_str().map(str::to_string))
            .collect()
    };
    let lower = text.to_lowercase();
    let engine = if lower.contains("mlx") {
        "mlx"
    } else if lower.contains("gguf") || lower.contains("llamacpp") || p.kind == "ollama" {
        "gguf"
    } else {
        ""
    };
    let mut vision = Vec::new();
    if p.kind == "ollama" {
        for m in models.iter().take(40) {
            let show = with_token(client.post(format!("http://{host}:{}/api/show", p.port)))
                .json(&serde_json::json!({ "model": m }))
                .timeout(Duration::from_secs(3))
                .send()
                .await;
            if let Ok(r) = show {
                if let Ok(v) = r.json::<Value>().await {
                    if v["capabilities"]
                        .as_array()
                        .is_some_and(|c| c.iter().any(|x| x == "vision"))
                    {
                        vision.push(m.clone());
                    }
                }
            }
        }
    }
    Some(Found {
        vision,
        name: p.name.to_string(),
        kind: p.kind.to_string(),
        base_url: format!("http://{host}:{}{}", p.port, p.base),
        models,
        reach: if host == "127.0.0.1" {
            Reach::Device
        } else {
            Reach::Lan
        },
        engine: engine.to_string(),
    })
}

/// Host typed into the manual form: a hostname or IP, never a URL or a port.
pub fn normalize_host(host: &str) -> AppResult<String> {
    let host = host.trim();
    let bare = host
        .strip_prefix('[')
        .and_then(|s| s.strip_suffix(']'))
        .unwrap_or(host);
    if bare.is_empty()
        || bare.len() > 253
        || bare.chars().any(|c| {
            c.is_whitespace() || matches!(c, '/' | '\\' | '@' | '?' | '#' | '%' | '[' | ']')
        })
    {
        return Err(crate::error::AppError::msg("Invalid host"));
    }
    let ipv6 = bare.contains("::") || bare.matches(':').count() >= 2;
    if bare.contains(':') && !ipv6 {
        return Err(crate::error::AppError::msg("Invalid host"));
    }
    Ok(bare.to_string())
}

fn url_host(bare: &str) -> String {
    if bare.contains(':') {
        format!("[{bare}]")
    } else {
        bare.to_string()
    }
}

/// Same classification as `reach_of` / the UI's `reachOf`, for a host without a scheme.
pub fn reach_for_host(bare: &str) -> Reach {
    reach_of(&format!("http://{}/", url_host(bare)))
}

/// Probe description for a protocol the user picked, at the port they picked.
fn probe_for(kind: &str, port: u16) -> AppResult<Probe> {
    let template = PROBES.iter().find(|p| p.kind == kind).ok_or_else(|| {
        crate::error::AppError::msg(format!("Protocol '{kind}' cannot be checked this way"))
    })?;
    let known = PROBES.iter().find(|p| p.kind == kind && p.port == port);
    let name = known.map(|p| p.name).unwrap_or(match kind {
        "ollama" => "Ollama",
        "whispercpp" => "whisper.cpp server",
        "comfyui" => "ComfyUI",
        _ => "OpenAI-compatible",
    });
    Ok(Probe {
        name,
        port,
        kind: template.kind,
        path: template.path,
        base: template.base,
    })
}

/// Checks one host:port with the same probe used by auto-discovery.
/// Device addresses need no permission; LAN needs network; the internet needs remote AI too.
#[tauri::command]
pub async fn ai_probe(
    state: State<'_, AppState>,
    host: String,
    port: u16,
    kind: String,
    token: Option<String>,
) -> AppResult<Found> {
    let bare = normalize_host(&host)?;
    if port == 0 {
        return Err(crate::error::AppError::msg("Invalid port"));
    }
    let reach = reach_for_host(&bare);
    check_reach(&state.permissions(), reach)?;
    let spec = probe_for(&kind, port)?;
    let client = reqwest::Client::builder().no_proxy().build()?;
    let timeout = Duration::from_millis(if reach == Reach::Device { 2500 } else { 4000 });
    let mut found = probe(&client, &url_host(&bare), &spec, timeout, token.as_deref())
        .await
        .ok_or_else(|| {
            crate::error::AppError::msg(format!("No AI server answered at {bare}:{port}"))
        })?;
    // `probe` only distinguishes this machine from a LAN scan. A typed address can be either, or the internet.
    found.reach = reach;
    Ok(found)
}

/// The primary IPv4 of this machine. `connect` on UDP only selects a route;
/// no packet is sent.
fn local_ipv4() -> Option<Ipv4Addr> {
    let s = UdpSocket::bind("0.0.0.0:0").ok()?;
    s.connect("10.254.254.254:9").ok()?;
    match s.local_addr().ok()?.ip() {
        std::net::IpAddr::V4(v4) if v4.is_private() => Some(v4),
        _ => None,
    }
}

#[tauri::command]
pub async fn ai_discover(state: State<'_, AppState>, lan: bool) -> AppResult<Vec<Found>> {
    let client = reqwest::Client::builder().no_proxy().build()?;
    let mut hosts = vec!["127.0.0.1".to_string()];
    if lan {
        check_reach(&state.permissions(), Reach::Lan)?;
        crate::settings::Permissions::require(state.permissions().lan_discovery, "lanDiscovery")?;
        if let Some(ip) = local_ipv4() {
            let o = ip.octets();
            hosts.extend(
                (1..=254u8)
                    .filter(|&d| d != o[3])
                    .map(|d| format!("{}.{}.{}.{d}", o[0], o[1], o[2])),
            );
        }
    }
    let sem = std::sync::Arc::new(tokio::sync::Semaphore::new(96));
    let mut tasks = Vec::new();
    for host in hosts {
        for (i, _) in PROBES.iter().enumerate() {
            let client = client.clone();
            let host = host.clone();
            let sem = sem.clone();
            let timeout = Duration::from_millis(if host == "127.0.0.1" { 900 } else { 350 });
            tasks.push(tokio::spawn(async move {
                let _permit = sem.acquire().await.ok()?;
                probe(&client, &host, &PROBES[i], timeout, None).await
            }));
        }
    }
    let mut found = Vec::new();
    for t in tasks {
        if let Ok(Some(f)) = t.await {
            found.push(f);
        }
    }
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A local server that only answers with the right bearer token (e.g. behind a proxy): the token typed in the
    /// "add server" dialog is sent with the check; auto-discovery sends none.
    #[test]
    fn manual_check_sends_the_token() {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for stream in listener.incoming().take(3) {
                let mut s = stream.unwrap();
                let mut buf = [0u8; 4096];
                let n = s.read(&mut buf).unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]).to_lowercase();
                let reply = if req.contains("authorization: bearer s3cret") {
                    let body = r#"{"data":[{"id":"llama3"}]}"#;
                    format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len())
                } else {
                    "HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_string()
                };
                let _ = s.write_all(reply.as_bytes());
            }
        });
        let spec = probe_for("openai", port).unwrap();
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let t = Duration::from_secs(3);
        tauri::async_runtime::block_on(async {
            assert!(probe(&client, "127.0.0.1", &spec, t, None).await.is_none(), "without token: 401");
            assert!(probe(&client, "127.0.0.1", &spec, t, Some("  ")).await.is_none(), "a blank token is not sent");
            let found = probe(&client, "127.0.0.1", &spec, t, Some(" s3cret ")).await.expect("with token");
            assert_eq!(found.models, vec!["llama3".to_string()]);
        });
    }

    #[test]
    fn manual_probe_specs() {
        assert_eq!(normalize_host(" 127.0.0.1 ").unwrap(), "127.0.0.1");
        assert_eq!(normalize_host("localhost").unwrap(), "localhost");
        assert_eq!(normalize_host("[::1]").unwrap(), "::1");
        assert!(normalize_host("127.0.0.1:11434").is_err());
        assert!(normalize_host("bad host").is_err());
        assert!(normalize_host("http://127.0.0.1").is_err());
        assert!(normalize_host("").is_err());
        assert_eq!(reach_for_host("127.0.0.1"), Reach::Device);
        assert_eq!(reach_for_host("localhost"), Reach::Device);
        assert_eq!(reach_for_host("::1"), Reach::Device);
        assert_eq!(reach_for_host("192.168.1.5"), Reach::Lan);
        assert_eq!(reach_for_host("api.openai.com"), Reach::Internet);
        let ollama = probe_for("ollama", 11434).unwrap();
        assert_eq!(
            (ollama.path, ollama.port, ollama.name),
            ("/api/tags", 11434, "Ollama")
        );
        let lm = probe_for("openai", 1234).unwrap();
        assert_eq!(lm.name, "LM Studio");
        let custom = probe_for("openai", 9999).unwrap();
        assert_eq!(
            (custom.path, custom.base, custom.name),
            ("/v1/models", "/v1", "OpenAI-compatible")
        );
        assert!(probe_for("anthropic", 443).is_err());
        assert!(probe_for("ondevice", 1).is_err());
    }
}
