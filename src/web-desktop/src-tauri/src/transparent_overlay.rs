use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OverlayBoxItem {
    pub block_id: String,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub translated_text: String,
    pub font_size: u32,
    pub text_color_hex: String,
    pub bg_color_hex: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct OverlayState {
    pub active: bool,
    pub boxes: Vec<OverlayBoxItem>,
}

/// Returns extended Win32 window style mask for a click-through, topmost layered overlay:
/// WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW.
pub const fn click_through_ex_style() -> u32 {
    const WS_EX_TOPMOST: u32 = 0x0000_0008;
    const WS_EX_TRANSPARENT: u32 = 0x0000_0020;
    const WS_EX_TOOLWINDOW: u32 = 0x0000_0080;
    const WS_EX_LAYERED: u32 = 0x0008_0000;
    WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW
}

#[cfg(windows)]
pub fn apply_click_through_window_styles(hwnd: isize) -> Result<(), String> {
    if hwnd == 0 {
        return Err("Invalid HWND (0)".to_string());
    }
    unsafe {
        use windows_sys::Win32::Foundation::HWND;
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            GetWindowLongW, SetLayeredWindowAttributes, SetWindowLongW, GWL_EXSTYLE, LWA_ALPHA,
        };
        let handle = hwnd as HWND;
        let current = GetWindowLongW(handle, GWL_EXSTYLE) as u32;
        let next = (current | click_through_ex_style()) as i32;
        SetWindowLongW(handle, GWL_EXSTYLE, next);
        SetLayeredWindowAttributes(handle, 0, 245, LWA_ALPHA);
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn apply_click_through_window_styles(_hwnd: isize) -> Result<(), String> {
    Ok(())
}

/// Clamps overlay boxes inside the active viewport bounds so text never leaks off-screen.
pub fn layout_overlay_boxes(
    items: &[OverlayBoxItem],
    viewport_width: i32,
    viewport_height: i32,
) -> Vec<OverlayBoxItem> {
    let max_w = viewport_width.max(1);
    let max_h = viewport_height.max(1);
    items
        .iter()
        .filter(|b| !b.translated_text.trim().is_empty())
        .map(|b| {
            let x = b.x.clamp(0, max_w - 1);
            let y = b.y.clamp(0, max_h - 1);
            let width = b.width.max(24).min(max_w - x);
            let height = b.height.max(18).min(max_h - y);
            OverlayBoxItem {
                block_id: b.block_id.clone(),
                x,
                y,
                width,
                height,
                translated_text: b.translated_text.clone(),
                font_size: b.font_size.clamp(10, 64),
                text_color_hex: b.text_color_hex.clone(),
                bg_color_hex: b.bg_color_hex.clone(),
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exposes_click_through_layered_topmost_flags() {
        let mask = click_through_ex_style();
        assert_ne!(mask & 0x0008_0000, 0); // WS_EX_LAYERED
        assert_ne!(mask & 0x0000_0020, 0); // WS_EX_TRANSPARENT
        assert_ne!(mask & 0x0000_0008, 0); // WS_EX_TOPMOST
        assert_ne!(mask & 0x0000_0080, 0); // WS_EX_TOOLWINDOW
    }

    #[test]
    fn clamps_overlay_boxes_within_viewport_and_filters_empty() {
        let boxes = vec![
            OverlayBoxItem {
                block_id: "b1".into(),
                x: 1150,
                y: 780,
                width: 200,
                height: 90,
                translated_text: "Merhaba!".into(),
                font_size: 18,
                text_color_hex: "#141413".into(),
                bg_color_hex: "#F7F4EC".into(),
            },
            OverlayBoxItem {
                block_id: "b2".into(),
                x: 10,
                y: 10,
                width: 50,
                height: 30,
                translated_text: "   ".into(),
                font_size: 14,
                text_color_hex: "#141413".into(),
                bg_color_hex: "#F7F4EC".into(),
            },
        ];

        let laid_out = layout_overlay_boxes(&boxes, 1200, 800);
        assert_eq!(laid_out.len(), 1);
        assert_eq!(laid_out[0].width, 50);
        assert_eq!(laid_out[0].height, 20);
    }
}
