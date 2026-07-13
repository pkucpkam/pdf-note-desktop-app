// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/

mod recent_files;

use recent_files::DbState;
use std::sync::{Arc, Mutex};
use tauri::Manager;
use tauri_plugin_sql::{Migration, MigrationKind};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let migrations = vec![
        Migration {
            version: 1,
            description: "create_initial_tables",
            sql: "
            CREATE TABLE IF NOT EXISTS files (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              file_path TEXT UNIQUE NOT NULL,
              last_opened DATETIME DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS annotations (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              file_id INTEGER NOT NULL,
              page_number INTEGER NOT NULL,
              canvas_json TEXT NOT NULL,
              updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
              UNIQUE(file_id, page_number),
              FOREIGN KEY (file_id) REFERENCES files(id) ON DELETE CASCADE
            );
            ",
            kind: MigrationKind::Up,
        },
        // Migration v2: recent_files tracking table.
        // (The table is also created by open_db() for the rusqlite connection,
        //  but declaring it here keeps the plugin's schema history consistent.)
        Migration {
            version: 2,
            description: "create_recent_files",
            sql: "
            CREATE TABLE IF NOT EXISTS recent_files (
              id              TEXT PRIMARY KEY,
              path            TEXT NOT NULL,
              file_name       TEXT NOT NULL,
              file_size       INTEGER,
              last_opened_at  INTEGER NOT NULL,
              last_page       INTEGER NOT NULL DEFAULT 1,
              thumbnail_path  TEXT,
              pinned          INTEGER NOT NULL DEFAULT 0
            );
            ",
            kind: MigrationKind::Up,
        },
    ];

    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:annotations.db", migrations)
                .build(),
        )
        // File system plugin — allows reading/writing PDF files on disk
        .plugin(tauri_plugin_fs::init())
        // Native dialog plugin — open/save file dialogs
        .plugin(tauri_plugin_dialog::init())
        // Opener plugin — open URLs/files with system default app
        .plugin(tauri_plugin_opener::init())
        // ── Recent-files managed state ─────────────────────────────────
        // Open a direct rusqlite connection to the same annotations.db.
        // WAL mode allows concurrent access alongside tauri-plugin-sql.
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .expect("could not resolve appDataDir");
            std::fs::create_dir_all(&app_data_dir)?;
            let db_path = app_data_dir.join("annotations.db");
            let conn = recent_files::open_db(db_path.to_str().expect("invalid db path"))
                .expect("failed to open recent_files db");
            app.manage(DbState(Arc::new(Mutex::new(conn))));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            recent_files::add_or_update_recent_file,
            recent_files::get_recent_files,
            recent_files::remove_recent_file,
            recent_files::toggle_pin_recent_file,
            recent_files::update_last_page,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
