fn main() {
    #[cfg(feature = "desktop-gui")]
    {
        tauri_build::try_build(
            tauri_build::Attributes::new().app_manifest(
                tauri_build::AppManifest::new().commands(&[
                    "wb_webview_open",
                    "wb_webview_bounds",
                    "wb_webview_navigate",
                    "wb_webview_visibility",
                    "wb_webview_capture",
                    "wb_webview_close",
                    "wb_webview_history",
                ]),
            ),
        )
        .expect("failed to run tauri-build");
    }
}
