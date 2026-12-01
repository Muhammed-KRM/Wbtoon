use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct CaptureRegion {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CapturedFrameRgba {
    pub width: u32,
    pub height: u32,
    pub dpi: u32,
    pub signature: u64,
    pub rgba_bytes: Vec<u8>,
}

/// Scales a logical region according to PerMonitorV2 monitor DPI (96 DPI = 100%).
pub fn scale_region_for_dpi(region: CaptureRegion, dpi: u32) -> CaptureRegion {
    let clamped_dpi = dpi.clamp(96, 480);
    let scale = clamped_dpi as f64 / 96.0;
    CaptureRegion {
        x: (region.x as f64 * scale).round() as i32,
        y: (region.y as f64 * scale).round() as i32,
        width: ((region.width as f64 * scale).round() as u32).max(1),
        height: ((region.height as f64 * scale).round() as u32).max(1),
    }
}

/// Fast 64-bit luma signature used to debounce identical frames during scroll watching.
pub fn compute_rgba_luma_signature(rgba: &[u8], width: u32, height: u32) -> u64 {
    if rgba.is_empty() || width == 0 || height == 0 {
        return 0;
    }
    let step_x = (width / 16).max(1);
    let step_y = (height / 16).max(1);
    let mut hash: u64 = 14695981039346656037;
    let mut y = 0;
    while y < height {
        let mut x = 0;
        while x < width {
            let idx = ((y * width + x) * 4) as usize;
            if idx + 2 < rgba.len() {
                let luma = (rgba[idx] as u64 * 30
                    + rgba[idx + 1] as u64 * 59
                    + rgba[idx + 2] as u64 * 11)
                    / 100;
                hash ^= luma;
                hash = hash.wrapping_mul(1099511628211);
            }
            x += step_x;
        }
        y += step_y;
    }
    hash
}

#[derive(Debug, Default)]
pub struct ScrollDebounceTracker {
    last_signature: Option<u64>,
}

impl ScrollDebounceTracker {
    pub fn should_translate(&mut self, signature: u64, force_manual: bool) -> bool {
        if force_manual {
            self.last_signature = Some(signature);
            return true;
        }
        if self.last_signature == Some(signature) {
            return false;
        }
        self.last_signature = Some(signature);
        true
    }

    pub fn reset(&mut self) {
        self.last_signature = None;
    }
}

#[cfg(windows)]
pub fn query_process_dpi_or_default() -> u32 {
    unsafe {
        let _ = windows_sys::Win32::UI::HiDpi::SetProcessDpiAwarenessContext(
            windows_sys::Win32::UI::HiDpi::DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
        );
        let dpi = windows_sys::Win32::UI::HiDpi::GetDpiForSystem();
        if dpi == 0 {
            96
        } else {
            dpi
        }
    }
}

#[cfg(not(windows))]
pub fn query_process_dpi_or_default() -> u32 {
    96
}

/// Captures an RGBA screen region on Windows using GDI/Desktop BitBlt (DPI-aware).
#[cfg(windows)]
pub fn capture_screen_region_rgba(region: CaptureRegion) -> Result<CapturedFrameRgba, String> {
    if region.width == 0 || region.height == 0 {
        return Err("Capture region width/height must be > 0".to_string());
    }
    let w = region.width.min(3840) as i32;
    let h = region.height.min(2160) as i32;
    let dpi = query_process_dpi_or_default();

    unsafe {
        use windows_sys::Win32::Graphics::Gdi::{
            BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
            GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
            DIB_RGB_COLORS, RGBQUAD, SRCCOPY,
        };

        let screen_dc = GetDC(std::ptr::null_mut());
        if screen_dc.is_null() {
            return Err("GetDC failed".to_string());
        }
        let mem_dc = CreateCompatibleDC(screen_dc);
        let bmp = CreateCompatibleBitmap(screen_dc, w, h);
        if mem_dc.is_null() || bmp.is_null() {
            if !mem_dc.is_null() {
                DeleteDC(mem_dc);
            }
            if !bmp.is_null() {
                DeleteObject(bmp);
            }
            ReleaseDC(std::ptr::null_mut(), screen_dc);
            return Err("Failed to allocate compatible GDI bitmap".to_string());
        }

        let old_obj = SelectObject(mem_dc, bmp);
        let blt_ok = BitBlt(mem_dc, 0, 0, w, h, screen_dc, region.x, region.y, SRCCOPY) != 0;

        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w,
                biHeight: -h, // top-down
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB,
                biSizeImage: 0,
                biXPelsPerMeter: 0,
                biYPelsPerMeter: 0,
                biClrUsed: 0,
                biClrImportant: 0,
            },
            bmiColors: [RGBQUAD {
                rgbBlue: 0,
                rgbGreen: 0,
                rgbRed: 0,
                rgbReserved: 0,
            }],
        };

        let mut buf = vec![0u8; (w * h * 4) as usize];
        let scan_lines = if blt_ok {
            GetDIBits(
                mem_dc,
                bmp,
                0,
                h as u32,
                buf.as_mut_ptr() as *mut _,
                &mut bmi,
                DIB_RGB_COLORS,
            )
        } else {
            0
        };

        SelectObject(mem_dc, old_obj);
        DeleteObject(bmp);
        DeleteDC(mem_dc);
        ReleaseDC(std::ptr::null_mut(), screen_dc);

        if scan_lines == 0 {
            return Err("BitBlt/GetDIBits failed to capture screen region".to_string());
        }

        // Convert BGRA -> RGBA in place
        for px in buf.chunks_exact_mut(4) {
            px.swap(0, 2);
            px[3] = 255;
        }
        let sig = compute_rgba_luma_signature(&buf, w as u32, h as u32);
        Ok(CapturedFrameRgba {
            width: w as u32,
            height: h as u32,
            dpi,
            signature: sig,
            rgba_bytes: buf,
        })
    }
}

#[cfg(not(windows))]
pub fn capture_screen_region_rgba(region: CaptureRegion) -> Result<CapturedFrameRgba, String> {
    if region.width == 0 || region.height == 0 {
        return Err("Capture region width/height must be > 0".to_string());
    }
    let buf = vec![255u8; (region.width * region.height * 4) as usize];
    let sig = compute_rgba_luma_signature(&buf, region.width, region.height);
    Ok(CapturedFrameRgba {
        width: region.width,
        height: region.height,
        dpi: 96,
        signature: sig,
        rgba_bytes: buf,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scales_region_for_per_monitor_dpi() {
        let base = CaptureRegion {
            x: 100,
            y: 200,
            width: 800,
            height: 600,
        };
        let scaled = scale_region_for_dpi(base, 144); // 150% DPI
        assert_eq!(
            scaled,
            CaptureRegion {
                x: 150,
                y: 300,
                width: 1200,
                height: 900,
            }
        );
    }

    #[test]
    fn scroll_debounce_skips_identical_frames_unless_manual() {
        let mut tracker = ScrollDebounceTracker::default();
        assert!(tracker.should_translate(111222, false));
        assert!(!tracker.should_translate(111222, false));
        assert!(tracker.should_translate(111222, true));
        assert!(tracker.should_translate(333444, false));
    }
}
