use chrono::{Datelike, Local, NaiveDate, TimeZone};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Error)]
pub enum DbError {
    #[error("SQLite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("{0}")]
    InvalidInput(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchedFolder {
    pub id: String,
    pub path: String,
    pub name: String,
    pub added_at: i64,
    pub last_scanned_at: Option<i64>,
    pub item_count: usize,
    pub has_children: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubfolderNode {
    pub path: String,
    pub name: String,
    pub item_count: usize,
    pub favorite_count: usize,
    pub total_size: i64,
    pub created_at: i64,
    pub modified_at: i64,
    pub latest_taken_at: Option<i64>,
    pub cover_path: Option<String>,
    pub cover_modified_at: Option<i64>,
    pub cover_size: Option<i64>,
    pub has_children: bool,
    pub is_favorite: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaItem {
    pub id: String,
    pub root_folder_id: String,
    pub path: String,
    pub parent_dir: String,
    pub name: String,
    pub ext: String,
    pub media_type: String,
    pub size: i64,
    pub created_at: i64,
    pub modified_at: i64,
    pub taken_at: Option<i64>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub duration_ms: Option<u64>,
    pub is_favorite: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaQuery {
    pub view: String, // "all" | "this_pc" | "videos" | "favorites" | "folder"
    pub folder_path: Option<String>,
    pub recursive: bool,
    pub search: String,
    pub date_presets: Vec<String>,
    pub date_axis: String, // "taken" | "modified" | "created"
    pub media_types: Vec<String>,
    pub extensions: Vec<String>,
    pub size_buckets: Vec<String>,
    #[serde(default)]
    pub favorites_only: bool,
    pub sort_field: String, // "date_taken" | "date_modified" | "date_created" | "name" | "size" | "type"
    pub sort_dir: String,   // "asc" | "desc"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveItem {
    pub path: String,
    pub name: String,
    pub ext: String,
    pub size: i64,
    pub created_at: i64,
    pub modified_at: i64,
    pub is_favorite: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaQueryResult {
    pub items: Vec<MediaItem>,
    pub subfolders: Vec<SubfolderNode>,
    pub archives: Vec<ArchiveItem>,
    pub available_extensions: Vec<String>,
    pub total_count: usize,
}

pub fn now_unix_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Normalizes a filesystem path consistently (no `\\?\` prefix, forward slashes converted,
/// no trailing backslash except drive roots like `C:\`).
pub fn normalize_path(path: &Path) -> String {
    let mut s = path.to_string_lossy().replace('/', "\\");
    if let Some(stripped) = s.strip_prefix(r"\\?\UNC\") {
        s = format!(r"\\{stripped}");
    } else if let Some(stripped) = s.strip_prefix(r"\\?\") {
        s = stripped.to_string();
    }
    while s.len() > 3 && s.ends_with('\\') {
        s.pop();
    }
    if s.len() == 2 && s.ends_with(':') {
        s.push('\\');
    }
    s
}

/// Case-folded key for Windows case-insensitive path equality.
pub fn normalize_path_key(path: &str) -> String {
    normalize_path(Path::new(path)).to_lowercase()
}

pub fn folder_display_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| normalize_path(path))
}

/// Opens a SQLite connection configured with busy timeout, cache, and foreign keys.
pub fn open_connection(db_path: &Path) -> Result<Connection, DbError> {
    let conn = Connection::open(db_path)?;
    conn.execute_batch(
        "
        PRAGMA busy_timeout = 5000;
        PRAGMA foreign_keys = ON;
        PRAGMA cache_size = -32000;
        PRAGMA temp_store = MEMORY;
        ",
    )?;
    Ok(conn)
}

/// Initializes the SQLite database file and applies schema v2/v3 tables & indexes.
pub fn init_db(db_path: &Path) -> Result<(), DbError> {
    let conn = open_connection(db_path)?;
    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        ",
    )?;
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS schema_version (
            version INTEGER PRIMARY KEY,
            applied_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS watched_folders (
            id TEXT PRIMARY KEY,
            path TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL,
            added_at INTEGER NOT NULL,
            last_scanned_at INTEGER,
            sort_order INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS media_items (
            id TEXT PRIMARY KEY,
            root_folder_id TEXT NOT NULL REFERENCES watched_folders(id) ON DELETE CASCADE,
            path TEXT NOT NULL UNIQUE,
            parent_dir TEXT NOT NULL,
            parent_dir_key TEXT NOT NULL DEFAULT '',
            name TEXT NOT NULL,
            ext TEXT NOT NULL,
            media_type TEXT NOT NULL,
            size INTEGER NOT NULL,
            created_at INTEGER NOT NULL,
            modified_at INTEGER NOT NULL,
            taken_at INTEGER,
            width INTEGER,
            height INTEGER,
            duration_ms INTEGER,
            metadata_scanned INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS favorites (
            path TEXT PRIMARY KEY,
            created_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_media_root_folder ON media_items(root_folder_id);
        CREATE INDEX IF NOT EXISTS idx_media_parent_dir ON media_items(parent_dir);
        CREATE INDEX IF NOT EXISTS idx_media_ext ON media_items(ext);
        CREATE INDEX IF NOT EXISTS idx_media_modified ON media_items(modified_at);
        CREATE INDEX IF NOT EXISTS idx_media_taken ON media_items(taken_at);

        INSERT OR IGNORE INTO schema_version (version, applied_at)
        VALUES (1, strftime('%s', 'now'));
        INSERT OR IGNORE INTO schema_version (version, applied_at)
        VALUES (2, strftime('%s', 'now'));
        ",
    )?;

    // Safe migration to Schema v3 for existing v2 databases
    let mut existing_cols = HashSet::new();
    {
        let mut col_stmt = conn.prepare("PRAGMA table_info(media_items)")?;
        let col_rows = col_stmt.query_map([], |row| row.get::<_, String>(1))?;
        for c in col_rows {
            existing_cols.insert(c?);
        }
    }
    if !existing_cols.contains("metadata_scanned") {
        conn.execute(
            "ALTER TABLE media_items ADD COLUMN metadata_scanned INTEGER NOT NULL DEFAULT 0",
            [],
        )?;
    }
    if !existing_cols.contains("parent_dir_key") {
        conn.execute(
            "ALTER TABLE media_items ADD COLUMN parent_dir_key TEXT NOT NULL DEFAULT ''",
            [],
        )?;
        conn.execute(
            "UPDATE media_items SET parent_dir_key = LOWER(parent_dir) WHERE parent_dir_key = ''",
            [],
        )?;
    }
    conn.execute_batch(
        "
        CREATE INDEX IF NOT EXISTS idx_media_parent_dir_key ON media_items(parent_dir_key);
        CREATE INDEX IF NOT EXISTS idx_media_type ON media_items(media_type);
        CREATE INDEX IF NOT EXISTS idx_media_metadata_scanned ON media_items(metadata_scanned);
        INSERT OR IGNORE INTO schema_version (version, applied_at)
        VALUES (3, strftime('%s', 'now'));
        ",
    )?;

    // Safe migration to Schema v4: persistent Freeform sort_order on watched_folders
    let mut wf_cols = HashSet::new();
    {
        let mut wf_stmt = conn.prepare("PRAGMA table_info(watched_folders)")?;
        let wf_rows = wf_stmt.query_map([], |row| row.get::<_, String>(1))?;
        for c in wf_rows {
            wf_cols.insert(c?);
        }
    }
    if !wf_cols.contains("sort_order") {
        conn.execute(
            "ALTER TABLE watched_folders ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0",
            [],
        )?;
        let ids: Vec<String> = {
            let mut stmt = conn.prepare("SELECT id FROM watched_folders ORDER BY added_at ASC")?;
            let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
            rows.flatten().collect()
        };
        for (idx, id) in ids.into_iter().enumerate() {
            conn.execute(
                "UPDATE watched_folders SET sort_order = ?1 WHERE id = ?2",
                params![idx as i64, id],
            )?;
        }
    }
    conn.execute_batch(
        "
        INSERT OR IGNORE INTO schema_version (version, applied_at)
        VALUES (4, strftime('%s', 'now'));
        ",
    )?;
    Ok(())
}

#[derive(Debug, Clone)]
pub struct PendingMetadataItem {
    pub id: String,
    pub path: String,
    pub ext: String,
    pub media_type: String,
}

#[derive(Debug, Clone)]
pub struct MetadataUpdate {
    pub id: String,
    pub taken_at: Option<i64>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub duration_ms: Option<u64>,
}

pub fn prefix_range_bounds(folder_key: &str) -> (String, String) {
    let start = if folder_key.ends_with('\\') {
        folder_key.to_string()
    } else {
        format!("{folder_key}\\")
    };
    let mut end = start.clone();
    end.pop(); // remove trailing '\\'
    end.push(']'); // ASCII 0x5D == '\\' (0x5C) + 1
    (start, end)
}

pub fn fetch_pending_metadata_items(
    conn: &Connection,
) -> Result<Vec<PendingMetadataItem>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT id, path, ext, media_type FROM media_items WHERE metadata_scanned = 0",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(PendingMetadataItem {
            id: row.get(0)?,
            path: row.get(1)?,
            ext: row.get(2)?,
            media_type: row.get(3)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn batch_update_metadata(
    conn: &mut Connection,
    updates: &[MetadataUpdate],
) -> Result<(), DbError> {
    if updates.is_empty() {
        return Ok(());
    }
    let tx = conn.transaction()?;
    {
        let mut stmt = tx.prepare_cached(
            "
            UPDATE media_items
            SET
                taken_at = COALESCE(?1, taken_at),
                width = COALESCE(?2, width),
                height = COALESCE(?3, height),
                duration_ms = COALESCE(?4, duration_ms),
                metadata_scanned = 1
            WHERE id = ?5
            ",
        )?;
        for u in updates {
            stmt.execute(params![
                u.taken_at,
                u.width.map(|v| v as i64),
                u.height.map(|v| v as i64),
                u.duration_ms.map(|v| v as i64),
                u.id,
            ])?;
        }
    }
    tx.commit()?;
    Ok(())
}

fn folder_has_subdirectories(dir: &Path) -> bool {
    std::fs::read_dir(dir)
        .ok()
        .into_iter()
        .flatten()
        .flatten()
        .any(|sub| {
            sub.file_type().map(|ft| ft.is_dir()).unwrap_or(false)
                && !should_skip_dir_name(&sub.file_name().to_string_lossy())
        })
}

pub fn list_watched_folders(conn: &Connection) -> Result<Vec<WatchedFolder>, DbError> {
    let mut stmt = conn.prepare(
        "
        SELECT
            wf.id,
            wf.path,
            wf.name,
            wf.added_at,
            wf.last_scanned_at,
            COUNT(mi.id) AS item_count,
            EXISTS (
                SELECT 1 FROM media_items mi2
                WHERE mi2.root_folder_id = wf.id
                  AND mi2.parent_dir_key != LOWER(wf.path)
            ) AS has_nested_media
        FROM watched_folders wf
        LEFT JOIN media_items mi ON mi.root_folder_id = wf.id
        GROUP BY wf.id
        ORDER BY wf.sort_order ASC, wf.added_at ASC
        ",
    )?;

    let rows = stmt.query_map([], |row| {
        let path: String = row.get(1)?;
        let has_nested_media = row.get::<_, i64>(6)? != 0;
        let has_children = has_nested_media || folder_has_subdirectories(Path::new(&path));
        Ok(WatchedFolder {
            id: row.get(0)?,
            path,
            name: row.get(2)?,
            added_at: row.get(3)?,
            last_scanned_at: row.get(4)?,
            item_count: row.get::<_, i64>(5)? as usize,
            has_children,
        })
    })?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn add_watched_folder(conn: &Connection, raw_path: &str) -> Result<WatchedFolder, DbError> {
    let p = Path::new(raw_path);
    if !p.exists() || !p.is_dir() {
        return Err(DbError::InvalidInput(format!(
            "Folder does not exist: {raw_path}"
        )));
    }
    let normalized = normalize_path(p);
    let target_key = normalize_path_key(&normalized);

    for existing in list_watched_folders(conn)? {
        if normalize_path_key(&existing.path) == target_key {
            return Ok(existing);
        }
    }

    let id = Uuid::new_v4().to_string();
    let name = folder_display_name(Path::new(&normalized));
    let added_at = now_unix_secs();
    let has_children = folder_has_subdirectories(Path::new(&normalized));

    let next_order: i64 = conn
        .query_row(
            "SELECT COALESCE(MAX(sort_order) + 1, 0) FROM watched_folders",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);

    conn.execute(
        "INSERT INTO watched_folders (id, path, name, added_at, last_scanned_at, sort_order) VALUES (?1, ?2, ?3, ?4, NULL, ?5)",
        params![id, normalized, name, added_at, next_order],
    )?;

    Ok(WatchedFolder {
        id,
        path: normalized,
        name,
        added_at,
        last_scanned_at: None,
        item_count: 0,
        has_children,
    })
}

pub fn remove_watched_folder(conn: &Connection, id: &str) -> Result<(), DbError> {
    conn.execute("DELETE FROM watched_folders WHERE id = ?1", params![id])?;
    Ok(())
}

pub fn reorder_watched_folders(
    conn: &mut Connection,
    ordered_paths: &[String],
) -> Result<Vec<WatchedFolder>, DbError> {
    let existing = list_watched_folders(conn)?;
    let mut by_key: HashMap<String, String> = HashMap::with_capacity(existing.len());
    for f in &existing {
        by_key.insert(normalize_path_key(&f.path), f.id.clone());
    }

    let mut assigned = HashSet::new();
    let mut final_ids: Vec<String> = Vec::with_capacity(existing.len());
    for raw in ordered_paths {
        let key = normalize_path_key(raw);
        if let Some(id) = by_key.get(&key) {
            if assigned.insert(id.clone()) {
                final_ids.push(id.clone());
            }
        }
    }
    for f in &existing {
        if assigned.insert(f.id.clone()) {
            final_ids.push(f.id.clone());
        }
    }

    let tx = conn.transaction()?;
    for (idx, id) in final_ids.into_iter().enumerate() {
        tx.execute(
            "UPDATE watched_folders SET sort_order = ?1 WHERE id = ?2",
            params![idx as i64, id],
        )?;
    }
    tx.commit()?;
    list_watched_folders(conn)
}

pub fn is_subpath_or_equal(candidate: &str, ancestor: &str) -> bool {
    let c_key = normalize_path_key(candidate);
    let a_key = normalize_path_key(ancestor);
    if c_key == a_key {
        return true;
    }
    if a_key.ends_with('\\') {
        c_key.starts_with(&a_key)
    } else {
        c_key.starts_with(&format!("{a_key}\\"))
    }
}

fn should_skip_dir_name(name: &str) -> bool {
    if name.starts_with('.') {
        return true;
    }
    let upper = name.to_uppercase();
    upper == "$RECYCLE.BIN" || upper == "SYSTEM VOLUME INFORMATION"
}

fn meta_timestamps(meta: &std::fs::Metadata) -> (i64, i64) {
    let created = meta
        .created()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or(created);
    (created, modified)
}

fn dir_timestamps(path: &Path) -> (i64, i64) {
    let Ok(meta) = std::fs::metadata(path) else {
        return (0, 0);
    };
    meta_timestamps(&meta)
}

fn load_fav_set(conn: &Connection) -> Result<HashSet<String>, DbError> {
    let mut fav_stmt = conn.prepare("SELECT path FROM favorites")?;
    let fav_rows = fav_stmt.query_map([], |row| row.get::<_, String>(0))?;
    let mut fav_set = HashSet::new();
    for r in fav_rows {
        fav_set.insert(r?);
    }
    Ok(fav_set)
}

fn list_folder_children_and_archives(
    conn: &Connection,
    folder_path: &str,
    fav_set: &HashSet<String>,
    include_archives: bool,
) -> Result<(Vec<SubfolderNode>, Vec<ArchiveItem>), DbError> {
    let dir = Path::new(folder_path);
    if !dir.exists() || !dir.is_dir() {
        return Ok((Vec::new(), Vec::new()));
    }

    let has_favs = !fav_set.is_empty();
    let folder_key = normalize_path_key(folder_path);
    let (range_start, range_end) = prefix_range_bounds(&folder_key);

    struct ChildAgg {
        count: usize,
        fav_count: usize,
        total_size: i64,
        max_created: i64,
        max_modified: i64,
        max_taken: Option<i64>,
        best_cover: Option<(i64, String, i64, i64)>,
        has_nested_dir: bool,
    }

    let mut agg_map: HashMap<String, ChildAgg> = HashMap::new();

    {
        let mut stmt = conn.prepare(
            "SELECT path, parent_dir_key, size, created_at, modified_at, taken_at FROM media_items WHERE parent_dir_key >= ?1 AND parent_dir_key < ?2",
        )?;
        let media_rows = stmt.query_map(params![range_start, range_end], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, i64>(4)?,
                row.get::<_, Option<i64>>(5)?,
            ))
        })?;

        for r in media_rows {
            let (m_path, m_parent_key, m_size, m_created, m_mod, m_taken) = r?;
            let Some(rest) = m_parent_key.strip_prefix(range_start.as_str()) else {
                continue;
            };
            let (child_segment, has_nested) = match rest.find('\\') {
                Some(idx) => (&rest[..idx], true),
                None => (rest, false),
            };
            if child_segment.is_empty() {
                continue;
            }

            let entry = if let Some(existing) = agg_map.get_mut(child_segment) {
                existing
            } else {
                agg_map
                    .entry(child_segment.to_string())
                    .or_insert_with(|| ChildAgg {
                        count: 0,
                        fav_count: 0,
                        total_size: 0,
                        max_created: 0,
                        max_modified: 0,
                        max_taken: None,
                        best_cover: None,
                        has_nested_dir: false,
                    })
            };

            if has_nested {
                entry.has_nested_dir = true;
            }
            entry.count += 1;
            entry.total_size += m_size;
            if m_created > entry.max_created {
                entry.max_created = m_created;
            }
            if m_mod > entry.max_modified {
                entry.max_modified = m_mod;
            }
            if has_favs && fav_set.contains(&normalize_path_key(&m_path)) {
                entry.fav_count += 1;
            }
            let ts = m_taken.unwrap_or(m_mod);
            if entry.max_taken.map_or(true, |prev| ts > prev) {
                entry.max_taken = Some(ts);
            }
            if entry
                .best_cover
                .as_ref()
                .map_or(true, |(best_ts, _, _, _)| ts > *best_ts)
            {
                entry.best_cover = Some((ts, m_path, m_mod, m_size));
            }
        }
    }

    let mut children = Vec::new();
    let mut archives = Vec::new();
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Ok((Vec::new(), Vec::new()));
    };

    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_dir() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if should_skip_dir_name(&name) {
                continue;
            }
            let path = entry.path();
            let child_norm = normalize_path(&path);
            let (dir_created, dir_modified) = entry
                .metadata()
                .ok()
                .map(|m| meta_timestamps(&m))
                .unwrap_or((0, 0));
            let is_favorite = has_favs && fav_set.contains(&normalize_path_key(&child_norm));
            let name_key = name.to_lowercase();

            if let Some(agg) = agg_map.remove(&name_key) {
                let has_children = agg.has_nested_dir || folder_has_subdirectories(&path);
                let (cover_path, cover_modified_at, cover_size) = match agg.best_cover {
                    Some((_, p, m, s)) => (Some(p), Some(m), Some(s)),
                    None => (None, None, None),
                };
                children.push(SubfolderNode {
                    path: child_norm,
                    name,
                    item_count: agg.count,
                    favorite_count: agg.fav_count,
                    total_size: agg.total_size,
                    created_at: agg.max_created.max(dir_created),
                    modified_at: agg.max_modified.max(dir_modified),
                    latest_taken_at: agg.max_taken,
                    cover_path,
                    cover_modified_at,
                    cover_size,
                    has_children,
                    is_favorite,
                });
            } else {
                let has_children = folder_has_subdirectories(&path);
                children.push(SubfolderNode {
                    path: child_norm,
                    name,
                    item_count: 0,
                    favorite_count: 0,
                    total_size: 0,
                    created_at: dir_created,
                    modified_at: dir_modified,
                    latest_taken_at: None,
                    cover_path: None,
                    cover_modified_at: None,
                    cover_size: None,
                    has_children,
                    is_favorite,
                });
            }
        } else if include_archives && ft.is_file() {
            let file_name_os = entry.file_name();
            let Some(ext) = Path::new(&file_name_os)
                .extension()
                .map(|e| e.to_string_lossy().to_lowercase())
            else {
                continue;
            };
            if !is_archive_ext(&ext) {
                continue;
            }
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            let (created_at, modified_at) = meta_timestamps(&meta);
            let norm = normalize_path(&entry.path());
            let name = file_name_os.to_string_lossy().into_owned();
            let is_favorite = has_favs && fav_set.contains(&normalize_path_key(&norm));
            archives.push(ArchiveItem {
                path: norm,
                name,
                ext,
                size: meta.len() as i64,
                created_at,
                modified_at,
                is_favorite,
            });
        }
    }

    children.sort_unstable_by(|a, b| natord::compare_ignore_case(&a.name, &b.name));
    Ok((children, archives))
}

pub fn list_folder_children(
    conn: &Connection,
    folder_path: &str,
) -> Result<Vec<SubfolderNode>, DbError> {
    let fav_set = load_fav_set(conn)?;
    let (children, _) = list_folder_children_and_archives(conn, folder_path, &fav_set, false)?;
    Ok(children)
}

pub fn list_root_folder_nodes(conn: &Connection) -> Result<Vec<SubfolderNode>, DbError> {
    let fav_set = load_fav_set(conn)?;
    let folders = list_watched_folders(conn)?;

    let mut stmt = conn.prepare(
        "SELECT root_folder_id, path, size, created_at, modified_at, taken_at FROM media_items",
    )?;
    let media_rows = stmt.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, i64>(2)?,
            row.get::<_, i64>(3)?,
            row.get::<_, i64>(4)?,
            row.get::<_, Option<i64>>(5)?,
        ))
    })?;

    struct Agg {
        count: usize,
        fav_count: usize,
        total_size: i64,
        max_created: i64,
        max_modified: i64,
        max_taken: Option<i64>,
        best_cover: Option<(i64, String, i64, i64)>,
    }
    let mut agg_map: std::collections::HashMap<String, Agg> = std::collections::HashMap::new();

    for r in media_rows {
        let (root_id, m_path, m_size, m_created, m_mod, m_taken) = r?;
        let entry = agg_map.entry(root_id).or_insert_with(|| Agg {
            count: 0,
            fav_count: 0,
            total_size: 0,
            max_created: 0,
            max_modified: 0,
            max_taken: None,
            best_cover: None,
        });
        entry.count += 1;
        entry.total_size += m_size;
        if m_created > entry.max_created {
            entry.max_created = m_created;
        }
        if m_mod > entry.max_modified {
            entry.max_modified = m_mod;
        }
        if fav_set.contains(&normalize_path_key(&m_path)) {
            entry.fav_count += 1;
        }
        let ts = m_taken.unwrap_or(m_mod);
        if entry.max_taken.map_or(true, |prev| ts > prev) {
            entry.max_taken = Some(ts);
        }
        if entry
            .best_cover
            .as_ref()
            .map_or(true, |(best_ts, _, _, _)| ts > *best_ts)
        {
            entry.best_cover = Some((ts, m_path, m_mod, m_size));
        }
    }

    let mut nodes = Vec::with_capacity(folders.len());
    for f in folders {
        let p = Path::new(&f.path);
        let (dir_created, dir_modified) = dir_timestamps(p);
        let has_children = f.has_children;
        let is_favorite = fav_set.contains(&normalize_path_key(&f.path));

        if let Some(agg) = agg_map.remove(&f.id) {
            let (cover_path, cover_modified_at, cover_size) = match agg.best_cover {
                Some((_, cp, cm, cs)) => (Some(cp), Some(cm), Some(cs)),
                None => (None, None, None),
            };
            nodes.push(SubfolderNode {
                path: f.path,
                name: f.name,
                item_count: agg.count,
                favorite_count: agg.fav_count,
                total_size: agg.total_size,
                created_at: agg.max_created.max(dir_created).max(f.added_at),
                modified_at: agg.max_modified.max(dir_modified).max(f.added_at),
                latest_taken_at: agg.max_taken,
                cover_path,
                cover_modified_at,
                cover_size,
                has_children,
                is_favorite,
            });
        } else {
            nodes.push(SubfolderNode {
                path: f.path,
                name: f.name,
                item_count: 0,
                favorite_count: 0,
                total_size: 0,
                created_at: dir_created.max(f.added_at),
                modified_at: dir_modified.max(f.added_at),
                latest_taken_at: None,
                cover_path: None,
                cover_modified_at: None,
                cover_size: None,
                has_children,
                is_favorite,
            });
        }
    }
    Ok(nodes)
}

pub fn list_favorite_folder_nodes(
    conn: &Connection,
    fav_set: &HashSet<String>,
) -> Result<Vec<SubfolderNode>, DbError> {
    if fav_set.is_empty() {
        return Ok(Vec::new());
    }
    let watched = list_watched_folders(conn)?;
    if watched.is_empty() {
        return Ok(Vec::new());
    }

    let mut fav_dirs: Vec<String> = Vec::new();
    for fav_key in fav_set {
        let p = Path::new(fav_key);
        if !p.is_dir() {
            continue;
        }
        let real_path = std::fs::canonicalize(p)
            .map(|cp| normalize_path(&cp))
            .unwrap_or_else(|_| normalize_path(p));
        if watched.iter().any(|wf| is_subpath_or_equal(&real_path, &wf.path)) {
            fav_dirs.push(real_path);
        }
    }

    if fav_dirs.is_empty() {
        return Ok(Vec::new());
    }

    let mut stmt = conn.prepare(
        "SELECT path, size, created_at, modified_at, taken_at
         FROM media_items
         WHERE parent_dir_key = ?1 OR (parent_dir_key >= ?2 AND parent_dir_key < ?3)",
    )?;

    let mut nodes = Vec::with_capacity(fav_dirs.len());
    for dir_norm in fav_dirs {
        let dir_path = Path::new(&dir_norm);
        let name = folder_display_name(dir_path);
        let (mut max_created, mut max_modified) = dir_timestamps(dir_path);
        let has_children = folder_has_subdirectories(dir_path);
        let dir_key = normalize_path_key(&dir_norm);
        let (range_start, range_end) = prefix_range_bounds(&dir_key);

        let mut max_taken: Option<i64> = None;
        let mut count: usize = 0;
        let mut fav_count: usize = 0;
        let mut total_size: i64 = 0;
        let mut best_cover: Option<(i64, String, i64, i64)> = None;

        let rows = stmt.query_map(params![dir_key, range_start, range_end], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, Option<i64>>(4)?,
            ))
        })?;

        for row in rows {
            let (m_path, m_size, m_created, m_mod, m_taken) = row?;
            count += 1;
            total_size += m_size;
            if m_created > max_created {
                max_created = m_created;
            }
            if m_mod > max_modified {
                max_modified = m_mod;
            }
            if fav_set.contains(&normalize_path_key(&m_path)) {
                fav_count += 1;
            }
            let ts = m_taken.unwrap_or(m_mod);
            if max_taken.map_or(true, |prev| ts > prev) {
                max_taken = Some(ts);
            }
            if best_cover
                .as_ref()
                .map_or(true, |(best_ts, _, _, _)| ts > *best_ts)
            {
                best_cover = Some((ts, m_path, m_mod, m_size));
            }
        }

        let (cover_path, cover_modified_at, cover_size) = match best_cover {
            Some((_, cp, cm, cs)) => (Some(cp), Some(cm), Some(cs)),
            None => (None, None, None),
        };
        nodes.push(SubfolderNode {
            path: dir_norm,
            name,
            item_count: count,
            favorite_count: fav_count,
            total_size,
            created_at: max_created,
            modified_at: max_modified,
            latest_taken_at: max_taken,
            cover_path,
            cover_modified_at,
            cover_size,
            has_children,
            is_favorite: true,
        });
    }

    nodes.sort_unstable_by(|a, b| natord::compare_ignore_case(&a.name, &b.name));
    Ok(nodes)
}

fn filter_and_sort_subfolders(
    nodes: Vec<SubfolderNode>,
    query: &MediaQuery,
) -> Vec<SubfolderNode> {
    let search_lower = query.search.trim().to_lowercase();
    let date_bounds = if query.date_presets.is_empty() {
        None
    } else {
        Some(DateBounds::now())
    };
    let mut filtered: Vec<SubfolderNode> = nodes
        .into_iter()
        .filter(|node| {
            if !search_lower.is_empty() && !node.name.to_lowercase().contains(&search_lower) {
                return false;
            }
            if query.favorites_only && !node.is_favorite && node.favorite_count == 0 {
                return false;
            }
            if !query.size_buckets.is_empty()
                && !query
                    .size_buckets
                    .iter()
                    .any(|b| matches_size_bucket(node.total_size, b))
            {
                return false;
            }
            if let Some(ref bounds) = date_bounds {
                let ts = match query.date_axis.as_str() {
                    "created" => node.created_at,
                    "modified" => node.modified_at,
                    _ => node.latest_taken_at.unwrap_or(node.modified_at),
                };
                if !matches_date_presets_with_bounds(ts, &query.date_presets, bounds) {
                    return false;
                }
            }
            true
        })
        .collect();

    if query.sort_field.eq_ignore_ascii_case("freeform") {
        return filtered;
    }

    let desc = query.sort_dir.eq_ignore_ascii_case("desc");
    filtered.sort_unstable_by(|a, b| {
        let ord = match query.sort_field.as_str() {
            "name" | "type" => natord::compare_ignore_case(&a.name, &b.name),
            "size" => a.total_size.cmp(&b.total_size),
            "date_modified" => a.modified_at.cmp(&b.modified_at),
            "date_created" => a.created_at.cmp(&b.created_at),
            _ => a
                .latest_taken_at
                .unwrap_or(a.modified_at)
                .cmp(&b.latest_taken_at.unwrap_or(b.modified_at)),
        };
        let directed = if desc { ord.reverse() } else { ord };
        directed.then_with(|| natord::compare_ignore_case(&a.name, &b.name))
    });
    filtered
}

fn matches_size_bucket(size: i64, bucket: &str) -> bool {
    const KB: i64 = 1024;
    const MB: i64 = 1024 * 1024;
    match bucket {
        "tiny" => size < 100 * KB,
        "small" => size >= 100 * KB && size < MB,
        "medium" => size >= MB && size < 5 * MB,
        "large" => size >= 5 * MB && size < 20 * MB,
        "huge" => size >= 20 * MB,
        _ => true,
    }
}

struct DateBounds {
    today: NaiveDate,
    yesterday: NaiveDate,
    this_week_start: NaiveDate,
    last_week_start: NaiveDate,
    this_month_start: NaiveDate,
    last_month_start: NaiveDate,
    last_month_end: NaiveDate,
    this_year: i32,
    last_year: i32,
}

impl DateBounds {
    fn now() -> Self {
        let today = Local::now().date_naive();
        let yesterday = today.pred_opt().unwrap_or(today);
        let days_from_monday = today.weekday().num_days_from_monday() as i64;
        let this_week_start = today - chrono::Duration::days(days_from_monday);
        let last_week_start = this_week_start - chrono::Duration::days(7);

        let this_month_start = today.with_day(1).unwrap_or(today);
        let last_month_end = this_month_start.pred_opt().unwrap_or(this_month_start);
        let last_month_start = last_month_end.with_day(1).unwrap_or(last_month_end);

        let this_year = today.year();
        let last_year = this_year - 1;

        Self {
            today,
            yesterday,
            this_week_start,
            last_week_start,
            this_month_start,
            last_month_start,
            last_month_end,
            this_year,
            last_year,
        }
    }
}

fn matches_date_presets_with_bounds(ts: i64, presets: &[String], bounds: &DateBounds) -> bool {
    if presets.is_empty() {
        return true;
    }
    let Some(dt) = Local.timestamp_opt(ts, 0).single() else {
        return false;
    };
    let item_date = dt.date_naive();

    presets.iter().any(|preset| match preset.as_str() {
        "today" => item_date == bounds.today,
        "yesterday" => item_date == bounds.yesterday,
        "this_week" => item_date >= bounds.this_week_start && item_date <= bounds.today,
        "last_week" => item_date >= bounds.last_week_start && item_date < bounds.this_week_start,
        "this_month" => item_date >= bounds.this_month_start && item_date <= bounds.today,
        "last_month" => item_date >= bounds.last_month_start && item_date <= bounds.last_month_end,
        "this_year" => item_date.year() == bounds.this_year,
        "last_year" => item_date.year() == bounds.last_year,
        "older" => item_date.year() < bounds.last_year,
        _ => false,
    })
}

fn is_archive_ext(ext: &str) -> bool {
    matches!(
        ext,
        "zip" | "rar" | "7z" | "tar" | "gz" | "bz2" | "xz" | "tgz" | "cbz" | "cbr"
    )
}

fn build_archive_item(path: &Path, fav_set: &HashSet<String>) -> Option<ArchiveItem> {
    if !path.is_file() {
        return None;
    }
    let ext = path.extension()?.to_string_lossy().to_lowercase();
    if !is_archive_ext(&ext) {
        return None;
    }
    let meta = std::fs::metadata(path).ok()?;
    let size = meta.len() as i64;
    let modified_at = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let created_at = meta
        .created()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or(modified_at);
    let norm = normalize_path(path);
    let name = path.file_name()?.to_string_lossy().into_owned();
    let is_favorite = fav_set.contains(&normalize_path_key(&norm));
    Some(ArchiveItem {
        path: norm,
        name,
        ext,
        size,
        created_at,
        modified_at,
        is_favorite,
    })
}

fn list_favorite_archives(
    conn: &Connection,
    fav_set: &HashSet<String>,
) -> Result<Vec<ArchiveItem>, DbError> {
    if fav_set.is_empty() {
        return Ok(Vec::new());
    }
    let watched = list_watched_folders(conn)?;
    if watched.is_empty() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    for fav_key in fav_set {
        let p = Path::new(fav_key);
        if !p.is_file() {
            continue;
        }
        let real_path = std::fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
        let norm = normalize_path(&real_path);
        if !watched.iter().any(|wf| is_subpath_or_equal(&norm, &wf.path)) {
            continue;
        }
        if let Some(item) = build_archive_item(&real_path, fav_set) {
            out.push(item);
        }
    }
    Ok(out)
}

fn filter_and_sort_archives(
    items: Vec<ArchiveItem>,
    query: &MediaQuery,
) -> Vec<ArchiveItem> {
    let search_lower = query.search.trim().to_lowercase();
    let date_bounds = if query.date_presets.is_empty() {
        None
    } else {
        Some(DateBounds::now())
    };
    let mut filtered: Vec<ArchiveItem> = items
        .into_iter()
        .filter(|a| {
            if query.favorites_only && !a.is_favorite {
                return false;
            }
            if !search_lower.is_empty() && !a.name.to_lowercase().contains(&search_lower) {
                return false;
            }
            if !query.size_buckets.is_empty()
                && !query
                    .size_buckets
                    .iter()
                    .any(|b| matches_size_bucket(a.size, b))
            {
                return false;
            }
            if let Some(ref bounds) = date_bounds {
                let ts = if query.date_axis == "created" {
                    a.created_at
                } else {
                    a.modified_at
                };
                if !matches_date_presets_with_bounds(ts, &query.date_presets, bounds) {
                    return false;
                }
            }
            true
        })
        .collect();

    let desc = query.sort_dir.eq_ignore_ascii_case("desc");
    filtered.sort_unstable_by(|a, b| {
        let ord = match query.sort_field.as_str() {
            "name" => natord::compare_ignore_case(&a.name, &b.name),
            "size" => a.size.cmp(&b.size),
            "type" => a
                .ext
                .cmp(&b.ext)
                .then_with(|| natord::compare_ignore_case(&a.name, &b.name)),
            "date_created" => a.created_at.cmp(&b.created_at),
            _ => a.modified_at.cmp(&b.modified_at),
        };
        let directed = if desc { ord.reverse() } else { ord };
        directed.then_with(|| natord::compare_ignore_case(&a.name, &b.name))
    });
    filtered
}

fn filter_and_sort_media_items(
    scoped_items: Vec<MediaItem>,
    query: &MediaQuery,
) -> Vec<MediaItem> {
    let search_lower = query.search.trim().to_lowercase();
    let ext_filter: HashSet<String> = query.extensions.iter().map(|e| e.to_lowercase()).collect();
    let type_filter: HashSet<String> = query
        .media_types
        .iter()
        .map(|t| t.to_lowercase())
        .collect();
    let date_bounds = if query.date_presets.is_empty() {
        None
    } else {
        Some(DateBounds::now())
    };

    let mut filtered: Vec<MediaItem> = scoped_items
        .into_iter()
        .filter(|item| {
            if query.favorites_only && !item.is_favorite {
                return false;
            }
            if !search_lower.is_empty() && !item.name.to_lowercase().contains(&search_lower) {
                return false;
            }
            if !type_filter.is_empty() && !type_filter.contains(&item.media_type) {
                return false;
            }
            if !ext_filter.is_empty() && !ext_filter.contains(&item.ext) {
                return false;
            }
            if !query.size_buckets.is_empty()
                && !query
                    .size_buckets
                    .iter()
                    .any(|b| matches_size_bucket(item.size, b))
            {
                return false;
            }
            if let Some(ref bounds) = date_bounds {
                let ts = match query.date_axis.as_str() {
                    "created" => item.created_at,
                    "modified" => item.modified_at,
                    _ => item.taken_at.unwrap_or(item.modified_at),
                };
                if !matches_date_presets_with_bounds(ts, &query.date_presets, bounds) {
                    return false;
                }
            }
            true
        })
        .collect();

    let desc = query.sort_dir.eq_ignore_ascii_case("desc");
    filtered.sort_unstable_by(|a, b| {
        let ord = match query.sort_field.as_str() {
            "name" => natord::compare_ignore_case(&a.name, &b.name),
            "size" => a.size.cmp(&b.size),
            "type" => a
                .ext
                .cmp(&b.ext)
                .then_with(|| natord::compare_ignore_case(&a.name, &b.name)),
            "date_modified" => a.modified_at.cmp(&b.modified_at),
            "date_created" => a.created_at.cmp(&b.created_at),
            _ => a
                .taken_at
                .unwrap_or(a.modified_at)
                .cmp(&b.taken_at.unwrap_or(b.modified_at)),
        };
        let directed = if desc { ord.reverse() } else { ord };
        directed.then_with(|| natord::compare_ignore_case(&a.name, &b.name))
    });

    filtered
}

fn summarize_temp_subfolder(dir: &Path) -> SubfolderNode {
    let norm = normalize_path(dir);
    let name = dir
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| norm.clone());
    let (dir_created, dir_modified) = dir_timestamps(dir);

    let mut item_count = 0usize;
    let mut total_size = 0i64;
    let mut max_created = dir_created;
    let mut max_modified = dir_modified;
    let mut best_cover: Option<(i64, String, i64, i64)> = None;
    let mut has_children = false;

    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if ft.is_dir() {
                let child_name = entry.file_name().to_string_lossy().into_owned();
                if !should_skip_dir_name(&child_name) {
                    has_children = true;
                }
            } else if ft.is_file() {
                let file_name_os = entry.file_name();
                let Some(ext) = Path::new(&file_name_os)
                    .extension()
                    .map(|e| e.to_string_lossy().to_lowercase())
                else {
                    continue;
                };
                if crate::scanner::classify_media_ext(&ext).is_none() {
                    continue;
                }
                let Ok(meta) = entry.metadata() else {
                    continue;
                };
                let (created_at, modified_at) = meta_timestamps(&meta);
                let size = meta.len() as i64;
                item_count += 1;
                total_size += size;
                if created_at > max_created {
                    max_created = created_at;
                }
                if modified_at > max_modified {
                    max_modified = modified_at;
                }
                if best_cover
                    .as_ref()
                    .map_or(true, |(best_ts, _, _, _)| modified_at > *best_ts)
                {
                    best_cover = Some((
                        modified_at,
                        normalize_path(&entry.path()),
                        modified_at,
                        size,
                    ));
                }
            }
        }
    }

    let (cover_path, cover_modified_at, cover_size) = match best_cover {
        Some((_, p, m, s)) => (Some(p), Some(m), Some(s)),
        None => (None, None, None),
    };

    SubfolderNode {
        path: norm,
        name,
        item_count,
        favorite_count: 0,
        total_size,
        created_at: max_created,
        modified_at: max_modified,
        latest_taken_at: None,
        cover_path,
        cover_modified_at,
        cover_size,
        has_children,
        is_favorite: false,
    }
}

/// Reads a filesystem directory on demand without adding it to `watched_folders` or SQLite.
pub fn query_temp_folder(query: &MediaQuery) -> Result<MediaQueryResult, DbError> {
    let raw_folder = query
        .folder_path
        .as_deref()
        .ok_or_else(|| DbError::InvalidInput("Missing temporary folder path".into()))?;
    let dir_path = Path::new(raw_folder);
    if !dir_path.exists() || !dir_path.is_dir() {
        return Err(DbError::InvalidInput(format!(
            "Folder does not exist: {raw_folder}"
        )));
    }

    let mut scoped_items = Vec::new();
    let mut raw_subs = Vec::new();
    let mut raw_archives = Vec::new();
    let mut ext_set: BTreeSet<String> = BTreeSet::new();

    if query.recursive {
        let walker = walkdir::WalkDir::new(dir_path).into_iter().filter_entry(|e| {
            if e.depth() == 0 {
                return true;
            }
            if e.file_type().is_dir() {
                let name = e.file_name().to_string_lossy();
                return !should_skip_dir_name(&name);
            }
            true
        });
        for entry in walker.flatten() {
            if !entry.file_type().is_file() {
                continue;
            }
            let Some(ext) = entry
                .path()
                .extension()
                .map(|e| e.to_string_lossy().to_lowercase())
            else {
                continue;
            };
            let Some(media_type) = crate::scanner::classify_media_ext(&ext) else {
                continue;
            };
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            let (created_at, modified_at) = meta_timestamps(&meta);
            let norm = normalize_path(entry.path());
            let parent_dir = entry
                .path()
                .parent()
                .map(normalize_path)
                .unwrap_or_else(|| normalize_path(dir_path));
            let name = entry.file_name().to_string_lossy().into_owned();
            ext_set.insert(ext.clone());
            scoped_items.push(MediaItem {
                id: format!("temp:{}", normalize_path_key(&norm)),
                root_folder_id: String::new(),
                path: norm,
                parent_dir,
                name,
                ext,
                media_type: media_type.to_string(),
                size: meta.len() as i64,
                created_at,
                modified_at,
                taken_at: None,
                width: None,
                height: None,
                duration_ms: None,
                is_favorite: false,
            });
        }
    } else if let Ok(entries) = std::fs::read_dir(dir_path) {
        let norm_parent = normalize_path(dir_path);
        for entry in entries.flatten() {
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if ft.is_dir() {
                let name = entry.file_name().to_string_lossy().into_owned();
                if should_skip_dir_name(&name) {
                    continue;
                }
                raw_subs.push(summarize_temp_subfolder(&entry.path()));
            } else if ft.is_file() {
                let file_name_os = entry.file_name();
                let Some(ext) = Path::new(&file_name_os)
                    .extension()
                    .map(|e| e.to_string_lossy().to_lowercase())
                else {
                    continue;
                };
                if is_archive_ext(&ext) {
                    let Ok(meta) = entry.metadata() else {
                        continue;
                    };
                    let (created_at, modified_at) = meta_timestamps(&meta);
                    raw_archives.push(ArchiveItem {
                        path: normalize_path(&entry.path()),
                        name: file_name_os.to_string_lossy().into_owned(),
                        ext,
                        size: meta.len() as i64,
                        created_at,
                        modified_at,
                        is_favorite: false,
                    });
                } else if let Some(media_type) = crate::scanner::classify_media_ext(&ext) {
                    let Ok(meta) = entry.metadata() else {
                        continue;
                    };
                    let (created_at, modified_at) = meta_timestamps(&meta);
                    let norm = normalize_path(&entry.path());
                    ext_set.insert(ext.clone());
                    scoped_items.push(MediaItem {
                        id: format!("temp:{}", normalize_path_key(&norm)),
                        root_folder_id: String::new(),
                        path: norm,
                        parent_dir: norm_parent.clone(),
                        name: file_name_os.to_string_lossy().into_owned(),
                        ext,
                        media_type: media_type.to_string(),
                        size: meta.len() as i64,
                        created_at,
                        modified_at,
                        taken_at: None,
                        width: None,
                        height: None,
                        duration_ms: None,
                        is_favorite: false,
                    });
                }
            }
        }
    }

    let filtered = filter_and_sort_media_items(scoped_items, query);
    let subfolders = filter_and_sort_subfolders(raw_subs, query);
    let archives = filter_and_sort_archives(raw_archives, query);
    let total_count = filtered.len();

    Ok(MediaQueryResult {
        items: filtered,
        subfolders,
        archives,
        available_extensions: ext_set.into_iter().collect(),
        total_count,
    })
}

pub fn query_media(conn: &Connection, query: &MediaQuery) -> Result<MediaQueryResult, DbError> {
    if query.view == "this_pc" {
        let root_nodes = list_root_folder_nodes(conn)?;
        let subfolders = filter_and_sort_subfolders(root_nodes, query);
        let total_count = subfolders.len();
        return Ok(MediaQueryResult {
            items: Vec::new(),
            subfolders,
            archives: Vec::new(),
            available_extensions: Vec::new(),
            total_count,
        });
    }

    let fav_set = load_fav_set(conn)?;
    let has_favs = !fav_set.is_empty();

    let map_row = |row: &rusqlite::Row<'_>| -> rusqlite::Result<MediaItem> {
        let path: String = row.get(2)?;
        let is_fav = has_favs && fav_set.contains(&normalize_path_key(&path));
        Ok(MediaItem {
            id: row.get(0)?,
            root_folder_id: row.get(1)?,
            path,
            parent_dir: row.get(3)?,
            name: row.get(4)?,
            ext: row.get(5)?,
            media_type: row.get(6)?,
            size: row.get(7)?,
            created_at: row.get(8)?,
            modified_at: row.get(9)?,
            taken_at: row.get(10)?,
            width: row.get::<_, Option<i64>>(11)?.map(|v| v as u32),
            height: row.get::<_, Option<i64>>(12)?.map(|v| v as u32),
            duration_ms: row.get::<_, Option<i64>>(13)?.map(|v| v as u64),
            is_favorite: is_fav,
        })
    };

    let mut scoped_items = Vec::new();
    let mut ext_set: BTreeSet<String> = BTreeSet::new();

    match query.view.as_str() {
        "videos" => {
            let mut stmt = conn.prepare(
                "SELECT id, root_folder_id, path, parent_dir, name, ext, media_type, size, created_at, modified_at, taken_at, width, height, duration_ms FROM media_items WHERE media_type = 'video'",
            )?;
            for r in stmt.query_map([], map_row)? {
                let item = r?;
                if !ext_set.contains(&item.ext) {
                    ext_set.insert(item.ext.clone());
                }
                scoped_items.push(item);
            }
        }
        "favorites" => {
            let mut stmt = conn.prepare(
                "SELECT id, root_folder_id, path, parent_dir, name, ext, media_type, size, created_at, modified_at, taken_at, width, height, duration_ms FROM media_items WHERE LOWER(path) IN (SELECT path FROM favorites)",
            )?;
            for r in stmt.query_map([], map_row)? {
                let item = r?;
                if !ext_set.contains(&item.ext) {
                    ext_set.insert(item.ext.clone());
                }
                scoped_items.push(item);
            }
        }
        "folder" => {
            if let Some(ref fp) = query.folder_path {
                let folder_key = normalize_path_key(fp);
                if query.recursive {
                    let (range_start, range_end) = prefix_range_bounds(&folder_key);
                    let mut stmt = conn.prepare(
                        "SELECT id, root_folder_id, path, parent_dir, name, ext, media_type, size, created_at, modified_at, taken_at, width, height, duration_ms FROM media_items WHERE parent_dir_key = ?1 OR (parent_dir_key >= ?2 AND parent_dir_key < ?3)",
                    )?;
                    for r in stmt.query_map(params![folder_key, range_start, range_end], map_row)? {
                        let item = r?;
                        if !ext_set.contains(&item.ext) {
                            ext_set.insert(item.ext.clone());
                        }
                        scoped_items.push(item);
                    }
                } else {
                    let mut stmt = conn.prepare(
                        "SELECT id, root_folder_id, path, parent_dir, name, ext, media_type, size, created_at, modified_at, taken_at, width, height, duration_ms FROM media_items WHERE parent_dir_key = ?1",
                    )?;
                    for r in stmt.query_map(params![folder_key], map_row)? {
                        let item = r?;
                        if !ext_set.contains(&item.ext) {
                            ext_set.insert(item.ext.clone());
                        }
                        scoped_items.push(item);
                    }
                }
            }
        }
        _ => {
            let mut stmt = conn.prepare(
                "SELECT id, root_folder_id, path, parent_dir, name, ext, media_type, size, created_at, modified_at, taken_at, width, height, duration_ms FROM media_items",
            )?;
            for r in stmt.query_map([], map_row)? {
                let item = r?;
                if !ext_set.contains(&item.ext) {
                    ext_set.insert(item.ext.clone());
                }
                scoped_items.push(item);
            }
        }
    }

    let filtered = filter_and_sort_media_items(scoped_items, query);

    let (subfolders, archives) = if query.view == "folder" && !query.recursive {
        if let Some(ref fp) = query.folder_path {
            let (raw_subs, raw_arcs) =
                list_folder_children_and_archives(conn, fp, &fav_set, true)?;
            (
                filter_and_sort_subfolders(raw_subs, query),
                filter_and_sort_archives(raw_arcs, query),
            )
        } else {
            (Vec::new(), Vec::new())
        }
    } else if query.view == "favorites" {
        (
            filter_and_sort_subfolders(list_favorite_folder_nodes(conn, &fav_set)?, query),
            filter_and_sort_archives(list_favorite_archives(conn, &fav_set)?, query),
        )
    } else {
        (Vec::new(), Vec::new())
    };

    let total_count = filtered.len();
    Ok(MediaQueryResult {
        items: filtered,
        subfolders,
        archives,
        available_extensions: ext_set.into_iter().collect(),
        total_count,
    })
}

pub fn set_favorites(
    conn: &mut Connection,
    paths: &[String],
    is_favorite: bool,
) -> Result<(), DbError> {
    let tx = conn.transaction()?;
    let now = now_unix_secs();
    for p in paths {
        let key = normalize_path_key(p);
        if is_favorite {
            tx.execute(
                "INSERT OR IGNORE INTO favorites (path, created_at) VALUES (?1, ?2)",
                params![key, now],
            )?;
        } else {
            tx.execute("DELETE FROM favorites WHERE path = ?1", params![key])?;
        }
    }
    tx.commit()?;
    Ok(())
}

pub fn update_path_after_rename(
    conn: &mut Connection,
    old_path: &str,
    new_path: &str,
) -> Result<(), DbError> {
    let old_norm = normalize_path(Path::new(old_path));
    let old_key = normalize_path_key(&old_norm);
    let new_norm = normalize_path(Path::new(new_path));
    let new_key = normalize_path_key(&new_norm);
    let (range_start, range_end) = prefix_range_bounds(&old_key);
    let new_fav_base = new_key.trim_end_matches('\\');

    let tx = conn.transaction()?;

    // Update exact favorite AND any favorited subfolders/files inside a renamed folder
    let fav_rows: Vec<(String, i64)> = {
        let mut stmt = tx.prepare(
            "SELECT path, created_at FROM favorites WHERE path = ?1 OR (path >= ?2 AND path < ?3)",
        )?;
        let rows = stmt
            .query_map(params![old_key, range_start, range_end], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };
    for (fav_path, ts) in fav_rows {
        let updated_fav = if fav_path == old_key {
            new_key.clone()
        } else if let Some(rest) = fav_path.strip_prefix(&range_start) {
            format!("{new_fav_base}\\{rest}")
        } else {
            continue;
        };
        tx.execute("DELETE FROM favorites WHERE path = ?1", params![fav_path])?;
        tx.execute(
            "INSERT OR IGNORE INTO favorites (path, created_at) VALUES (?1, ?2)",
            params![updated_fav, ts],
        )?;
    }

    let new_parent = Path::new(&new_norm)
        .parent()
        .map(normalize_path)
        .unwrap_or_default();
    let new_parent_key = normalize_path_key(&new_parent);
    let new_name = Path::new(&new_norm)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let new_ext = Path::new(&new_norm)
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();

    // Update exact file row if a single media file was renamed
    tx.execute(
        "UPDATE media_items SET path = ?1, parent_dir = ?2, parent_dir_key = ?3, name = ?4, ext = ?5 WHERE LOWER(path) = ?6",
        params![new_norm, new_parent, new_parent_key, new_name, new_ext, old_key],
    )?;

    // Preserve indexed metadata/dimensions for all nested files when a folder is renamed
    let nested_rows: Vec<(String, String)> = {
        let mut stmt = tx.prepare(
            "SELECT id, path FROM media_items WHERE parent_dir_key = ?1 OR (parent_dir_key >= ?2 AND parent_dir_key < ?3)",
        )?;
        let rows = stmt
            .query_map(params![old_key, range_start, range_end], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };
    let old_comp_count = Path::new(&old_norm).components().count();
    for (id, item_path) in nested_rows {
        let mut rebuilt = std::path::PathBuf::from(&new_norm);
        for comp in Path::new(&item_path).components().skip(old_comp_count) {
            rebuilt.push(comp);
        }
        let rebuilt_norm = normalize_path(&rebuilt);
        let rebuilt_parent = rebuilt.parent().map(normalize_path).unwrap_or_default();
        let rebuilt_parent_key = normalize_path_key(&rebuilt_parent);
        tx.execute(
            "UPDATE media_items SET path = ?1, parent_dir = ?2, parent_dir_key = ?3 WHERE id = ?4",
            params![rebuilt_norm, rebuilt_parent, rebuilt_parent_key, id],
        )?;
    }

    tx.commit()?;
    Ok(())
}

/// Immediately removes moved or deleted file/subfolder paths from `media_items`
/// while preserving `favorites` rows.
pub fn remove_paths_from_index(conn: &mut Connection, paths: &[String]) -> Result<usize, DbError> {
    if paths.is_empty() {
        return Ok(0);
    }
    let tx = conn.transaction()?;
    let mut removed = 0usize;
    {
        let mut del_exact = tx.prepare("DELETE FROM media_items WHERE path = ?1")?;
        let mut del_lower = tx.prepare("DELETE FROM media_items WHERE LOWER(path) = ?1")?;
        let mut del_subtree = tx.prepare(
            "DELETE FROM media_items WHERE parent_dir_key = ?1 OR (parent_dir_key >= ?2 AND parent_dir_key < ?3)",
        )?;
        for raw in paths {
            let norm = normalize_path(Path::new(raw));
            let key = normalize_path_key(&norm);
            let exact_deleted = del_exact.execute(params![norm])?;
            removed += exact_deleted;
            if exact_deleted == 0 {
                removed += del_lower.execute(params![key])?;
            }
            let (sub_start, sub_end) = prefix_range_bounds(&key);
            removed += del_subtree.execute(params![key, sub_start, sub_end])?;
        }
    }
    tx.commit()?;
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_db_path(label: &str) -> std::path::PathBuf {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system time before unix epoch")
            .as_nanos();
        std::env::temp_dir().join(format!("gallery_pc_{label}_{unique}.db"))
    }

    fn cleanup_db(db_path: &Path) {
        let _ = std::fs::remove_file(db_path);
        let _ = std::fs::remove_file(db_path.with_extension("db-wal"));
        let _ = std::fs::remove_file(db_path.with_extension("db-shm"));
    }

    #[test]
    fn test_init_db_wal_mode() {
        let db_path = temp_db_path("wal");
        init_db(&db_path).expect("init_db should succeed");
        let conn = open_connection(&db_path).expect("open_connection should succeed");

        let mode: String = conn
            .query_row("PRAGMA journal_mode;", [], |row| row.get(0))
            .expect("query journal_mode");
        assert_eq!(mode.to_lowercase(), "wal");

        let schema_ver: i64 = conn
            .query_row("SELECT MAX(version) FROM schema_version;", [], |row| {
                row.get(0)
            })
            .expect("query schema_version");
        assert_eq!(schema_ver, 4);

        drop(conn);
        cleanup_db(&db_path);
    }

    #[test]
    fn test_reorder_watched_folders_freeform() {
        let db_path = temp_db_path("reorder_freeform");
        init_db(&db_path).unwrap();
        let mut conn = open_connection(&db_path).unwrap();

        let tmp_root = std::env::temp_dir().join(format!(
            "gallery_pc_reorder_{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let dir_a = tmp_root.join("Alpha");
        let dir_b = tmp_root.join("Beta");
        let dir_c = tmp_root.join("Gamma");
        std::fs::create_dir_all(&dir_a).unwrap();
        std::fs::create_dir_all(&dir_b).unwrap();
        std::fs::create_dir_all(&dir_c).unwrap();

        let fa = add_watched_folder(&conn, &dir_a.to_string_lossy()).unwrap();
        let fb = add_watched_folder(&conn, &dir_b.to_string_lossy()).unwrap();
        let fc = add_watched_folder(&conn, &dir_c.to_string_lossy()).unwrap();

        let reordered =
            reorder_watched_folders(&mut conn, &[fc.path.clone(), fa.path.clone(), fb.path.clone()])
                .unwrap();
        let names: Vec<_> = reordered.iter().map(|f| f.name.as_str()).collect();
        assert_eq!(names, vec!["Gamma", "Alpha", "Beta"]);

        let res = query_media(
            &conn,
            &MediaQuery {
                view: "this_pc".into(),
                folder_path: None,
                recursive: false,
                search: "".into(),
                date_presets: vec![],
                date_axis: "modified".into(),
                media_types: vec![],
                extensions: vec![],
                size_buckets: vec![],
                favorites_only: false,
                sort_field: "freeform".into(),
                sort_dir: "desc".into(),
            },
        )
        .unwrap();
        let sub_names: Vec<_> = res.subfolders.iter().map(|s| s.name.as_str()).collect();
        assert_eq!(sub_names, vec!["Gamma", "Alpha", "Beta"]);

        drop(conn);
        cleanup_db(&db_path);
        let _ = std::fs::remove_dir_all(&tmp_root);
    }

    #[test]
    fn test_schema_v3_migration_from_v2() {
        let db_path = temp_db_path("migrate_v2");
        {
            let conn = open_connection(&db_path).unwrap();
            conn.execute_batch(
                "
                CREATE TABLE schema_version (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);
                CREATE TABLE watched_folders (id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, name TEXT NOT NULL, added_at INTEGER NOT NULL, last_scanned_at INTEGER);
                CREATE TABLE media_items (
                    id TEXT PRIMARY KEY,
                    root_folder_id TEXT NOT NULL,
                    path TEXT NOT NULL UNIQUE,
                    parent_dir TEXT NOT NULL,
                    name TEXT NOT NULL,
                    ext TEXT NOT NULL,
                    media_type TEXT NOT NULL,
                    size INTEGER NOT NULL,
                    created_at INTEGER NOT NULL,
                    modified_at INTEGER NOT NULL,
                    taken_at INTEGER,
                    width INTEGER,
                    height INTEGER,
                    duration_ms INTEGER
                );
                INSERT INTO schema_version VALUES (2, 100);
                INSERT INTO watched_folders VALUES ('f1', 'D:\\Photos', 'Photos', 100, NULL);
                INSERT INTO media_items VALUES ('m1', 'f1', 'D:\\Photos\\a.jpg', 'D:\\Photos', 'a.jpg', 'jpg', 'image', 1024, 100, 100, NULL, NULL, NULL, NULL);
                ",
            )
            .unwrap();
        }

        init_db(&db_path).expect("v3 migration should succeed");
        let conn = open_connection(&db_path).unwrap();
        let (pdk, scanned): (String, i64) = conn
            .query_row(
                "SELECT parent_dir_key, metadata_scanned FROM media_items WHERE id = 'm1'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(pdk, "d:\\photos");
        assert_eq!(scanned, 0);

        drop(conn);
        cleanup_db(&db_path);
    }

    #[test]
    fn test_natural_sort_and_filters() {
        let db_path = temp_db_path("query");
        init_db(&db_path).expect("init_db should succeed");
        let mut conn = open_connection(&db_path).expect("open_connection");

        conn.execute(
            "INSERT INTO watched_folders (id, path, name, added_at) VALUES ('f1', 'D:\\Photos', 'Photos', 1000)",
            [],
        )
        .unwrap();

        let items = [
            ("1", "D:\\Photos\\IMG_10.jpg", "IMG_10.jpg", "jpg", "image", 50_000, 100),
            ("2", "D:\\Photos\\IMG_2.jpg", "IMG_2.jpg", "jpg", "image", 2_000_000, 200),
            ("3", "D:\\Photos\\clip.mp4", "clip.mp4", "mp4", "video", 25_000_000, 300),
        ];
        for (id, path, name, ext, mt, size, mtime) in items {
            conn.execute(
                "INSERT INTO media_items (id, root_folder_id, path, parent_dir, parent_dir_key, name, ext, media_type, size, created_at, modified_at)
                 VALUES (?1, 'f1', ?2, 'D:\\Photos', 'd:\\photos', ?3, ?4, ?5, ?6, ?7, ?7)",
                params![id, path, name, ext, mt, size, mtime],
            )
            .unwrap();
        }

        // Test natural sort on name asc
        let res = query_media(
            &conn,
            &MediaQuery {
                view: "all".into(),
                folder_path: None,
                recursive: true,
                search: "".into(),
                date_presets: vec![],
                date_axis: "taken".into(),
                media_types: vec![],
                extensions: vec![],
                size_buckets: vec![],
                favorites_only: false,
                sort_field: "name".into(),
                sort_dir: "asc".into(),
            },
        )
        .unwrap();
        let names: Vec<_> = res.items.iter().map(|i| i.name.as_str()).collect();
        assert_eq!(names, vec!["clip.mp4", "IMG_2.jpg", "IMG_10.jpg"]);
        assert_eq!(res.available_extensions, vec!["jpg", "mp4"]);

        // Test size bucket filter (huge > 20MB)
        let huge_res = query_media(
            &conn,
            &MediaQuery {
                view: "all".into(),
                folder_path: None,
                recursive: true,
                search: "".into(),
                date_presets: vec![],
                date_axis: "taken".into(),
                media_types: vec![],
                extensions: vec![],
                size_buckets: vec!["huge".into()],
                favorites_only: false,
                sort_field: "size".into(),
                sort_dir: "desc".into(),
            },
        )
        .unwrap();
        assert_eq!(huge_res.items.len(), 1);
        assert_eq!(huge_res.items[0].name, "clip.mp4");

        // Test favorites
        set_favorites(&mut conn, &["D:\\Photos\\IMG_2.jpg".into()], true).unwrap();
        let fav_res = query_media(
            &conn,
            &MediaQuery {
                view: "favorites".into(),
                folder_path: None,
                recursive: true,
                search: "".into(),
                date_presets: vec![],
                date_axis: "taken".into(),
                media_types: vec![],
                extensions: vec![],
                size_buckets: vec![],
                favorites_only: false,
                sort_field: "name".into(),
                sort_dir: "asc".into(),
            },
        )
        .unwrap();
        assert_eq!(fav_res.items.len(), 1);
        assert_eq!(fav_res.items[0].name, "IMG_2.jpg");
        assert!(fav_res.items[0].is_favorite);

        // Test videos view & folder view
        let vid_res = query_media(
            &conn,
            &MediaQuery {
                view: "videos".into(),
                folder_path: None,
                recursive: true,
                search: "".into(),
                date_presets: vec![],
                date_axis: "taken".into(),
                media_types: vec![],
                extensions: vec![],
                size_buckets: vec![],
                favorites_only: false,
                sort_field: "name".into(),
                sort_dir: "asc".into(),
            },
        )
        .unwrap();
        assert_eq!(vid_res.items.len(), 1);
        assert_eq!(vid_res.items[0].name, "clip.mp4");

        let fld_res = query_media(
            &conn,
            &MediaQuery {
                view: "folder".into(),
                folder_path: Some("D:\\Photos".into()),
                recursive: false,
                search: "".into(),
                date_presets: vec![],
                date_axis: "taken".into(),
                media_types: vec![],
                extensions: vec![],
                size_buckets: vec![],
                favorites_only: false,
                sort_field: "name".into(),
                sort_dir: "asc".into(),
            },
        )
        .unwrap();
        assert_eq!(fld_res.items.len(), 3);

        drop(conn);
        cleanup_db(&db_path);
    }

    #[test]
    fn test_favorites_only_and_this_pc_sort() {
        let db_path = temp_db_path("fav_this_pc");
        init_db(&db_path).expect("init_db");
        let mut conn = open_connection(&db_path).expect("open_connection");

        conn.execute_batch(
            "
            INSERT INTO watched_folders (id, path, name, added_at) VALUES ('f1', 'D:\\Beta', 'Beta', 100);
            INSERT INTO watched_folders (id, path, name, added_at) VALUES ('f2', 'D:\\Alpha', 'Alpha', 200);
            INSERT INTO media_items (id, root_folder_id, path, parent_dir, parent_dir_key, name, ext, media_type, size, created_at, modified_at)
            VALUES
              ('m1', 'f1', 'D:\\Beta\\a.jpg', 'D:\\Beta', 'd:\\beta', 'a.jpg', 'jpg', 'image', 1000, 100, 100),
              ('m2', 'f2', 'D:\\Alpha\\b.jpg', 'D:\\Alpha', 'd:\\alpha', 'b.jpg', 'jpg', 'image', 50000, 200, 200);
            ",
        )
        .unwrap();

        set_favorites(&mut conn, &["D:\\Alpha\\b.jpg".into()], true).unwrap();

        let fav_only = query_media(
            &conn,
            &MediaQuery {
                view: "all".into(),
                folder_path: None,
                recursive: true,
                search: "".into(),
                date_presets: vec![],
                date_axis: "taken".into(),
                media_types: vec![],
                extensions: vec![],
                size_buckets: vec![],
                favorites_only: true,
                sort_field: "name".into(),
                sort_dir: "asc".into(),
            },
        )
        .unwrap();
        assert_eq!(fav_only.items.len(), 1);
        assert_eq!(fav_only.items[0].name, "b.jpg");

        let pc_res = query_media(
            &conn,
            &MediaQuery {
                view: "this_pc".into(),
                folder_path: None,
                recursive: false,
                search: "".into(),
                date_presets: vec![],
                date_axis: "taken".into(),
                media_types: vec![],
                extensions: vec![],
                size_buckets: vec![],
                favorites_only: false,
                sort_field: "size".into(),
                sort_dir: "desc".into(),
            },
        )
        .unwrap();
        let folder_names: Vec<_> = pc_res.subfolders.iter().map(|s| s.name.as_str()).collect();
        assert_eq!(folder_names, vec!["Alpha", "Beta"]);

        let pc_fav = query_media(
            &conn,
            &MediaQuery {
                view: "this_pc".into(),
                folder_path: None,
                recursive: false,
                search: "".into(),
                date_presets: vec![],
                date_axis: "taken".into(),
                media_types: vec![],
                extensions: vec![],
                size_buckets: vec![],
                favorites_only: true,
                sort_field: "name".into(),
                sort_dir: "asc".into(),
            },
        )
        .unwrap();
        assert_eq!(pc_fav.subfolders.len(), 1);
        assert_eq!(pc_fav.subfolders[0].name, "Alpha");

        drop(conn);
        cleanup_db(&db_path);
    }

    #[test]
    fn test_favorite_folders_and_has_children() {
        let db_path = temp_db_path("fav_folders");
        init_db(&db_path).unwrap();
        let mut conn = open_connection(&db_path).unwrap();

        let tmp_root = std::env::temp_dir().join(format!(
            "gallery_pc_fav_test_{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let with_sub = tmp_root.join("WithSub");
        let child_sub = with_sub.join("ChildA");
        let no_sub = tmp_root.join("NoSub");
        std::fs::create_dir_all(&child_sub).unwrap();
        std::fs::create_dir_all(&no_sub).unwrap();

        let f1 = add_watched_folder(&conn, &with_sub.to_string_lossy()).unwrap();
        let f2 = add_watched_folder(&conn, &no_sub.to_string_lossy()).unwrap();
        assert!(f1.has_children);
        assert!(!f2.has_children);

        let img_path = normalize_path(&child_sub.join("pic.jpg"));
        let parent_dir = normalize_path(&child_sub);
        let parent_key = normalize_path_key(&parent_dir);
        conn.execute(
            "INSERT INTO media_items (id, root_folder_id, path, parent_dir, parent_dir_key, name, ext, media_type, size, created_at, modified_at, taken_at, metadata_scanned)
             VALUES (?1, ?2, ?3, ?4, ?5, 'pic.jpg', 'jpg', 'image', 1024, 100, 100, 100, 1)",
            params!["m1", f1.id, img_path, parent_dir, parent_key],
        )
        .unwrap();

        // Favorite both the child subfolder and the image
        set_favorites(&mut conn, &[parent_dir.clone(), img_path.clone()], true).unwrap();

        let fav_res = query_media(
            &conn,
            &MediaQuery {
                view: "favorites".into(),
                folder_path: None,
                recursive: false,
                search: "".into(),
                date_presets: vec![],
                date_axis: "taken".into(),
                media_types: vec![],
                extensions: vec![],
                size_buckets: vec![],
                favorites_only: false,
                sort_field: "name".into(),
                sort_dir: "asc".into(),
            },
        )
        .unwrap();

        assert_eq!(fav_res.subfolders.len(), 1);
        assert_eq!(fav_res.subfolders[0].name, "ChildA");
        assert!(fav_res.subfolders[0].is_favorite);
        assert_eq!(fav_res.subfolders[0].item_count, 1);
        assert_eq!(fav_res.items.len(), 1);
        assert_eq!(fav_res.items[0].name, "pic.jpg");

        drop(conn);
        cleanup_db(&db_path);
        let _ = std::fs::remove_dir_all(&tmp_root);
    }

    #[test]
    fn test_folder_archives_listing_and_sort() {
        let db_path = temp_db_path("archives");
        init_db(&db_path).unwrap();
        let conn = open_connection(&db_path).unwrap();

        let tmp_dir = std::env::temp_dir().join(format!(
            "gallery_pc_zip_test_{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&tmp_dir).unwrap();
        std::fs::write(tmp_dir.join("bundle_b.zip"), vec![0u8; 500]).unwrap();
        std::fs::write(tmp_dir.join("bundle_a.7z"), vec![0u8; 1200]).unwrap();
        std::fs::write(tmp_dir.join("notes.txt"), b"ignore").unwrap();

        let res = query_media(
            &conn,
            &MediaQuery {
                view: "folder".into(),
                folder_path: Some(tmp_dir.to_string_lossy().into_owned()),
                recursive: false,
                search: "".into(),
                date_presets: vec![],
                date_axis: "modified".into(),
                media_types: vec![],
                extensions: vec![],
                size_buckets: vec![],
                favorites_only: false,
                sort_field: "size".into(),
                sort_dir: "desc".into(),
            },
        )
        .unwrap();

        let names: Vec<_> = res.archives.iter().map(|a| a.name.as_str()).collect();
        assert_eq!(names, vec!["bundle_a.7z", "bundle_b.zip"]);

        drop(conn);
        cleanup_db(&db_path);
        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn test_perf_25k_items_and_100_subfolders() {
        let db_path = temp_db_path("perf_25k");
        init_db(&db_path).unwrap();
        let mut conn = open_connection(&db_path).unwrap();

        let tmp_root = std::env::temp_dir().join(format!(
            "gallery_pc_perf_25k_{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&tmp_root).unwrap();
        for s in 0..100 {
            std::fs::create_dir_all(tmp_root.join(format!("sub_{s:03}"))).unwrap();
        }

        let wf = add_watched_folder(&conn, &tmp_root.to_string_lossy()).unwrap();
        let root_str = normalize_path(&tmp_root);

        {
            let tx = conn.transaction().unwrap();
            let mut stmt = tx
                .prepare(
                    "INSERT INTO media_items (id, root_folder_id, path, parent_dir, parent_dir_key, name, ext, media_type, size, created_at, modified_at, taken_at, width, height, duration_ms, metadata_scanned)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'jpg', 'image', 1048576, ?7, ?7, ?7, 1920, 1080, NULL, 1)",
                )
                .unwrap();

            for i in 0..25_000usize {
                let s = i % 100;
                let sub_dir = format!("{root_str}\\sub_{s:03}");
                let sub_key = sub_dir.to_lowercase();
                let name = format!("img_{i:05}.jpg");
                let file_path = format!("{sub_dir}\\{name}");
                let ts = 1_700_000_000i64 + (i as i64) * 60;
                stmt.execute(params![
                    format!("id-{i}"),
                    wf.id,
                    file_path,
                    sub_dir,
                    sub_key,
                    name,
                    ts
                ])
                .unwrap();
            }
            drop(stmt);
            tx.commit().unwrap();
        }

        let t0 = std::time::Instant::now();
        let children = list_folder_children(&conn, &root_str).unwrap();
        let children_ms = t0.elapsed().as_millis();
        assert_eq!(children.len(), 100);
        assert_eq!(children[0].item_count, 250);

        let t1 = std::time::Instant::now();
        let all_res = query_media(
            &conn,
            &MediaQuery {
                view: "all".into(),
                folder_path: None,
                recursive: false,
                search: "".into(),
                date_presets: vec![],
                date_axis: "modified".into(),
                media_types: vec![],
                extensions: vec![],
                size_buckets: vec![],
                favorites_only: false,
                sort_field: "date_modified".into(),
                sort_dir: "desc".into(),
            },
        )
        .unwrap();
        let all_ms = t1.elapsed().as_millis();
        assert_eq!(all_res.total_count, 25_000);

        let t2 = std::time::Instant::now();
        let folder_res = query_media(
            &conn,
            &MediaQuery {
                view: "folder".into(),
                folder_path: Some(root_str.clone()),
                recursive: false,
                search: "".into(),
                date_presets: vec![],
                date_axis: "modified".into(),
                media_types: vec![],
                extensions: vec![],
                size_buckets: vec![],
                favorites_only: false,
                sort_field: "date_modified".into(),
                sort_dir: "desc".into(),
            },
        )
        .unwrap();
        let folder_ms = t2.elapsed().as_millis();
        assert_eq!(folder_res.subfolders.len(), 100);

        eprintln!(
            "[PERF 25k] list_folder_children(100 subs): {children_ms}ms | query_media(all 25k): {all_ms}ms | query_media(folder 100 subs): {folder_ms}ms"
        );
        assert!(
            children_ms < 5000 && all_ms < 5000 && folder_ms < 5000,
            "25k query unexpectedly slow: children={children_ms}ms all={all_ms}ms folder={folder_ms}ms"
        );

        drop(conn);
        cleanup_db(&db_path);
        let _ = std::fs::remove_dir_all(&tmp_root);
    }

    #[test]
    fn test_parent_dir_index_and_real_files_folder_open() {
        let db_path = temp_db_path("idx_real_files");
        init_db(&db_path).unwrap();
        let mut conn = open_connection(&db_path).unwrap();

        let (start, end) = prefix_range_bounds("d:\\photos");
        assert_eq!(start, "d:\\photos\\");
        assert_eq!(end, "d:\\photos]");
        let (root_start, root_end) = prefix_range_bounds("c:\\");
        assert_eq!(root_start, "c:\\");
        assert_eq!(root_end, "c:]");

        let mut plan_stmt = conn
            .prepare(
                "EXPLAIN QUERY PLAN SELECT id FROM media_items WHERE parent_dir_key >= ?1 AND parent_dir_key < ?2",
            )
            .unwrap();
        let plan_rows: Vec<String> = plan_stmt
            .query_map(params![start, end], |r| r.get::<_, String>(3))
            .unwrap()
            .flatten()
            .collect();
        let plan_joined = plan_rows.join(" | ");
        eprintln!("[QUERY PLAN] {plan_joined}");
        assert!(
            plan_joined.contains("idx_media_parent_dir_key"),
            "Expected SQLite to use idx_media_parent_dir_key, got: {plan_joined}"
        );
        drop(plan_stmt);

        let tmp_root = std::env::temp_dir().join(format!(
            "gallery_pc_real_open_{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&tmp_root).unwrap();
        for s in 0..50 {
            std::fs::create_dir_all(tmp_root.join(format!("sub_{s:02}"))).unwrap();
        }
        std::fs::write(tmp_root.join("pack1.zip"), vec![0u8; 64]).unwrap();
        std::fs::write(tmp_root.join("pack2.7z"), vec![0u8; 128]).unwrap();
        for i in 0..2000 {
            std::fs::write(tmp_root.join(format!("img_{i:04}.jpg")), b"").unwrap();
        }

        let wf = add_watched_folder(&conn, &tmp_root.to_string_lossy()).unwrap();
        let root_str = normalize_path(&tmp_root);
        let root_key = normalize_path_key(&root_str);
        {
            let tx = conn.transaction().unwrap();
            let mut stmt = tx
                .prepare("INSERT INTO media_items (id, root_folder_id, path, parent_dir, parent_dir_key, name, ext, media_type, size, created_at, modified_at, taken_at, width, height, duration_ms, metadata_scanned) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'jpg', 'image', 100, 1000, 1000, 1000, 100, 100, NULL, 1)")
                .unwrap();
            for i in 0..2000 {
                let name = format!("img_{i:04}.jpg");
                let fp = format!("{root_str}\\{name}");
                stmt.execute(params![format!("r-{i}"), wf.id, fp, root_str, root_key, name])
                    .unwrap();
            }
            drop(stmt);
            tx.commit().unwrap();
        }

        let t0 = std::time::Instant::now();
        let res = query_media(
            &conn,
            &MediaQuery {
                view: "folder".into(),
                folder_path: Some(root_str),
                recursive: false,
                search: "".into(),
                date_presets: vec![],
                date_axis: "modified".into(),
                media_types: vec![],
                extensions: vec![],
                size_buckets: vec![],
                favorites_only: false,
                sort_field: "date_modified".into(),
                sort_dir: "desc".into(),
            },
        )
        .unwrap();
        let elapsed = t0.elapsed().as_millis();
        eprintln!("[PERF real folder open (2000 files + 50 subs + 2 zips)] {elapsed}ms");
        assert_eq!(res.items.len(), 2000);
        assert_eq!(res.subfolders.len(), 50);
        assert_eq!(res.archives.len(), 2);

        drop(conn);
        cleanup_db(&db_path);
        let _ = std::fs::remove_dir_all(&tmp_root);
    }

    #[test]
    fn test_query_temp_folder_without_db_mutation() {
        let db_path = temp_db_path("temp_folder_no_db");
        init_db(&db_path).unwrap();
        let conn = open_connection(&db_path).unwrap();

        let tmp_root = std::env::temp_dir().join(format!(
            "gallery_pc_temp_browse_{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let sub = tmp_root.join("Trip");
        std::fs::create_dir_all(&sub).unwrap();
        std::fs::write(tmp_root.join("cover.jpg"), vec![0xFF, 0xD8, 0xFF]).unwrap();
        std::fs::write(sub.join("inside.png"), vec![0x89, 0x50, 0x4E, 0x47]).unwrap();
        std::fs::write(tmp_root.join("archive.zip"), vec![0u8; 32]).unwrap();

        let res = query_temp_folder(&MediaQuery {
            view: "folder".into(),
            folder_path: Some(normalize_path(&tmp_root)),
            recursive: false,
            search: "".into(),
            date_presets: vec![],
            date_axis: "modified".into(),
            media_types: vec![],
            extensions: vec![],
            size_buckets: vec![],
            favorites_only: false,
            sort_field: "name".into(),
            sort_dir: "asc".into(),
        })
        .unwrap();

        assert_eq!(res.items.len(), 1);
        assert_eq!(res.items[0].name, "cover.jpg");
        assert_eq!(res.subfolders.len(), 1);
        assert_eq!(res.subfolders[0].name, "Trip");
        assert_eq!(res.subfolders[0].item_count, 1);
        assert!(res.subfolders[0].cover_path.is_some());
        assert_eq!(res.archives.len(), 1);
        assert_eq!(res.archives[0].name, "archive.zip");
        assert!(list_watched_folders(&conn).unwrap().is_empty());

        drop(conn);
        cleanup_db(&db_path);
        let _ = std::fs::remove_dir_all(&tmp_root);
    }

    #[test]
    fn test_update_path_after_folder_rename_preserves_nested_favorites_and_media() {
        let db_path = temp_db_path("folder_rename_favs");
        init_db(&db_path).unwrap();
        let mut conn = open_connection(&db_path).unwrap();

        conn.execute(
            "INSERT INTO watched_folders (id, path, name, added_at) VALUES ('f1', 'D:\\Photos', 'Photos', 1000)",
            [],
        )
        .unwrap();

        let rows = [
            ("1", "D:\\Photos\\Trip\\a.jpg", "D:\\Photos\\Trip", "d:\\photos\\trip", "a.jpg", "jpg", "image", 100i64, 20i64),
            ("2", "D:\\Photos\\Trip\\Day1\\b.mp4", "D:\\Photos\\Trip\\Day1", "d:\\photos\\trip\\day1", "b.mp4", "mp4", "video", 200i64, 21i64),
            ("3", "D:\\Photos\\Trip2\\c.jpg", "D:\\Photos\\Trip2", "d:\\photos\\trip2", "c.jpg", "jpg", "image", 300i64, 22i64),
        ];
        for (id, path, pdir, pkey, name, ext, mt, size, mtime) in rows {
            conn.execute(
                "INSERT INTO media_items (id, root_folder_id, path, parent_dir, parent_dir_key, name, ext, media_type, size, created_at, modified_at, metadata_scanned)
                 VALUES (?1, 'f1', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9, 1)",
                params![id, path, pdir, pkey, name, ext, mt, size, mtime],
            )
            .unwrap();
        }
        set_favorites(
            &mut conn,
            &[
                "D:\\Photos\\Trip".into(),
                "D:\\Photos\\Trip\\a.jpg".into(),
                "D:\\Photos\\Trip\\Day1\\b.mp4".into(),
                "D:\\Photos\\Trip2\\c.jpg".into(),
            ],
            true,
        )
        .unwrap();

        update_path_after_rename(&mut conn, "D:\\Photos\\Trip", "D:\\Photos\\Japan").unwrap();

        let fav_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM favorites", [], |r| r.get(0))
            .unwrap();
        assert_eq!(fav_count, 4);

        let exists_new_folder: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM favorites WHERE path = 'd:\\photos\\japan'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        let exists_new_a: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM favorites WHERE path = 'd:\\photos\\japan\\a.jpg'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        let exists_new_b: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM favorites WHERE path = 'd:\\photos\\japan\\day1\\b.mp4'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        let exists_untouched_c: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM favorites WHERE path = 'd:\\photos\\trip2\\c.jpg'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(exists_new_folder, 1);
        assert_eq!(exists_new_a, 1);
        assert_eq!(exists_new_b, 1);
        assert_eq!(exists_untouched_c, 1);

        let updated_b_path: String = conn
            .query_row("SELECT path FROM media_items WHERE id = '2'", [], |r| {
                r.get(0)
            })
            .unwrap();
        let updated_b_parent: String = conn
            .query_row(
                "SELECT parent_dir FROM media_items WHERE id = '2'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(updated_b_path, "D:\\Photos\\Japan\\Day1\\b.mp4");
        assert_eq!(updated_b_parent, "D:\\Photos\\Japan\\Day1");

        drop(conn);
        cleanup_db(&db_path);
    }

    #[test]
    fn test_remove_paths_from_index_files_and_subfolders() {
        let db_path = temp_db_path("remove_paths_idx");
        init_db(&db_path).unwrap();
        let mut conn = open_connection(&db_path).unwrap();

        conn.execute(
            "INSERT INTO watched_folders (id, path, name, added_at) VALUES ('f1', 'D:\\Photos', 'Photos', 1000)",
            [],
        )
        .unwrap();

        let rows = [
            ("1", "D:\\Photos\\CutMe.jpg", "D:\\Photos", "d:\\photos", "CutMe.jpg", "jpg", "image"),
            ("2", "D:\\Photos\\Keep.jpg", "D:\\Photos", "d:\\photos", "Keep.jpg", "jpg", "image"),
            ("3", "D:\\Photos\\Album\\InSub.png", "D:\\Photos\\Album", "d:\\photos\\album", "InSub.png", "png", "image"),
            ("4", "D:\\Photos\\Album\\Deep\\More.mp4", "D:\\Photos\\Album\\Deep", "d:\\photos\\album\\deep", "More.mp4", "mp4", "video"),
            ("5", "D:\\Photos\\Album2\\Sibling.jpg", "D:\\Photos\\Album2", "d:\\photos\\album2", "Sibling.jpg", "jpg", "image"),
        ];
        for (id, path, pdir, pkey, name, ext, mt) in rows {
            conn.execute(
                "INSERT INTO media_items (id, root_folder_id, path, parent_dir, parent_dir_key, name, ext, media_type, size, created_at, modified_at, metadata_scanned)
                 VALUES (?1, 'f1', ?2, ?3, ?4, ?5, ?6, ?7, 100, 1000, 1000, 1)",
                params![id, path, pdir, pkey, name, ext, mt],
            )
            .unwrap();
        }
        set_favorites(&mut conn, &["D:\\Photos\\CutMe.jpg".into()], true).unwrap();

        let removed = remove_paths_from_index(
            &mut conn,
            &[
                "d:\\photos\\cutme.jpg".into(),
                "D:\\Photos\\Album".into(),
            ],
        )
        .unwrap();
        assert_eq!(removed, 3);

        let mut remaining_ids = Vec::new();
        {
            let mut stmt = conn
                .prepare("SELECT id FROM media_items ORDER BY id ASC")
                .unwrap();
            let iter = stmt.query_map([], |r| r.get::<_, String>(0)).unwrap();
            for id in iter {
                remaining_ids.push(id.unwrap());
            }
        }
        assert_eq!(remaining_ids, vec!["2".to_string(), "5".to_string()]);

        let fav_kept: i64 = conn
            .query_row("SELECT COUNT(*) FROM favorites", [], |r| r.get(0))
            .unwrap();
        assert_eq!(fav_kept, 1);

        drop(conn);
        cleanup_db(&db_path);
    }
}
