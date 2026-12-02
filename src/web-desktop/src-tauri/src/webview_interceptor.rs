use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SafetyCheckResult {
    pub blocked: bool,
    pub reason: String,
    pub detail: String,
}

fn default_is_comic_page() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RankedStrip {
    pub order_index: usize,
    pub src: String,
    pub normalized_url: String,
    pub doc_top: i64,
    pub doc_left: i64,
    pub width: i64,
    pub height: i64,
    pub tag_name: String,
    #[serde(default = "default_is_comic_page")]
    pub is_comic_page: bool,
    #[serde(default)]
    pub classification_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CaptureBridgePayload {
    #[serde(rename = "type")]
    pub payload_type: String,
    pub page_url: String,
    pub safety: SafetyCheckResult,
    #[serde(default)]
    pub strips: Vec<RankedStrip>,
}

/// Parses WebView2 `universal-capture.iife.js` IPC payloads, immediately halting on CAPTCHA/paywall
/// flags and sorting strips strictly by `(doc_top, doc_left)`.
pub fn parse_and_order_capture_payload(raw_json: &str) -> Result<CaptureBridgePayload, String> {
    let mut parsed: CaptureBridgePayload =
        serde_json::from_str(raw_json).map_err(|e| format!("Invalid capture payload: {e}"))?;

    if parsed.safety.blocked || parsed.payload_type == "safety_blocked" {
        parsed.strips.clear();
        return Ok(parsed);
    }

    parsed.strips.sort_by(|a, b| {
        a.doc_top
            .cmp(&b.doc_top)
            .then_with(|| a.doc_left.cmp(&b.doc_left))
    });
    for (idx, strip) in parsed.strips.iter_mut().enumerate() {
        strip.order_index = idx;
    }
    Ok(parsed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sorts_out_of_order_strips_by_doc_top() {
        let json = r#"{
          "type": "strips_captured",
          "pageUrl": "https://example.local/ch-1",
          "safety": { "blocked": false, "reason": "none", "detail": "ok" },
          "strips": [
            { "orderIndex": 0, "src": "p2.jpg", "normalizedUrl": "p2.jpg", "docTop": 1800, "docLeft": 0, "width": 800, "height": 1200, "tagName": "IMG" },
            { "orderIndex": 1, "src": "p1.jpg", "normalizedUrl": "p1.jpg", "docTop": 200, "docLeft": 0, "width": 800, "height": 1200, "tagName": "IMG" }
          ]
        }"#;
        let ordered = parse_and_order_capture_payload(json).unwrap();
        assert_eq!(ordered.strips[0].src, "p1.jpg");
        assert_eq!(ordered.strips[0].order_index, 0);
        assert_eq!(ordered.strips[1].src, "p2.jpg");
        assert_eq!(ordered.strips[1].order_index, 1);
    }

    #[test]
    fn clears_strips_when_safety_gate_is_blocked() {
        let json = r#"{
          "type": "safety_blocked",
          "pageUrl": "https://example.local/challenge",
          "safety": { "blocked": true, "reason": "captcha", "detail": "cf-turnstile detected" },
          "strips": [
            { "orderIndex": 0, "src": "p1.jpg", "normalizedUrl": "p1.jpg", "docTop": 200, "docLeft": 0, "width": 800, "height": 1200, "tagName": "IMG" }
          ]
        }"#;
        let halted = parse_and_order_capture_payload(json).unwrap();
        assert!(halted.safety.blocked);
        assert!(halted.strips.is_empty());
    }
}
