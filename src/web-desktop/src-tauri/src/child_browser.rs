use std::net::IpAddr;
#[cfg(feature = "desktop-gui")]
use std::sync::{Arc, Condvar, Mutex};
#[cfg(feature = "desktop-gui")]
use std::time::{Duration, Instant};
use url::Url;

use crate::webview_interceptor::{parse_and_order_capture_payload, CaptureBridgePayload};

pub const BRIDGE_CAPTURE_HOST: &str = "wbtoon-bridge.invalid";
pub const CHILD_WEBVIEW_LABEL: &str = "wbtoon-embedded-browser";

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WebviewRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

pub fn sanitize_bounds(x: f64, y: f64, width: f64, height: f64) -> WebviewRect {
    WebviewRect {
        x: if x.is_finite() && x >= 0.0 { x } else { 0.0 },
        y: if y.is_finite() && y >= 0.0 { y } else { 0.0 },
        width: if width.is_finite() && width >= 120.0 {
            width
        } else {
            120.0
        },
        height: if height.is_finite() && height >= 120.0 {
            height
        } else {
            120.0
        },
    }
}

pub fn is_private_or_reserved_host(host: &str) -> bool {
    let lower = host.trim().to_ascii_lowercase();
    if lower.is_empty() || lower == "localhost" || lower.ends_with(".local") {
        return true;
    }

    let trimmed_ip = lower.trim_start_matches('[').trim_end_matches(']');
    if let Ok(ip) = trimmed_ip.parse::<IpAddr>() {
        return match ip {
            IpAddr::V4(v4) => {
                let o = v4.octets();
                v4.is_loopback()
                    || v4.is_private()
                    || v4.is_link_local()
                    || v4.is_unspecified()
                    || o[0] == 0
                    || (o[0] == 100 && (o[1] & 0xC0) == 64)
            }
            IpAddr::V6(v6) => {
                v6.is_loopback()
                    || v6.is_unspecified()
                    || v6.is_unique_local()
                    || v6.is_unicast_link_local()
            }
        };
    }

    false
}

pub fn try_unwrap_duckduckgo_redirect(parsed: &Url) -> Option<Url> {
    let host = parsed.host_str()?.to_ascii_lowercase();
    let is_ddg = (host == "duckduckgo.com" || host.ends_with(".duckduckgo.com"))
        && parsed.path().starts_with("/l/");
    if !is_ddg {
        return None;
    }

    for (k, v) in parsed.query_pairs() {
        if k.eq_ignore_ascii_case("uddg") {
            if let Ok(inner) = Url::parse(v.as_ref()) {
                if inner.scheme() == "http" || inner.scheme() == "https" {
                    return Some(inner);
                }
            }
        }
    }
    None
}

pub fn normalize_and_validate_external_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok("https://www.google.com".to_string());
    }

    let candidate = if trimmed.starts_with("//") {
        format!("https:{trimmed}")
    } else if trimmed.contains("://") {
        trimmed.to_string()
    } else if !trimmed.contains(' ') && trimmed.contains('.') {
        format!("https://{trimmed}")
    } else {
        let encoded: String = url::form_urlencoded::byte_serialize(trimmed.as_bytes()).collect();
        return Ok(format!("https://lite.duckduckgo.com/lite/?q={encoded}"));
    };

    let mut parsed = Url::parse(&candidate).map_err(|e| format!("Invalid URL '{trimmed}': {e}"))?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err(format!("Only HTTP/HTTPS URLs are permitted (got {}).", parsed.scheme()));
    }

    if let Some(unwrapped) = try_unwrap_duckduckgo_redirect(&parsed) {
        parsed = unwrapped;
    }

    let host = parsed.host_str().unwrap_or_default();
    if is_private_or_reserved_host(host) {
        return Err(format!("Blocked private or local hostname '{host}'."));
    }

    Ok(parsed.to_string())
}

pub fn decode_bridge_navigation_url(nav_url: &str) -> Option<Result<CaptureBridgePayload, String>> {
    let parsed = Url::parse(nav_url).ok()?;
    let host = parsed.host_str()?;
    if !host.eq_ignore_ascii_case(BRIDGE_CAPTURE_HOST) {
        return None;
    }

    let data = parsed
        .query_pairs()
        .find(|(k, _)| k == "data")
        .map(|(_, v)| v.into_owned())?;

    Some(parse_and_order_capture_payload(&data))
}

