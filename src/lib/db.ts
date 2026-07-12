import Database from "@tauri-apps/plugin-sql";

let dbInstance: Database | null = null;

/**
 * Get the singleton database instance.
 */
export async function getDb(): Promise<Database> {
  if (!dbInstance) {
    dbInstance = await Database.load("sqlite:annotations.db");
  }
  return dbInstance;
}

/**
 * Ensures a file exists in the files table and returns its ID.
 */
export async function getOrCreateFileId(filePath: string): Promise<number> {
  const db = await getDb();
  
  // Try to find existing file
  const result = await db.select<{ id: number }[]>(
    "SELECT id FROM files WHERE file_path = $1",
    [filePath]
  );
  
  if (result.length > 0) {
    // Update last_opened
    await db.execute(
      "UPDATE files SET last_opened = CURRENT_TIMESTAMP WHERE id = $1",
      [result[0].id]
    );
    return result[0].id;
  }
  
  // Insert new file
  const insertResult = await db.execute(
    "INSERT INTO files (file_path) VALUES ($1)",
    [filePath]
  );
  
  return insertResult.lastInsertId as number;
}

/**
 * Saves canvas JSON for a specific file and page.
 */
export async function saveAnnotation(fileId: number, pageNumber: number, canvasJson: string): Promise<void> {
  const db = await getDb();
  
  await db.execute(
    `INSERT INTO annotations (file_id, page_number, canvas_json) 
     VALUES ($1, $2, $3)
     ON CONFLICT(file_id, page_number) DO UPDATE SET 
     canvas_json = excluded.canvas_json,
     updated_at = CURRENT_TIMESTAMP`,
    [fileId, pageNumber, canvasJson]
  );
}

/**
 * Loads canvas JSON for a specific file and page.
 */
export async function loadAnnotation(fileId: number, pageNumber: number): Promise<string | null> {
  const db = await getDb();
  
  const result = await db.select<{ canvas_json: string }[]>(
    "SELECT canvas_json FROM annotations WHERE file_id = $1 AND page_number = $2",
    [fileId, pageNumber]
  );
  
  if (result.length > 0) {
    return result[0].canvas_json;
  }
  return null;
}
