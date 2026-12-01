pub mod local_fs;
pub mod transparent_overlay;
pub mod webview_interceptor;
pub mod wgc_capture;

fn main() {
    #[cfg(feature = "desktop-gui")]
    {
        tauri::Builder::default()
            .run(tauri::generate_context!())
            .expect("error while running Wbtoon Studio Tauri desktop shell");
    }
}
