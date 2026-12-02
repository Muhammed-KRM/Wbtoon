pub mod child_browser;
pub mod local_fs;
pub mod transparent_overlay;
pub mod webview_interceptor;
pub mod wgc_capture;

fn main() {
    #[cfg(feature = "desktop-gui")]
    {
        use std::net::TcpStream;
        use std::time::Duration;
        use tauri::{webview::WebviewBuilder, window::WindowBuilder, LogicalPosition, LogicalSize, WebviewUrl};

        tauri::Builder::default()
            .manage(child_browser::EmbeddedBrowserState::default())
            .setup(|app| {
                let window = WindowBuilder::new(app, "main")
                    .title("Wbtoon AI Studio — Native WebView2")
                    .inner_size(1360.0, 880.0)
                    .resizable(true)
                    .build()?;

                let ui_url = if let Ok(initial_url) = std::env::var("WBTOON_INITIAL_URL") {
                    let trimmed = initial_url.trim();
                    if !trimmed.is_empty() {
                        let encoded: String =
                            url::form_urlencoded::byte_serialize(trimmed.as_bytes()).collect();
                        WebviewUrl::External(
                            format!("http://127.0.0.1:4400/browser?url={encoded}")
                                .parse()
                                .expect("valid dev browser url"),
                        )
                    } else if TcpStream::connect_timeout(
                        &"127.0.0.1:4400".parse().unwrap(),
                        Duration::from_millis(150),
                    )
                    .is_ok()
                    {
                        WebviewUrl::External("http://127.0.0.1:4400/browser".parse().unwrap())
                    } else {
                        WebviewUrl::App("index.html".into())
                    }
                } else if TcpStream::connect_timeout(
                    &"127.0.0.1:4400".parse().unwrap(),
                    Duration::from_millis(150),
                )
                .is_ok()
                {
                    WebviewUrl::External("http://127.0.0.1:4400/browser".parse().unwrap())
                } else {
                    WebviewUrl::App("index.html".into())
                };

                let size = window
                    .inner_size()
                    .map(|s| {
                        let scale = window.scale_factor().unwrap_or(1.0);
                        LogicalSize::new(s.width as f64 / scale, s.height as f64 / scale)
                    })
                    .unwrap_or_else(|_| LogicalSize::new(1360.0, 880.0));

                window.add_child(
                    WebviewBuilder::new("main-ui", ui_url).auto_resize(),
                    LogicalPosition::new(0.0, 0.0),
                    size,
                )?;

                Ok(())
            })
            .invoke_handler(tauri::generate_handler![
                child_browser::wb_webview_open,
                child_browser::wb_webview_bounds,
                child_browser::wb_webview_navigate,
                child_browser::wb_webview_visibility,
                child_browser::wb_webview_capture,
                child_browser::wb_webview_close,
                child_browser::wb_webview_history,
            ])
            .run(tauri::generate_context!())
            .expect("error while running Wbtoon Studio Tauri desktop shell");
    }
}