#[cfg(feature = "desktop-gui")]
#[derive(Default)]
pub struct EmbeddedBrowserState {
    capture_slot: Arc<(Mutex<(u64, Option<Result<CaptureBridgePayload, String>>)>, Condvar)>,
}

#[cfg(feature = "desktop-gui")]
fn resolve_persistent_webview2_dir() -> std::path::PathBuf {
    let base = std::env::var_os("LOCALAPPDATA")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    let profile_dir = base.join("WbtoonStudio").join("webview2-profile");
    let _ = std::fs::create_dir_all(&profile_dir);
    profile_dir
}

#[cfg(feature = "desktop-gui")]
#[tauri::command]
pub fn wb_webview_open(
    app: tauri::AppHandle,
    state: tauri::State<'_, EmbeddedBrowserState>,
    url: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<String, String> {
    use tauri::{webview::WebviewBuilder, Emitter, LogicalPosition, LogicalSize, Manager, WebviewUrl};

    let validated = normalize_and_validate_external_url(&url)?;
    let parsed: Url = validated.parse().map_err(|e: url::ParseError| e.to_string())?;
    let rect = sanitize_bounds(x, y, width, height);

    if let Some(existing) = app.get_webview(CHILD_WEBVIEW_LABEL) {
        existing
            .set_position(LogicalPosition::new(rect.x, rect.y))
            .map_err(|e| e.to_string())?;
        existing
            .set_size(LogicalSize::new(rect.width, rect.height))
            .map_err(|e| e.to_string())?;
        let _ = existing.show();
        existing.navigate(parsed).map_err(|e| e.to_string())?;
        return Ok(validated);
    }

    let window = app
        .get_window("main")
        .ok_or_else(|| "Main window not available for child WebView2".to_string())?;

    let slot_for_nav = Arc::clone(&state.capture_slot);
    let app_for_nav = app.clone();
    let app_for_unwrapped = app.clone();

    let builder = WebviewBuilder::new(CHILD_WEBVIEW_LABEL, WebviewUrl::External(parsed))
        .data_directory(resolve_persistent_webview2_dir())
        .initialization_script(include_str!(
            "../../../packages/universal-capture/dist/universal-capture.iife.js"
        ))
        .on_navigation(move |nav_url| {
            let nav_str = nav_url.as_str();
            if let Some(decoded_res) = decode_bridge_navigation_url(nav_str) {
                let (lock, cvar) = &*slot_for_nav;
                if let Ok(mut guard) = lock.lock() {
                    guard.0 = guard.0.saturating_add(1);
                    guard.1 = Some(decoded_res.clone());
                    cvar.notify_all();
                }
                if let Ok(payload) = decoded_res {
                    let _ = app_for_nav.emit("wb-webview-captured", payload);
                }
                return false;
            }

            if nav_url.scheme() == "about" || nav_url.scheme() == "data" || nav_url.scheme() == "blob" {
                return true;
            }

            if let Some(unwrapped) = try_unwrap_duckduckgo_redirect(nav_url) {
                if !is_private_or_reserved_host(unwrapped.host_str().unwrap_or_default()) {
                    let app_clone = app_for_unwrapped.clone();
                    std::thread::spawn(move || {
                        if let Some(wv) = app_clone.get_webview(CHILD_WEBVIEW_LABEL) {
                            let _ = wv.navigate(unwrapped);
                        }
                    });
                    return false;
                }
            }

            if (nav_url.scheme() != "http" && nav_url.scheme() != "https")
                || is_private_or_reserved_host(nav_url.host_str().unwrap_or_default())
            {
                return false;
            }

            let _ = app_for_nav.emit("wb-webview-navigated", nav_str.to_string());
            true
        });

    window
        .add_child(
            builder,
            LogicalPosition::new(rect.x, rect.y),
            LogicalSize::new(rect.width, rect.height),
        )
        .map_err(|e| format!("Failed to attach native WebView2 child view: {e}"))?;

    Ok(validated)
}

#[cfg(feature = "desktop-gui")]
#[tauri::command]
pub fn wb_webview_bounds(
    app: tauri::AppHandle,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    use tauri::{LogicalPosition, LogicalSize, Manager};
    let rect = sanitize_bounds(x, y, width, height);
    if let Some(webview) = app.get_webview(CHILD_WEBVIEW_LABEL) {
        webview
            .set_position(LogicalPosition::new(rect.x, rect.y))
            .map_err(|e| e.to_string())?;
        webview
            .set_size(LogicalSize::new(rect.width, rect.height))
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(feature = "desktop-gui")]
#[tauri::command]
pub fn wb_webview_navigate(app: tauri::AppHandle, url: String) -> Result<String, String> {
    use tauri::Manager;
    let validated = normalize_and_validate_external_url(&url)?;
    let parsed: Url = validated.parse().map_err(|e: url::ParseError| e.to_string())?;
    let webview = app
        .get_webview(CHILD_WEBVIEW_LABEL)
        .ok_or_else(|| "Embedded WebView2 is not open.".to_string())?;
    webview.navigate(parsed).map_err(|e| e.to_string())?;
    Ok(validated)
}

#[cfg(feature = "desktop-gui")]
#[tauri::command]
pub fn wb_webview_history(app: tauri::AppHandle, action: String) -> Result<(), String> {
    use tauri::Manager;
    let webview = app
        .get_webview(CHILD_WEBVIEW_LABEL)
        .ok_or_else(|| "Embedded WebView2 is not open.".to_string())?;
    let script = match action.trim().to_ascii_lowercase().as_str() {
        "back" => "history.back();",
        "forward" => "history.forward();",
        _ => "location.reload();",
    };
    webview.eval(script).map_err(|e| e.to_string())
}

#[cfg(feature = "desktop-gui")]
#[tauri::command]
pub fn wb_webview_visibility(app: tauri::AppHandle, visible: bool) -> Result<(), String> {
    use tauri::Manager;
    if let Some(webview) = app.get_webview(CHILD_WEBVIEW_LABEL) {
        if visible {
            webview.show().map_err(|e| e.to_string())?;
        } else {
            webview.hide().map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[cfg(feature = "desktop-gui")]
#[tauri::command]
pub fn wb_webview_capture(
    app: tauri::AppHandle,
    state: tauri::State<'_, EmbeddedBrowserState>,
) -> Result<CaptureBridgePayload, String> {
    use tauri::Manager;
    let webview = app
        .get_webview(CHILD_WEBVIEW_LABEL)
        .ok_or_else(|| "Embedded WebView2 is not open.".to_string())?;

    let baseline_seq = {
        let (lock, _) = &*state.capture_slot;
        lock.lock().map(|g| g.0).unwrap_or(0)
    };

    let capture_js = r#"
        (() => {
          const check = (window.WbtoonCapture && window.WbtoonCapture.checkSafetyGate)
            ? window.WbtoonCapture.checkSafetyGate(document)
            : (() => {
                const t = (document.title || '').toLowerCase();
                const b = (document.body ? document.body.innerText || '' : '').slice(0, 4000).toLowerCase();
                const gate = document.querySelector('iframe[src*="turnstile"], iframe[src*="challenges.cloudflare"], .cf-turnstile, .g-recaptcha, .h-captcha');
                const hit = ['just a moment...', 'attention required! | cloudflare', 'verify you are human'].some(s => t.includes(s) || b.includes(s));
                return (gate || hit)
                  ? { blocked: true, reason: 'captcha', detail: 'Güvenlik veya insan doğrulama kapısı algılandı.' }
                  : { blocked: false, reason: 'none', detail: 'ok' };
              })();

          if (check.blocked) {
            const payload = { type: 'safety_blocked', pageUrl: location.href, safety: check, strips: [] };
            location.assign('https://wbtoon-bridge.invalid/capture?data=' + encodeURIComponent(JSON.stringify(payload)));
            return;
          }

          const ranked = (window.WbtoonCapture && window.WbtoonCapture.rankVisibleStrips)
            ? window.WbtoonCapture.rankVisibleStrips(document)
            : Array.from(document.querySelectorAll('img')).map((img, i) => {
                const r = img.getBoundingClientRect();
                const src = img.currentSrc || img.getAttribute('data-src') || img.getAttribute('data-lazy-src') || img.src || '';
                return {
                  orderIndex: i,
                  src,
                  normalizedUrl: src,
                  docTop: Math.round(r.top + window.scrollY),
                  docLeft: Math.round(r.left + window.scrollX),
                  width: Math.max(img.naturalWidth || 0, Math.round(r.width || 0)),
                  height: Math.max(img.naturalHeight || 0, Math.round(r.height || 0)),
                  tagName: 'IMG'
                };
              }).filter(s => s.src && !s.src.startsWith('data:') && (s.width >= 200 || s.height >= 200));

          const payload = {
            type: 'strips_captured',
            pageUrl: location.href,
            safety: check,
            strips: ranked.slice(0, 60)
          };
          location.assign('https://wbtoon-bridge.invalid/capture?data=' + encodeURIComponent(JSON.stringify(payload)));
        })();
    "#;

    webview.eval(capture_js).map_err(|e| e.to_string())?;

    let (lock, cvar) = &*state.capture_slot;
    let deadline = Instant::now() + Duration::from_secs(4);
    let mut guard = lock.lock().map_err(|_| "Capture lock poisoned".to_string())?;
    while guard.0 == baseline_seq {
        let now = Instant::now();
        if now >= deadline {
            return Err("Timed out waiting for WebView2 DOM capture payload.".to_string());
        }
        let (next_guard, timeout_res) = cvar
            .wait_timeout(guard, deadline.saturating_duration_since(now))
            .map_err(|_| "Capture wait failed".to_string())?;
        guard = next_guard;
        if timeout_res.timed_out() && guard.0 == baseline_seq {
            return Err("Timed out waiting for WebView2 DOM capture payload.".to_string());
        }
    }

    guard
        .1
        .clone()
        .unwrap_or_else(|| Err("No capture payload received.".to_string()))
}

#[cfg(feature = "desktop-gui")]
#[tauri::command]
pub fn wb_webview_close(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;
    if let Some(webview) = app.get_webview(CHILD_WEBVIEW_LABEL) {
        webview.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_external_urls_and_blocks_ssrf() {
        assert_eq!(
            normalize_and_validate_external_url("https://asurascans.com/browse/comics").unwrap(),
            "https://asurascans.com/browse/comics"
        );
        assert_eq!(
            normalize_and_validate_external_url("https://duckduckgo.com/l/?uddg=https%3A%2F%2Fasurascans.com%2Fbrowse%2Fcomics&rut=x").unwrap(),
            "https://asurascans.com/browse/comics"
        );
        assert!(normalize_and_validate_external_url("http://127.0.0.1:5301/health").is_err());
        assert!(normalize_and_validate_external_url("http://192.168.1.50/admin").is_err());
        assert!(normalize_and_validate_external_url("file:///C:/Windows/win.ini").is_err());
    }

    #[test]
    fn decodes_bridge_capture_navigation_and_enforces_safety_gate() {
        let payload_json = r#"{"type":"strips_captured","pageUrl":"https://example.com/ch1","safety":{"blocked":false,"reason":"none","detail":"ok"},"strips":[{"orderIndex":0,"src":"https://cdn.example.com/2.jpg","normalizedUrl":"https://cdn.example.com/2.jpg","docTop":1200,"docLeft":0,"width":800,"height":1200,"tagName":"IMG"},{"orderIndex":1,"src":"https://cdn.example.com/1.jpg","normalizedUrl":"https://cdn.example.com/1.jpg","docTop":100,"docLeft":0,"width":800,"height":1200,"tagName":"IMG"}]}"#;
        let encoded: String = url::form_urlencoded::byte_serialize(payload_json.as_bytes()).collect();
        let bridge_url = format!("https://{BRIDGE_CAPTURE_HOST}/capture?data={encoded}");
        let decoded = decode_bridge_navigation_url(&bridge_url).unwrap().unwrap();
        assert_eq!(decoded.strips[0].src, "https://cdn.example.com/1.jpg");
        assert_eq!(decoded.strips[1].order_index, 1);

        assert!(decode_bridge_navigation_url("https://asurascans.com/browse/comics").is_none());
    }

    #[test]
    fn clamps_bounds_safely() {
        let rect = sanitize_bounds(-50.0, 40.0, 20.0, 500.0);
        assert_eq!(rect.x, 0.0);
        assert_eq!(rect.y, 40.0);
        assert_eq!(rect.width, 120.0);
        assert_eq!(rect.height, 500.0);
    }
}
