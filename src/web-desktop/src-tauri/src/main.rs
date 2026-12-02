pub mod child_browser;
pub mod local_fs;
pub mod transparent_overlay;
pub mod webview_interceptor;
pub mod wgc_capture;

fn main() {
    #[cfg(feature = "desktop-gui")]
    {
        use tauri::Manager;

        tauri::Builder::default()
            .manage(child_browser::EmbeddedBrowserState::default())
            .setup(|app| {
                if let Ok(initial_url) = std::env::var("WBTOON_INITIAL_URL") {
                    let trimmed = initial_url.trim();
                    if !trimmed.is_empty() {
                        if let Some(main_win) = app.get_webview_window("main") {
                            let encoded: String =
                                url::form_urlencoded::byte_serialize(trimmed.as_bytes()).collect();
                            if let Ok(parsed) =
                                format!("http://127.0.0.1:4400/browser?url={encoded}").parse()
                            {
                                let _ = main_win.navigate(parsed);
                            }
                        }
                    }
                }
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
