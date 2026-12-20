use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::Path;
use tauri::{AppHandle, Emitter, State};

use crate::db::{
    self, is_subpath_or_equal, MediaQuery, MediaQueryResult, SubfolderNode, WatchedFolder,
};
use crate::file_ops;
use crate::scanner::{self, ScanSummary};
use crate::thumbnails::ClearCacheResult;
use crate::win32;
use crate::AppState;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub app_version: String,
    pub db_path: String,
    pub thumb_cache_dir: String,
    pub os: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PasteResult {
    pub pasted_paths: Vec<String>,
    pub is_cut: bool,
}

fn rescan_affected_roots_by_path(
    db_path: &Path,
    app: &AppHandle,
    paths: &[String],
) -> Result<(), String> {
    let folders = {
        let conn = db::open_connection(db_path).map_err(|e| e.to_string())?;
        db::list_watched_folders(&conn).map_err(|e| e.to_string())?
    };

    let mut affected = HashSet::new();
    for p in paths {
        for f in &folders {
            if is_subpath_or_equal(p, &f.path) {
                affected.insert(f.id.clone());
            }
        }
    }

    let mut did_index = false;
    for f in folders {
        if affected.contains(&f.id) {
            scanner::fast_index_folder(db_path, &f.id, Path::new(&f.path))?;
            did_index = true;
        }
    }
    if did_index {
        scanner::trigger_background_enrichment(db_path.to_path_buf(), Some(app.clone()));
    }
    Ok(())
}

#[tauri::command]
pub fn get_app_info(state: State<'_, AppState>) -> Result<AppInfo, String> {
    Ok(AppInfo {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        db_path: state.db_path.to_string_lossy().into_owned(),
        thumb_cache_dir: state.thumb_cache_dir.to_string_lossy().into_owned(),
        os: std::env::consts::OS.to_string(),
    })
}

#[tauri::command]
pub fn clear_thumbnail_cache(state: State<'_, AppState>) -> Result<ClearCacheResult, String> {
    state.thumbnail_service.clear_cache()
}

