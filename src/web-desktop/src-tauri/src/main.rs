pub mod local_fs;
pub mod webview_interceptor;

fn main() {
    #[cfg(feature = "desktop-gui")]
    {
        tauri::Builder::default()
            .run(tauri::generate_context!())
            .expect("error while running Wbtoon Studio Tauri desktop shell");
    }
}
