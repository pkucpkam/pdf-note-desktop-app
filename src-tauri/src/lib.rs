// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // File system plugin — allows reading/writing PDF files on disk
        .plugin(tauri_plugin_fs::init())
        // Native dialog plugin — open/save file dialogs
        .plugin(tauri_plugin_dialog::init())
        // Opener plugin — open URLs/files with system default app
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