#[tauri::command]
pub async fn list_watched_folders(
    state: State<'_, AppState>,
) -> Result<Vec<WatchedFolder>, String> {
    let db_path = state.db_path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db::open_connection(&db_path).map_err(|e| e.to_string())?;
        db::list_watched_folders(&conn).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn add_watched_folders(
    paths: Vec<String>,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<Vec<WatchedFolder>, String> {
    let db_path = state.db_path.clone();
    let mut added = Vec::new();
    {
        let conn = db::open_connection(&db_path).map_err(|e| e.to_string())?;
        for raw in paths {
            let folder = db::add_watched_folder(&conn, &raw).map_err(|e| e.to_string())?;
            added.push(folder);
        }
    }

    let db_clone = db_path.clone();
    let to_scan = added.clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        for f in to_scan {
            scanner::fast_index_folder(&db_clone, &f.id, Path::new(&f.path))?;
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())??;

    let all_folders = {
        let conn = db::open_connection(&db_path).map_err(|e| e.to_string())?;
        db::list_watched_folders(&conn).map_err(|e| e.to_string())?
    };
    state.watcher.sync_watched_paths(&all_folders);
    let _ = app.emit("library-updated", ());
    scanner::trigger_background_enrichment(db_path, Some(app));
    Ok(all_folders)
}

#[tauri::command]
pub fn remove_watched_folder(
    id: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<Vec<WatchedFolder>, String> {
    let conn = db::open_connection(&state.db_path).map_err(|e| e.to_string())?;
    db::remove_watched_folder(&conn, &id).map_err(|e| e.to_string())?;
    let all_folders = db::list_watched_folders(&conn).map_err(|e| e.to_string())?;
    state.watcher.sync_watched_paths(&all_folders);
    let _ = app.emit("library-updated", ());
    Ok(all_folders)
}

#[tauri::command]
pub async fn reorder_watched_folders(
    ordered_paths: Vec<String>,
    state: State<'_, AppState>,
) -> Result<Vec<WatchedFolder>, String> {
    let db_path = state.db_path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut conn = db::open_connection(&db_path).map_err(|e| e.to_string())?;
        db::reorder_watched_folders(&mut conn, &ordered_paths).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn rescan_folders(
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<Vec<ScanSummary>, String> {
    let db_path = state.db_path.clone();
    let db_clone = db_path.clone();
    let summaries =
        tauri::async_runtime::spawn_blocking(move || scanner::fast_index_all_folders(&db_clone))
            .await
            .map_err(|e| e.to_string())??;
    let _ = app.emit("library-updated", ());
    scanner::trigger_background_enrichment(db_path, Some(app));
    Ok(summaries)
}

#[tauri::command]
pub async fn list_folder_children(
    folder_path: String,
    state: State<'_, AppState>,
) -> Result<Vec<SubfolderNode>, String> {
    let db_path = state.db_path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db::open_connection(&db_path).map_err(|e| e.to_string())?;
        db::list_folder_children(&conn, &folder_path).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn query_media(
    query: MediaQuery,
    state: State<'_, AppState>,
) -> Result<MediaQueryResult, String> {
    let db_path = state.db_path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db::open_connection(&db_path).map_err(|e| e.to_string())?;
        db::query_media(&conn, &query).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn toggle_favorite(
    paths: Vec<String>,
    is_favorite: bool,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<(), String> {
    let db_path = state.db_path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut conn = db::open_connection(&db_path).map_err(|e| e.to_string())?;
        db::set_favorites(&mut conn, &paths, is_favorite).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())??;
    let _ = app.emit("library-updated", ());
    Ok(())
}

#[tauri::command]
pub fn clipboard_copy(paths: Vec<String>) -> Result<(), String> {
    win32::clipboard_set_files(&paths, false)
}

#[tauri::command]
pub fn clipboard_cut(paths: Vec<String>) -> Result<(), String> {
    win32::clipboard_set_files(&paths, true)
}

#[tauri::command]
pub fn clipboard_has_files() -> bool {
    win32::clipboard_has_files()
}

#[tauri::command]
pub async fn clipboard_check_paste_conflicts(
    target_dir: String,
) -> Result<Vec<file_ops::ConflictEntry>, String> {
    let (src_paths, is_cut) = win32::clipboard_get_files()?;
    if src_paths.is_empty() {
        return Ok(Vec::new());
    }
    tauri::async_runtime::spawn_blocking(move || {
        file_ops::detect_conflicts(&src_paths, Path::new(&target_dir), is_cut)
    })
    .await
    .map_err(|e| e.to_string())
}

fn is_replace_resolution(
    resolutions: Option<&HashMap<String, String>>,
    src: &str,
) -> bool {
    let norm = db::normalize_path(Path::new(src));
    resolutions
        .and_then(|map| {
            map.get(&norm.to_lowercase())
                .or_else(|| map.get(&norm))
                .or_else(|| map.get(src))
        })
        .is_some_and(|v| v.trim().eq_ignore_ascii_case("replace"))
}

fn push_transfer_undo(
    state: &State<'_, AppState>,
    moved_pairs: &[(String, String)],
    is_move: bool,
    resolutions: Option<&HashMap<String, String>>,
) {
    let undoable: Vec<(String, String)> = moved_pairs
        .iter()
        .filter(|(src, dst)| {
            !is_replace_resolution(resolutions, src) && (!is_move || !src.eq_ignore_ascii_case(dst))
        })
        .map(|(src, dst)| {
            (
                db::normalize_path(Path::new(src)),
                db::normalize_path(Path::new(dst)),
            )
        })
        .collect();
    if undoable.is_empty() {
        return;
    }
    if let Ok(mut mgr) = state.undo_manager.lock() {
        if is_move {
            mgr.push(file_ops::undo::UndoEntry::Move { pairs: undoable });
        } else {
            mgr.push(file_ops::undo::UndoEntry::Copy {
                created_paths: undoable.into_iter().map(|(_, dst)| dst).collect(),
                trashed_after_ts: None,
            });
        }
    }
}

#[tauri::command]
pub async fn clipboard_paste(
    target_dir: String,
    resolutions: Option<HashMap<String, String>>,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<PasteResult, String> {
    let db_path = state.db_path.clone();
    let app_clone = app.clone();
    let res_for_work = resolutions.clone();
    let (res, moved_pairs) = tauri::async_runtime::spawn_blocking(
        move || -> Result<(PasteResult, Vec<(String, String)>), String> {
            let (src_paths, is_cut) = win32::clipboard_get_files()?;
            if src_paths.is_empty() {
                return Err("Clipboard does not contain files".to_string());
            }

            let moved_pairs = file_ops::copy_or_move_items_with_pairs(
                &src_paths,
                Path::new(&target_dir),
                is_cut,
                res_for_work.as_ref(),
            )?;
            if is_cut && !moved_pairs.is_empty() {
                if let Ok(mut conn) = db::open_connection(&db_path) {
                    for (src, dst) in &moved_pairs {
                        if !src.eq_ignore_ascii_case(dst) {
                            let _ = db::update_path_after_rename(&mut conn, src, dst);
                        }
                    }
                }
            }
            let pasted_paths: Vec<String> = moved_pairs.iter().map(|(_, dst)| dst.clone()).collect();
            if is_cut && !pasted_paths.is_empty() {
                // Clear Cut effect by replacing clipboard with Copy of pasted files
                let _ = win32::clipboard_set_files(&pasted_paths, false);
            }

            let mut affected = src_paths;
            affected.push(target_dir);
            rescan_affected_roots_by_path(&db_path, &app_clone, &affected)?;

            Ok((
                PasteResult {
                    pasted_paths,
                    is_cut,
                },
                moved_pairs,
            ))
        },
    )
    .await
    .map_err(|e| e.to_string())??;

    push_transfer_undo(&state, &moved_pairs, res.is_cut, resolutions.as_ref());
    let _ = app.emit("library-updated", ());
    Ok(res)
}

#[tauri::command]
pub async fn file_create_folder(
    parent_dir: String,
    name: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<String, String> {
    let created = tauri::async_runtime::spawn_blocking(move || {
        file_ops::create_subfolder(Path::new(&parent_dir), &name)
    })
    .await
    .map_err(|e| e.to_string())??;
    if let Ok(mut mgr) = state.undo_manager.lock() {
        mgr.push(file_ops::undo::UndoEntry::CreateFolder {
            path: db::normalize_path(Path::new(&created)),
            trashed_after_ts: None,
        });
    }
    let _ = app.emit("library-updated", ());
    Ok(created)
}

#[tauri::command]
pub async fn file_rename(
    old_path: String,
    new_name: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<String, String> {
    let db_path = state.db_path.clone();
    let old_for_work = old_path.clone();
    let new_path = tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let new_path = file_ops::rename_item(Path::new(&old_for_work), &new_name)?;
        let mut conn = db::open_connection(&db_path).map_err(|e| e.to_string())?;
        db::update_path_after_rename(&mut conn, &old_for_work, &new_path)
            .map_err(|e| e.to_string())?;
        Ok(new_path)
    })
    .await
    .map_err(|e| e.to_string())??;

    let old_norm = db::normalize_path(Path::new(&old_path));
    let new_norm = db::normalize_path(Path::new(&new_path));
    if !old_norm.eq(&new_norm) {
        if let Ok(mut mgr) = state.undo_manager.lock() {
            mgr.push(file_ops::undo::UndoEntry::Rename {
                pairs: vec![(old_norm, new_norm)],
            });
        }
    }

    let db_path = state.db_path.clone();
    let app_clone = app.clone();
    let affected = vec![old_path, new_path.clone()];
    tauri::async_runtime::spawn_blocking(move || {
        rescan_affected_roots_by_path(&db_path, &app_clone, &affected)
    })
    .await
    .map_err(|e| e.to_string())??;

    let _ = app.emit("library-updated", ());
    Ok(new_path)
}

#[tauri::command]
pub async fn file_rename_batch(
    paths: Vec<String>,
    base_name: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<Vec<(String, String)>, String> {
    let db_path = state.db_path.clone();
    let app_clone = app.clone();
    let pairs = tauri::async_runtime::spawn_blocking(move || -> Result<Vec<(String, String)>, String> {
        let pairs = file_ops::rename_batch(&paths, &base_name)?;
        if let Ok(mut conn) = db::open_connection(&db_path) {
            for (old_p, new_p) in &pairs {
                if !old_p.eq(new_p) {
                    let _ = db::update_path_after_rename(&mut conn, old_p, new_p);
                }
            }
        }
        let mut affected = Vec::with_capacity(pairs.len() * 2);
        for (old_p, new_p) in &pairs {
            affected.push(old_p.clone());
            affected.push(new_p.clone());
        }
        rescan_affected_roots_by_path(&db_path, &app_clone, &affected)?;
        Ok(pairs)
    })
    .await
    .map_err(|e| e.to_string())??;

    if !pairs.is_empty() {
        if let Ok(mut mgr) = state.undo_manager.lock() {
            mgr.push(file_ops::undo::UndoEntry::Rename {
                pairs: pairs.clone(),
            });
        }
    }

    let _ = app.emit("library-updated", ());
    Ok(pairs)
}

#[tauri::command]
pub async fn file_delete(
    paths: Vec<String>,
    permanent: bool,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<usize, String> {
    let db_path = state.db_path.clone();
    let app_clone = app.clone();
    let before_ts = db::now_unix_secs().saturating_sub(2);
    let deleted_paths = tauri::async_runtime::spawn_blocking(move || -> Result<Vec<String>, String> {
        let deleted = file_ops::delete_items_returning_existing(&paths, permanent)?;
        rescan_affected_roots_by_path(&db_path, &app_clone, &paths)?;
        Ok(deleted)
    })
    .await
    .map_err(|e| e.to_string())??;

    if !permanent && !deleted_paths.is_empty() {
        if let Ok(mut mgr) = state.undo_manager.lock() {
            mgr.push(file_ops::undo::UndoEntry::RecycleDelete {
                paths: deleted_paths.clone(),
                deleted_after_ts: before_ts,
            });
        }
    }

    let _ = app.emit("library-updated", ());
    Ok(deleted_paths.len())
}

#[tauri::command]
pub fn get_undo_state(state: State<'_, AppState>) -> file_ops::undo::UndoState {
    state
        .undo_manager
        .lock()
        .map(|m| m.state())
        .unwrap_or(file_ops::undo::UndoState {
            can_undo: false,
            undo_kind: None,
            can_redo: false,
            redo_kind: None,
        })
}

#[tauri::command]
pub async fn undo_last_action(
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<Option<file_ops::undo::UndoRedoOutcome>, String> {
    let Some(mut entry) = state.undo_manager.lock().ok().and_then(|mut m| m.pop_undo()) else {
        return Ok(None);
    };

    let db_path = state.db_path.clone();
    let app_clone = app.clone();
    let exec_res = tauri::async_runtime::spawn_blocking(
        move || -> (file_ops::undo::UndoEntry, Result<file_ops::undo::UndoExecResult, String>) {
            let r = file_ops::undo::apply_undo(&mut entry);
            if let Ok(ref ok) = r {
                if !ok.renamed_pairs.is_empty() {
                    if let Ok(mut conn) = db::open_connection(&db_path) {
                        for (src, dst) in &ok.renamed_pairs {
                            if !src.eq(dst) {
                                let _ = db::update_path_after_rename(&mut conn, src, dst);
                            }
                        }
                    }
                }
                let _ = rescan_affected_roots_by_path(&db_path, &app_clone, &ok.affected_paths);
            }
            (entry, r)
        },
    )
    .await
    .map_err(|e| e.to_string())?;

    let (returned_entry, result) = exec_res;
    match result {
        Ok(ok) => {
            let next_state = state
                .undo_manager
                .lock()
                .map(|mut m| {
                    m.commit_undone(returned_entry);
                    m.state()
                })
                .unwrap_or(file_ops::undo::UndoState {
                    can_undo: false,
                    undo_kind: None,
                    can_redo: false,
                    redo_kind: None,
                });
            let _ = app.emit("library-updated", ());
            Ok(Some(file_ops::undo::UndoRedoOutcome {
                action_kind: ok.action_kind,
                count: ok.count,
                renamed_pairs: ok.renamed_pairs,
                affected_paths: ok.affected_paths,
                state: next_state,
            }))
        }
        Err(err) => {
            if let Ok(mut m) = state.undo_manager.lock() {
                m.restore_undo(returned_entry);
            }
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn redo_last_action(
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<Option<file_ops::undo::UndoRedoOutcome>, String> {
    let Some(mut entry) = state.undo_manager.lock().ok().and_then(|mut m| m.pop_redo()) else {
        return Ok(None);
    };

    let db_path = state.db_path.clone();
    let app_clone = app.clone();
    let exec_res = tauri::async_runtime::spawn_blocking(
        move || -> (file_ops::undo::UndoEntry, Result<file_ops::undo::UndoExecResult, String>) {
            let r = file_ops::undo::apply_redo(&mut entry);
            if let Ok(ref ok) = r {
                if !ok.renamed_pairs.is_empty() {
                    if let Ok(mut conn) = db::open_connection(&db_path) {
                        for (src, dst) in &ok.renamed_pairs {
                            if !src.eq(dst) {
                                let _ = db::update_path_after_rename(&mut conn, src, dst);
                            }
                        }
                    }
                }
                let _ = rescan_affected_roots_by_path(&db_path, &app_clone, &ok.affected_paths);
            }
            (entry, r)
        },
    )
    .await
    .map_err(|e| e.to_string())?;

    let (returned_entry, result) = exec_res;
    match result {
        Ok(ok) => {
            let next_state = state
                .undo_manager
                .lock()
                .map(|mut m| {
                    m.commit_redone(returned_entry);
                    m.state()
                })
                .unwrap_or(file_ops::undo::UndoState {
                    can_undo: false,
                    undo_kind: None,
                    can_redo: false,
                    redo_kind: None,
                });
            let _ = app.emit("library-updated", ());
            Ok(Some(file_ops::undo::UndoRedoOutcome {
                action_kind: ok.action_kind,
                count: ok.count,
                renamed_pairs: ok.renamed_pairs,
                affected_paths: ok.affected_paths,
                state: next_state,
            }))
        }
        Err(err) => {
            if let Ok(mut m) = state.undo_manager.lock() {
                m.restore_redo(returned_entry);
            }
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn file_check_conflicts(
    source_paths: Vec<String>,
    target_dir: String,
    is_move: bool,
) -> Result<Vec<file_ops::ConflictEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        file_ops::detect_conflicts(&source_paths, Path::new(&target_dir), is_move)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn file_move_or_copy(
    source_paths: Vec<String>,
    target_dir: String,
    is_move: bool,
    resolutions: Option<HashMap<String, String>>,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<Vec<String>, String> {
    let db_path = state.db_path.clone();
    let app_clone = app.clone();
    let res_for_work = resolutions.clone();
    let (moved, moved_pairs) = tauri::async_runtime::spawn_blocking(
        move || -> Result<(Vec<String>, Vec<(String, String)>), String> {
            let moved_pairs = file_ops::copy_or_move_items_with_pairs(
                &source_paths,
                Path::new(&target_dir),
                is_move,
                res_for_work.as_ref(),
            )?;
            if is_move && !moved_pairs.is_empty() {
                if let Ok(mut conn) = db::open_connection(&db_path) {
                    for (src, dst) in &moved_pairs {
                        if !src.eq_ignore_ascii_case(dst) {
                            let _ = db::update_path_after_rename(&mut conn, src, dst);
                        }
                    }
                }
            }
            let moved: Vec<String> = moved_pairs.iter().map(|(_, dst)| dst.clone()).collect();
            let mut affected = source_paths;
            affected.push(target_dir);
            rescan_affected_roots_by_path(&db_path, &app_clone, &affected)?;
            Ok((moved, moved_pairs))
        },
    )
    .await
    .map_err(|e| e.to_string())??;

    push_transfer_undo(&state, &moved_pairs, is_move, resolutions.as_ref());
    let _ = app.emit("library-updated", ());
    Ok(moved)
}

#[tauri::command]
pub fn win_reveal_in_explorer(path: String) -> Result<(), String> {
    win32::reveal_in_explorer(&path)
}

#[tauri::command]
pub fn win_open_properties(path: String) -> Result<(), String> {
    win32::open_file_properties(&path)
}

#[tauri::command]
pub fn win_open_default_app(path: String) -> Result<(), String> {
    win32::open_with_default_app(&path)
}

#[tauri::command]
pub fn win_set_wallpaper(path: String) -> Result<(), String> {
    win32::set_desktop_wallpaper(&path)
}

#[tauri::command]
pub fn win_print_file(path: String) -> Result<(), String> {
    win32::print_file(&path)
}

#[tauri::command]
pub async fn win_start_file_drag(
    paths: Vec<String>,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<String, String> {
    if paths.is_empty() {
        return Ok("none".to_string());
    }
    let (tx, rx) = std::sync::mpsc::channel::<Result<win32::DragDropOutcome, String>>();
    let drag_paths = paths.clone();
    app.run_on_main_thread(move || {
        let res = win32::start_file_drag(&drag_paths);
        let _ = tx.send(res);
    })
    .map_err(|e| format!("Failed to schedule native drag on UI thread: {e}"))?;

    let outcome = tauri::async_runtime::spawn_blocking(move || {
        rx.recv().unwrap_or_else(|_| {
            Ok(win32::DragDropOutcome {
                dropped: false,
                effect: "none",
            })
        })
    })
    .await
    .map_err(|e| e.to_string())??;

    if outcome.dropped {
        let db_path = state.db_path.clone();
        let app_bg = app.clone();
        let is_move = outcome.effect == "move";
        // shortcut: checks dragged paths up to 3s after drop (capped at 500 tracked paths when effect != "move"); extend or hook shell file ops if slow multi-GB cross-drive moves need longer tracking
        let mut remaining: Vec<String> = if is_move {
            paths
        } else {
            paths.into_iter().take(500).collect()
        };
        let _ = std::thread::Builder::new()
            .name("drag-out-reconcile".to_string())
            .spawn(move || {
                let delays: &[u64] = if is_move {
                    &[0, 250, 500, 750, 1500]
                } else {
                    &[0, 250, 750]
                };
                let mut all_missing: Vec<String> = Vec::new();
                for &delay_ms in delays {
                    if remaining.is_empty() {
                        break;
                    }
                    if delay_ms > 0 {
                        std::thread::sleep(std::time::Duration::from_millis(delay_ms));
                    }
                    let mut newly_missing = Vec::new();
                    let mut still_present = Vec::new();
                    for p in remaining.drain(..) {
                        if !Path::new(&p).exists() {
                            newly_missing.push(p);
                        } else {
                            still_present.push(p);
                        }
                    }
                    remaining = still_present;
                    if !newly_missing.is_empty() {
                        if let Ok(mut conn) = db::open_connection(&db_path) {
                            let _ = db::remove_paths_from_index(&mut conn, &newly_missing);
                        }
                        let _ = app_bg.emit("library-updated", ());
                        all_missing.extend(newly_missing);
                    }
                }
                if !all_missing.is_empty() {
                    let _ = rescan_affected_roots_by_path(&db_path, &app_bg, &all_missing);
                    let _ = app_bg.emit("library-updated", ());
                }
            });
    }

    Ok(outcome.effect.to_string())
}

#[tauri::command]
pub fn take_launch_target(state: State<'_, AppState>) -> Option<crate::LaunchTarget> {
    state
        .launch_target
        .lock()
        .ok()
        .and_then(|mut guard| guard.take())
}

#[tauri::command]
pub async fn query_temp_folder(query: MediaQuery) -> Result<MediaQueryResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        db::query_temp_folder(&query).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn get_viewer_files(window: tauri::WebviewWindow, state: State<'_, AppState>) -> Vec<String> {
    state
        .viewer_batch
        .lock()
        .ok()
        .and_then(|g| g.window_paths.get(window.label()).cloned())
        .unwrap_or_default()
}

#[tauri::command]
pub async fn list_sibling_media(
    file_path: String,
    state: State<'_, AppState>,
) -> Result<Vec<db::MediaItem>, String> {
    let db_path = state.db_path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        scanner::list_sibling_media_items(&db_path, Path::new(&file_path))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn list_specific_media(
    file_paths: Vec<String>,
    state: State<'_, AppState>,
) -> Result<Vec<db::MediaItem>, String> {
    let db_path = state.db_path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        scanner::list_specific_media_items(&db_path, &file_paths)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn exit_app(app: AppHandle) {
    app.exit(0);
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DefaultAppStatus {
    pub registered: bool,
    pub is_dev_build: bool,
    pub exe_path: String,
}

#[tauri::command]
pub fn win_get_default_app_status() -> DefaultAppStatus {
    let exe_path = std::env::current_exe()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default();
    DefaultAppStatus {
        registered: win32::is_default_app_registered(),
        is_dev_build: cfg!(debug_assertions),
        exe_path,
    }
}

#[tauri::command]
pub fn win_register_default_app() -> Result<(), String> {
    win32::register_default_app_and_open_settings()
}

#[tauri::command]
pub fn filter_existing_dirs(paths: Vec<String>) -> Vec<String> {
    paths
        .into_iter()
        .filter_map(|raw| {
            let p = Path::new(&raw);
            if p.is_dir() {
                let canonical = std::fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
                Some(db::normalize_path(&canonical))
            } else {
                None
            }
        })
        .collect()
}

#[tauri::command]
pub async fn file_save_bytes_to_folder(
    target_dir: String,
    file_name: String,
    bytes: Vec<u8>,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<file_ops::WebSaveResult, String> {
    let db_path = state.db_path.clone();
    let app_clone = app.clone();
    let res = tauri::async_runtime::spawn_blocking(
        move || -> Result<file_ops::WebSaveResult, String> {
            let result =
                file_ops::save_bytes_to_folder(Path::new(&target_dir), &file_name, &bytes)?;
            if let file_ops::WebSaveResult::Saved { ref path } = result {
                rescan_affected_roots_by_path(&db_path, &app_clone, &[path.clone(), target_dir])?;
            }
            Ok(result)
        },
    )
    .await
    .map_err(|e| e.to_string())??;
    if matches!(res, file_ops::WebSaveResult::Saved { .. }) {
        let _ = app.emit("library-updated", ());
    }
    Ok(res)
}

#[tauri::command]
pub async fn file_download_url_to_folder(
    target_dir: String,
    url: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<file_ops::WebSaveResult, String> {
    let db_path = state.db_path.clone();
    let app_clone = app.clone();
    let res = tauri::async_runtime::spawn_blocking(
        move || -> Result<file_ops::WebSaveResult, String> {
            let result = file_ops::download_url_to_folder(Path::new(&target_dir), &url)?;
            if let file_ops::WebSaveResult::Saved { ref path } = result {
                rescan_affected_roots_by_path(&db_path, &app_clone, &[path.clone(), target_dir])?;
            }
            Ok(result)
        },
    )
    .await
    .map_err(|e| e.to_string())??;
    if matches!(res, file_ops::WebSaveResult::Saved { .. }) {
        let _ = app.emit("library-updated", ());
    }
    Ok(res)
}

#[tauri::command]
pub fn file_cleanup_staged(paths: Vec<String>) {
    file_ops::cleanup_staged_files(&paths);
}

#[tauri::command]
pub async fn file_extract_archives(
    paths: Vec<String>,
    into_subfolder: bool,
    password: Option<String>,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<file_ops::ExtractResult, String> {
    let db_path = state.db_path.clone();
    let app_clone = app.clone();
    let res = tauri::async_runtime::spawn_blocking(
        move || -> Result<file_ops::ExtractResult, String> {
            let result = file_ops::extract_archives_with_password(
                &paths,
                into_subfolder,
                password.as_deref(),
            )?;
            if let file_ops::ExtractResult::Done { ref destinations } = result {
                let mut affected = paths;
                affected.extend(destinations.iter().cloned());
                rescan_affected_roots_by_path(&db_path, &app_clone, &affected)?;
            }
            Ok(result)
        },
    )
    .await
    .map_err(|e| e.to_string())??;

    if matches!(res, file_ops::ExtractResult::Done { .. }) {
        let _ = app.emit("library-updated", ());
    }
    Ok(res)
}

#[tauri::command]
pub async fn file_commit_extract_stage(
    stage_dir: String,
    target_dir: String,
    resolutions: Option<HashMap<String, String>>,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<usize, String> {
    let db_path = state.db_path.clone();
    let app_clone = app.clone();
    let moved = tauri::async_runtime::spawn_blocking(move || -> Result<usize, String> {
        let moved = file_ops::commit_staged_extract(
            Path::new(&stage_dir),
            Path::new(&target_dir),
            resolutions.as_ref(),
        )?;
        rescan_affected_roots_by_path(&db_path, &app_clone, &[target_dir])?;
        Ok(moved)
    })
    .await
    .map_err(|e| e.to_string())??;

    let _ = app.emit("library-updated", ());
    Ok(moved)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoTrimProgress {
    pub percent: f64,
}

#[tauri::command]
pub async fn video_trim(
    source_path: String,
    start_ms: u64,
    end_ms: u64,
    mode: file_ops::video_trim::TrimSaveMode,
    custom_output_path: Option<String>,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<String, String> {
    let db_path = state.db_path.clone();
    let app_for_progress = app.clone();
    let app_for_scan = app.clone();
    let src_clone = source_path.clone();

    let saved = tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let custom_buf = custom_output_path.map(std::path::PathBuf::from);
        let output = file_ops::video_trim::trim_video(
            Path::new(&src_clone),
            start_ms,
            end_ms,
            mode,
            custom_buf.as_deref(),
            move |percent| {
                let _ = app_for_progress.emit(
                    "video-trim-progress",
                    VideoTrimProgress {
                        percent: percent.clamp(0.0, 100.0),
                    },
                );
            },
        )?;
        let saved_norm = db::normalize_path(&output);
        rescan_affected_roots_by_path(&db_path, &app_for_scan, &[saved_norm.clone(), src_clone])?;
        Ok(saved_norm)
    })
    .await
    .map_err(|e| e.to_string())??;

    let _ = app.emit("library-updated", ());
    Ok(saved)
}
