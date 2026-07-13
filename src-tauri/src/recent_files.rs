// recent_files.rs — Tauri commands for the Recent Files feature.
//
// We access SQLite directly via `rusqlite` (rather than tauri-plugin-sql)
// because the plugin's internal connection pool is not exposed to Rust code.
// Both this module and the plugin write to the SAME "annotations.db" file;
// SQLite's WAL mode keeps them from interfering.

use rusqlite::{params, Connection, Result as SqlResult};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;

// ─── Managed state ────────────────────────────────────────────────────────────

/// Shared connection to `annotations.db`, guarded by a Mutex.
/// Opened once during `run()` and injected via Tauri managed state.
pub struct DbState(pub Arc<Mutex<Connection>>);

// ─── Data model ───────────────────────────────────────────────────────────────

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RecentFile {
    /// SHA-256 hash (hex) of the canonicalized, lowercase path.
    pub id: String,
    pub path: String,
    pub file_name: String,
    pub file_size: Option<i64>,
    pub last_opened_at: i64, // unix timestamp ms
    pub last_page: i32,
    pub thumbnail_path: Option<String>,
    pub pinned: bool,
    /// Checked at query time: does the file still exist on disk?
    pub exists: bool,
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/// Returns current unix timestamp in milliseconds.
fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

/// Canonicalize a path string:
///   1. Resolve symlinks via `std::fs::canonicalize`.
///   2. Lower-case on Windows for case-insensitive dedup.
///   3. On failure (file deleted) fall back to the raw path with forward-slashes.
fn normalize_path(raw: &str) -> String {
    let canonical = std::fs::canonicalize(raw)
        .map(|p| p.to_string_lossy().replace('\\', "/"))
        .unwrap_or_else(|_| raw.replace('\\', "/"));

    // Windows is case-insensitive; lower-case so C:\Foo.pdf == c:\foo.pdf
    #[cfg(target_os = "windows")]
    let canonical = canonical.to_lowercase();

    canonical
}

/// Derive the stable ID (hex SHA-256 of the normalized path).
fn path_to_id(normalized: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(normalized.as_bytes());
    hex::encode(hasher.finalize())
}

/// Extract just the filename from a path string.
fn file_name_of(path: &str) -> String {
    std::path::Path::new(path)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string())
}

/// Read a row from the `recent_files` table and return a `RecentFile`.
/// The `exists` field is set by the caller.
fn row_to_recent_file(
    row: &rusqlite::Row<'_>,
    exists: bool,
) -> SqlResult<RecentFile> {
    Ok(RecentFile {
        id: row.get(0)?,
        path: row.get(1)?,
        file_name: row.get(2)?,
        file_size: row.get(3)?,
        last_opened_at: row.get(4)?,
        last_page: row.get(5)?,
        thumbnail_path: row.get(6)?,
        pinned: row.get::<_, i32>(7)? != 0,
        exists,
    })
}

/// Open the DB at the given path, enable WAL, and create the table if missing.
pub fn open_db(db_path: &str) -> SqlResult<Connection> {
    let conn = Connection::open(db_path)?;
    conn.execute_batch("PRAGMA journal_mode=WAL;")?;
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS recent_files (
            id              TEXT PRIMARY KEY,
            path            TEXT NOT NULL,
            file_name       TEXT NOT NULL,
            file_size       INTEGER,
            last_opened_at  INTEGER NOT NULL,
            last_page       INTEGER NOT NULL DEFAULT 1,
            thumbnail_path  TEXT,
            pinned          INTEGER NOT NULL DEFAULT 0
        );",
    )?;
    Ok(conn)
}

// ─── Tauri commands ───────────────────────────────────────────────────────────

/// Upsert a file into `recent_files` and return the updated/inserted row.
/// Enforces a max of 30 non-pinned entries (oldest are pruned first).
#[tauri::command]
pub async fn add_or_update_recent_file(
    path: String,
    db: State<'_, DbState>,
) -> Result<RecentFile, String> {
    let normalized = normalize_path(&path);
    let id = path_to_id(&normalized);
    let file_name = file_name_of(&path);
    let ts = now_ms();

    // Measure file size from the *original* path (pre-normalization may point
    // to a symlink; we still want the real file's size).
    let file_size: Option<i64> = std::fs::metadata(&path)
        .ok()
        .map(|m| m.len() as i64);

    let conn = db.0.lock().map_err(|e| e.to_string())?;

    // Upsert — update last_opened_at on conflict.
    conn.execute(
        "INSERT INTO recent_files (id, path, file_name, file_size, last_opened_at)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(id) DO UPDATE SET
           last_opened_at = excluded.last_opened_at,
           file_size      = excluded.file_size",
        params![id, path, file_name, file_size, ts],
    )
    .map_err(|e| e.to_string())?;

    // Enforce max 30 non-pinned entries: delete the oldest beyond the limit.
    conn.execute(
        "DELETE FROM recent_files
         WHERE pinned = 0
           AND id NOT IN (
             SELECT id FROM recent_files
             WHERE pinned = 0
             ORDER BY last_opened_at DESC
             LIMIT 30
           )",
        [],
    )
    .map_err(|e| e.to_string())?;

    // Return the freshly upserted row.
    let rf = conn
        .query_row(
            "SELECT id, path, file_name, file_size, last_opened_at,
                    last_page, thumbnail_path, pinned
             FROM recent_files WHERE id = ?1",
            params![id],
            |row| row_to_recent_file(row, true),
        )
        .map_err(|e| e.to_string())?;

    Ok(rf)
}

/// Return all recent files ordered by pinned DESC, last_opened_at DESC.
/// Each entry includes an `exists` field indicating whether the file is still on disk.
#[tauri::command]
pub async fn get_recent_files(
    limit: Option<u32>,
    db: State<'_, DbState>,
) -> Result<Vec<RecentFile>, String> {
    let cap = limit.unwrap_or(50);
    let conn = db.0.lock().map_err(|e| e.to_string())?;

    let mut stmt = conn
        .prepare(
            "SELECT id, path, file_name, file_size, last_opened_at,
                    last_page, thumbnail_path, pinned
             FROM recent_files
             ORDER BY pinned DESC, last_opened_at DESC
             LIMIT ?1",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map(params![cap], |row| {
            let path: String = row.get(1)?;
            let exists = std::fs::metadata(&path).is_ok();
            row_to_recent_file(row, exists)
        })
        .map_err(|e| e.to_string())?;

    let mut files = Vec::new();
    for r in rows {
        files.push(r.map_err(|e| e.to_string())?);
    }
    Ok(files)
}

/// Remove a single entry by ID.
#[tauri::command]
pub async fn remove_recent_file(
    id: String,
    db: State<'_, DbState>,
) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM recent_files WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Toggle the `pinned` flag for an entry.
#[tauri::command]
pub async fn toggle_pin_recent_file(
    id: String,
    db: State<'_, DbState>,
) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE recent_files SET pinned = CASE WHEN pinned = 0 THEN 1 ELSE 0 END
         WHERE id = ?1",
        params![id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Update `last_page` for an entry — call this on page navigation (debounced).
#[tauri::command]
pub async fn update_last_page(
    id: String,
    page: u32,
    db: State<'_, DbState>,
) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE recent_files SET last_page = ?1 WHERE id = ?2",
        params![page, id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}
