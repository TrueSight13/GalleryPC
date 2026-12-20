pub mod undo;
pub mod video_trim;

use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const WEB_STAGE_PREFIX: &str = "gallerypc_web_stage_";
const EXTRACT_STAGE_PREFIX: &str = ".__gallerypc_extract_";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictEntry {
    pub source_path: String,
    pub source_name: String,
    pub source_size: i64,
    pub source_modified_at: i64,
    pub source_is_dir: bool,
    pub dest_path: String,
    pub dest_size: i64,
    pub dest_modified_at: i64,
    pub dest_is_dir: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum WebSaveResult {
    Saved { path: String },
    Conflict { conflict: ConflictEntry },
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum ExtractResult {
    Done {
        destinations: Vec<String>,
    },
    Conflict {
        stage_dir: String,
        target_dir: String,
        remaining_archives: Vec<String>,
        conflicts: Vec<ConflictEntry>,
    },
}

fn build_conflict_entry(src: &Path, dest: &Path, file_name: String) -> ConflictEntry {
    let (source_size, source_modified_at, source_is_dir) = file_meta_info(src);
    let (dest_size, dest_modified_at, dest_is_dir) = file_meta_info(dest);
    ConflictEntry {
        source_path: crate::db::normalize_path(src),
        source_name: file_name,
        source_size,
        source_modified_at,
        source_is_dir,
        dest_path: crate::db::normalize_path(dest),
        dest_size,
        dest_modified_at,
        dest_is_dir,
    }
}

fn create_web_stage_dir() -> Result<PathBuf, String> {
    let dir = std::env::temp_dir().join(format!("{WEB_STAGE_PREFIX}{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create stage folder: {e}"))?;
    Ok(dir)
}

fn move_file_cross_volume(src: &Path, dst: &Path) -> Result<(), String> {
    if fs::rename(src, dst).is_ok() {
        return Ok(());
    }
    fs::copy(src, dst).map_err(|e| format!("Failed to save downloaded file: {e}"))?;
    let _ = fs::remove_file(src);
    Ok(())
}

/// Removes temporary staging folders created for conflicting web-browser drops or archive extraction.
pub fn cleanup_staged_files(paths: &[String]) {
    let temp_root = crate::db::normalize_path(&std::env::temp_dir());
    for raw in paths {
        let p = Path::new(raw);
        if p.is_dir()
            && p.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.starts_with(EXTRACT_STAGE_PREFIX))
        {
            let _ = fs::remove_dir_all(p);
            continue;
        }
        let Some(stage_dir) = p.parent() else {
            continue;
        };
        let Some(stage_name) = stage_dir.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if stage_name.starts_with(EXTRACT_STAGE_PREFIX) {
            let _ = fs::remove_dir_all(stage_dir);
            continue;
        }
        let Some(stage_parent) = stage_dir.parent() else {
            continue;
        };
        if stage_name.starts_with(WEB_STAGE_PREFIX)
            && crate::db::normalize_path(stage_parent).eq_ignore_ascii_case(&temp_root)
        {
            let _ = fs::remove_dir_all(stage_dir);
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConflictResolution {
    Replace,
    Skip,
    KeepBoth,
}

impl ConflictResolution {
    pub fn from_str(s: &str) -> Self {
        match s.trim().to_ascii_lowercase().as_str() {
            "replace" => Self::Replace,
            "skip" => Self::Skip,
            _ => Self::KeepBoth,
        }
    }
}

fn file_meta_info(p: &Path) -> (i64, i64, bool) {
    let Ok(meta) = fs::metadata(p) else {
        return (0, 0, p.is_dir());
    };
    let is_dir = meta.is_dir();
    let size = if is_dir { 0 } else { meta.len() as i64 };
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    (size, mtime, is_dir)
}

pub fn detect_conflicts(
    source_paths: &[String],
    target_dir: &Path,
    is_move: bool,
) -> Vec<ConflictEntry> {
    if !target_dir.exists() || !target_dir.is_dir() {
        return Vec::new();
    }
    let target_norm = crate::db::normalize_path(target_dir);
    let mut conflicts = Vec::new();

    for raw in source_paths {
        let src = Path::new(raw);
        if !src.exists() {
            continue;
        }
        let Some(file_name) = src.file_name().map(|n| n.to_string_lossy().into_owned()) else {
            continue;
        };
        let src_norm = crate::db::normalize_path(src);
        let dest = target_dir.join(&file_name);
        if !dest.exists() {
            continue;
        }
        let dest_norm = crate::db::normalize_path(&dest);
        // Same exact path: Move is a no-op, Copy duplicates in-place as `name (2).ext` without nagging
        if src_norm.eq_ignore_ascii_case(&dest_norm) {
            continue;
        }
        if is_move {
            if let Some(src_parent) = src.parent() {
                if crate::db::normalize_path(src_parent).eq_ignore_ascii_case(&target_norm) {
                    continue;
                }
            }
        }
        let (source_size, source_modified_at, source_is_dir) = file_meta_info(src);
        let (dest_size, dest_modified_at, dest_is_dir) = file_meta_info(&dest);
        conflicts.push(ConflictEntry {
            source_path: src_norm,
            source_name: file_name,
            source_size,
            source_modified_at,
            source_is_dir,
            dest_path: dest_norm,
            dest_size,
            dest_modified_at,
            dest_is_dir,
        });
    }
    conflicts
}

fn is_reserved_windows_name(name: &str) -> bool {
    let base_stem = name.split('.').next().unwrap_or("").to_ascii_uppercase();
    matches!(
        base_stem.as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    )
}

fn validate_single_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Name cannot be empty".to_string());
    }
    if trimmed == "." || trimmed == ".." || trimmed.ends_with('.') {
        return Err("Invalid filename or trailing dot".to_string());
    }
    let invalid = ['<', '>', ':', '"', '/', '\\', '|', '?', '*'];
    if trimmed.chars().any(|c| invalid.contains(&c) || c.is_control()) {
        return Err("Name contains invalid Windows filename characters".to_string());
    }
    if is_reserved_windows_name(trimmed) {
        return Err("Name uses a reserved Windows device name".to_string());
    }
    Ok(trimmed.to_string())
}

/// Computes a non-colliding destination path (`stem (2).ext`, etc.) if `file_name` already exists.
pub fn unique_dest_path(target_dir: &Path, file_name: &str) -> PathBuf {
    let candidate = target_dir.join(file_name);
    if !candidate.exists() {
        return candidate;
    }

    let path = Path::new(file_name);
    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| file_name.to_string());
    let ext = path
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();

    for idx in 2..=9999 {
        let next = target_dir.join(format!("{stem} ({idx}){ext}"));
        if !next.exists() {
            return next;
        }
    }
    target_dir.join(format!("{stem} (copy){ext}"))
}

pub fn create_subfolder(parent_dir: &Path, name: &str) -> Result<String, String> {
    let clean = validate_single_name(name)?;
    if !parent_dir.exists() || !parent_dir.is_dir() {
        return Err("Parent folder does not exist".to_string());
    }
    let dest = parent_dir.join(&clean);
    if dest.exists() {
        return Err(format!("Folder already exists: {clean}"));
    }
    fs::create_dir(&dest).map_err(|e| format!("Failed to create folder: {e}"))?;
    Ok(dest.to_string_lossy().into_owned())
}

pub fn rename_item(old_path: &Path, new_name: &str) -> Result<String, String> {
    let clean = validate_single_name(new_name)?;
    if !old_path.exists() {
        return Err("Item does not exist".to_string());
    }
    let parent = old_path
        .parent()
        .ok_or_else(|| "Cannot determine parent directory".to_string())?;
    let dest = parent.join(&clean);

    let same_ci = old_path
        .to_string_lossy()
        .eq_ignore_ascii_case(&dest.to_string_lossy());
    if dest.exists() && !same_ci {
        return Err(format!("An item named '{clean}' already exists"));
    }

    fs::rename(old_path, &dest).map_err(|e| format!("Failed to rename: {e}"))?;
    Ok(dest.to_string_lossy().into_owned())
}

pub fn delete_items_returning_existing(
    paths: &[String],
    permanent: bool,
) -> Result<Vec<String>, String> {
    let existing: Vec<String> = paths
        .iter()
        .filter(|p| Path::new(p).exists())
        .map(|p| crate::db::normalize_path(Path::new(p)))
        .collect();
    if existing.is_empty() {
        return Ok(Vec::new());
    }

    if !permanent {
        let refs: Vec<&String> = existing.iter().collect();
        trash::delete_all(&refs).map_err(|e| format!("Recycle Bin delete failed: {e}"))?;
        return Ok(existing);
    }

    for p in &existing {
        let path = Path::new(p);
        if path.is_dir() {
            fs::remove_dir_all(path).map_err(|e| format!("Permanent delete failed: {e}"))?;
        } else {
            fs::remove_file(path).map_err(|e| format!("Permanent delete failed: {e}"))?;
        }
    }
    Ok(existing)
}

pub fn delete_items(paths: &[String], permanent: bool) -> Result<usize, String> {
    delete_items_returning_existing(paths, permanent).map(|deleted| deleted.len())
}

pub fn undo_create_folder(path: &Path) -> Result<bool, String> {
    if !path.exists() {
        return Err("Folder no longer exists".to_string());
    }
    if !path.is_dir() {
        return Err("Path is not a folder".to_string());
    }
    let is_empty = fs::read_dir(path)
        .map_err(|e| format!("Failed to read folder: {e}"))?
        .next()
        .is_none();
    if is_empty {
        fs::remove_dir(path).map_err(|e| format!("Failed to remove empty folder: {e}"))?;
        Ok(false)
    } else {
        trash::delete(path).map_err(|e| format!("Failed to move folder to Recycle Bin: {e}"))?;
        Ok(true)
    }
}

pub fn rename_pairs_two_phase(pairs: &[(String, String)]) -> Result<(), String> {
    use std::collections::HashSet;

    if pairs.is_empty() {
        return Ok(());
    }
    let old_keys: HashSet<String> = pairs
        .iter()
        .map(|(old_p, _)| crate::db::normalize_path(Path::new(old_p)).to_lowercase())
        .collect();
    let mut seen_new_keys: HashSet<String> = HashSet::new();

    for (old_p, new_p) in pairs {
        let old_path = Path::new(old_p);
        let new_path = Path::new(new_p);
        if !old_path.exists() {
            return Err(format!("Source item no longer exists: {old_p}"));
        }
        let new_key = crate::db::normalize_path(new_path).to_lowercase();
        if !seen_new_keys.insert(new_key.clone()) {
            return Err(format!("Duplicate target name: {new_p}"));
        }
        if new_path.exists() && !old_keys.contains(&new_key) {
            let name = new_path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| new_p.clone());
            return Err(format!(
                "Cannot undo/redo: destination already exists ({name})"
            ));
        }
    }

    // Phase 1: move every changing item to a unique sibling temp path to avoid cyclic collisions
    let mut staged: Vec<(PathBuf, PathBuf, PathBuf)> = Vec::with_capacity(pairs.len());
    for (old_p, new_p) in pairs {
        if old_p == new_p {
            continue;
        }
        let old_path = Path::new(old_p);
        let new_path = Path::new(new_p);
        let parent = old_path
            .parent()
            .ok_or_else(|| "Cannot determine parent directory".to_string())?;
        let tmp_path = parent.join(format!(
            ".__gallerypc_ren_{}",
            uuid::Uuid::new_v4().simple()
        ));
        if let Err(e) = fs::rename(old_path, &tmp_path) {
            for (orig, tmp, _) in staged.iter().rev() {
                let _ = fs::rename(tmp, orig);
            }
            return Err(format!("Failed to rename: {e}"));
        }
        staged.push((old_path.to_path_buf(), tmp_path, new_path.to_path_buf()));
    }

    // Phase 2: move each temp path to its final destination
    let mut committed: Vec<(PathBuf, PathBuf)> = Vec::with_capacity(staged.len());
    for (idx, (orig, tmp, target)) in staged.iter().enumerate() {
        if let Err(e) = fs::rename(tmp, target) {
            for (c_orig, c_target) in committed.iter().rev() {
                let _ = fs::rename(c_target, c_orig);
            }
            for (rem_orig, rem_tmp, _) in staged[idx..].iter().rev() {
                let _ = fs::rename(rem_tmp, rem_orig);
            }
            return Err(format!("Failed to rename: {e}"));
        }
        committed.push((orig.clone(), target.clone()));
    }
    Ok(())
}

pub fn rename_batch(paths: &[String], base_name: &str) -> Result<Vec<(String, String)>, String> {
    use std::collections::HashSet;

    let clean_base = validate_single_name(base_name)?;
    let mut existing: Vec<PathBuf> = Vec::new();
    let mut seen_src: HashSet<String> = HashSet::new();
    for raw in paths {
        let p = Path::new(raw);
        if !p.exists() {
            continue;
        }
        let norm = crate::db::normalize_path(p);
        let key = norm.to_lowercase();
        if seen_src.insert(key) {
            existing.push(PathBuf::from(norm));
        }
    }
    if existing.is_empty() {
        return Err("No valid items to rename".to_string());
    }
    if existing.len() == 1 {
        let old = existing[0].to_string_lossy().into_owned();
        let new = rename_item(&existing[0], &clean_base)?;
        return Ok(vec![(old, new)]);
    }

    let batch_src_keys: HashSet<String> = existing
        .iter()
        .map(|p| crate::db::normalize_path(p).to_lowercase())
        .collect();
    let mut reserved_dest_keys: HashSet<String> = HashSet::new();
    let mut pairs: Vec<(String, String)> = Vec::with_capacity(existing.len());

    for src in &existing {
        let parent = src
            .parent()
            .ok_or_else(|| "Cannot determine parent directory".to_string())?;
        let ext = if src.is_dir() {
            String::new()
        } else {
            src.extension()
                .map(|e| format!(".{}", e.to_string_lossy()))
                .unwrap_or_default()
        };

        let mut chosen: Option<PathBuf> = None;
        for idx in 1..=99999 {
            let candidate = parent.join(format!("{clean_base} ({idx}){ext}"));
            let cand_key = crate::db::normalize_path(&candidate).to_lowercase();
            if reserved_dest_keys.contains(&cand_key) {
                continue;
            }
            if !candidate.exists() || batch_src_keys.contains(&cand_key) {
                reserved_dest_keys.insert(cand_key);
                chosen = Some(candidate);
                break;
            }
        }
        let dest = chosen.ok_or_else(|| "Could not allocate unique batch filename".to_string())?;
        pairs.push((
            crate::db::normalize_path(src),
            crate::db::normalize_path(&dest),
        ));
    }

    rename_pairs_two_phase(&pairs)?;
    Ok(pairs)
}

pub fn move_pairs_strict(pairs: &[(String, String)]) -> Result<(), String> {
    if pairs.is_empty() {
        return Ok(());
    }
    for (src_s, dst_s) in pairs {
        let src = Path::new(src_s);
        let dst = Path::new(dst_s);
        if !src.exists() {
            return Err(format!("Source item no longer exists: {src_s}"));
        }
        if dst.exists() {
            let name = dst
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| dst_s.clone());
            return Err(format!(
                "Cannot undo/redo: destination already exists ({name})"
            ));
        }
    }
    for (src_s, dst_s) in pairs {
        let src = Path::new(src_s);
        let dst = Path::new(dst_s);
        if let Some(parent) = dst.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create destination folder: {e}"))?;
        }
        transfer_single_item(src, dst, true, None, |p| {
            if p.is_dir() {
                fs::remove_dir_all(p).map_err(|e| format!("Cleanup failed: {e}"))
            } else {
                fs::remove_file(p).map_err(|e| format!("Source cleanup failed: {e}"))
            }
        })?;
    }
    Ok(())
}

pub fn restore_from_recycle_bin(paths: &[String], deleted_after_ts: i64) -> Result<usize, String> {
    if paths.is_empty() {
        return Ok(0);
    }
    for raw in paths {
        let p = Path::new(raw);
        if p.exists() {
            let name = p
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| raw.clone());
            return Err(format!(
                "Cannot undo delete: an item already exists at {name}"
            ));
        }
    }

    #[cfg(any(windows, target_os = "linux"))]
    {
        let all_items = trash::os_limited::list()
            .map_err(|e| format!("Failed to inspect Recycle Bin: {e}"))?;
        let matched = undo::select_matching_trash_items(&all_items, paths, deleted_after_ts);
        if matched.is_empty() {
            return Err(
                "Cannot undo: deleted items are no longer in the Windows Recycle Bin".to_string(),
            );
        }
        for item in &matched {
            if !item.original_parent.exists() {
                fs::create_dir_all(&item.original_parent)
                    .map_err(|e| format!("Failed to recreate parent folder: {e}"))?;
            }
        }
        let count = matched.len();
        trash::os_limited::restore_all(matched)
            .map_err(|e| format!("Failed to restore from Recycle Bin: {e}"))?;
        return Ok(count);
    }

    #[cfg(not(any(windows, target_os = "linux")))]
    {
        let _ = deleted_after_ts;
        Err("Recycle Bin restore is not supported on this platform".to_string())
    }
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| format!("Failed to create dir: {e}"))?;
    for entry in fs::read_dir(src).map_err(|e| format!("Failed to read dir: {e}"))? {
        let entry = entry.map_err(|e| e.to_string())?;
        let src_child = entry.path();
        let dst_child = dst.join(entry.file_name());
        if src_child.is_dir() {
            copy_dir_recursive(&src_child, &dst_child)?;
        } else {
            fs::copy(&src_child, &dst_child)
                .map_err(|e| format!("Failed to copy file: {e}"))?;
        }
    }
    Ok(())
}

pub fn copy_or_move_items(
    source_paths: &[String],
    target_dir: &Path,
    is_move: bool,
) -> Result<Vec<String>, String> {
    copy_or_move_items_with_resolutions(source_paths, target_dir, is_move, None)
}

pub fn copy_or_move_items_with_resolutions(
    source_paths: &[String],
    target_dir: &Path,
    is_move: bool,
    resolutions: Option<&HashMap<String, String>>,
) -> Result<Vec<String>, String> {
    copy_or_move_items_with_pairs(source_paths, target_dir, is_move, resolutions)
        .map(|pairs| pairs.into_iter().map(|(_, dst)| dst).collect())
}

fn transfer_single_item_inner<F>(
    src: &Path,
    dest: &Path,
    is_move: bool,
    replace_backup: Option<(PathBuf, PathBuf)>,
    allow_rename: bool,
    cleanup_src: F,
) -> Result<(), String>
where
    F: FnOnce(&Path) -> Result<(), String>,
{
    let mut needs_cleanup = false;
    let stage_a: Result<(), String> = (|| {
        if is_move {
            if !allow_rename || fs::rename(src, dest).is_err() {
                if src.is_dir() {
                    copy_dir_recursive(src, dest)?;
                } else {
                    fs::copy(src, dest)
                        .map_err(|e| format!("Cross-drive copy failed: {e}"))?;
                }
                needs_cleanup = true;
            }
        } else if src.is_dir() {
            copy_dir_recursive(src, dest)?;
        } else {
            fs::copy(src, dest).map_err(|e| format!("Copy failed: {e}"))?;
        }
        Ok(())
    })();

    if let Err(err) = stage_a {
        if dest.exists() {
            let _ = if dest.is_dir() {
                fs::remove_dir_all(dest)
            } else {
                fs::remove_file(dest)
            };
        }
        if let Some((orig_dest, bak)) = replace_backup {
            let _ = fs::rename(&bak, &orig_dest);
        }
        return Err(err);
    }

    if let Some((_, bak)) = replace_backup {
        let _ = if bak.is_dir() {
            fs::remove_dir_all(&bak)
        } else {
            fs::remove_file(&bak)
        };
    }

    // Never roll back the completed copy at `dest` if removing `src` fails partway
    if needs_cleanup {
        cleanup_src(src)?;
    }
    Ok(())
}

fn transfer_single_item<F>(
    src: &Path,
    dest: &Path,
    is_move: bool,
    replace_backup: Option<(PathBuf, PathBuf)>,
    cleanup_src: F,
) -> Result<(), String>
where
    F: FnOnce(&Path) -> Result<(), String>,
{
    transfer_single_item_inner(src, dest, is_move, replace_backup, true, cleanup_src)
}

pub fn copy_or_move_items_with_pairs(
    source_paths: &[String],
    target_dir: &Path,
    is_move: bool,
    resolutions: Option<&HashMap<String, String>>,
) -> Result<Vec<(String, String)>, String> {
    if !target_dir.exists() || !target_dir.is_dir() {
        return Err("Destination folder does not exist".to_string());
    }

    let mut results = Vec::new();
    for raw in source_paths {
        let src = Path::new(raw);
        if !src.exists() {
            continue;
        }
        let Some(file_name) = src.file_name().map(|n| n.to_string_lossy().into_owned()) else {
            continue;
        };

        // Skip moving an item into its own current parent directory
        if is_move {
            if let Some(src_parent) = src.parent() {
                if src_parent
                    .to_string_lossy()
                    .eq_ignore_ascii_case(&target_dir.to_string_lossy())
                {
                    let same = src.to_string_lossy().into_owned();
                    results.push((raw.clone(), same));
                    continue;
                }
            }
        }

        // Prevent copying/moving a folder into itself or its descendant
        if src.is_dir()
            && crate::db::is_subpath_or_equal(
                &target_dir.to_string_lossy(),
                &src.to_string_lossy(),
            )
        {
            return Err("Cannot move or copy a folder into itself".to_string());
        }

        let direct_dest = target_dir.join(&file_name);
        let src_norm = crate::db::normalize_path(src);
        let direct_norm = crate::db::normalize_path(&direct_dest);
        let same_exact_file = src_norm.eq_ignore_ascii_case(&direct_norm);

        let mut replace_backup: Option<(PathBuf, PathBuf)> = None;
        let dest = if direct_dest.exists() && !same_exact_file {
            let resolution = resolutions
                .and_then(|map| {
                    map.get(&src_norm.to_lowercase())
                        .or_else(|| map.get(&src_norm))
                        .or_else(|| map.get(raw))
                })
                .map(|s| ConflictResolution::from_str(s))
                .unwrap_or(ConflictResolution::KeepBoth);

            match resolution {
                ConflictResolution::Skip => continue,
                ConflictResolution::Replace => {
                    // Move existing target to a sibling backup first so a mid-flight failure never loses data
                    let bak = target_dir.join(format!(
                        ".__gallerypc_replace_bak_{}",
                        uuid::Uuid::new_v4().simple()
                    ));
                    fs::rename(&direct_dest, &bak)
                        .map_err(|e| format!("Failed to replace destination item: {e}"))?;
                    replace_backup = Some((direct_dest.clone(), bak));
                    direct_dest
                }
                ConflictResolution::KeepBoth => unique_dest_path(target_dir, &file_name),
            }
        } else {
            unique_dest_path(target_dir, &file_name)
        };

        transfer_single_item(src, &dest, is_move, replace_backup, |p| {
            if p.is_dir() {
                fs::remove_dir_all(p).map_err(|e| format!("Cleanup failed: {e}"))
            } else {
                fs::remove_file(p).map_err(|e| format!("Source cleanup failed: {e}"))
            }
        })?;
        results.push((raw.clone(), dest.to_string_lossy().into_owned()));
    }
    Ok(results)
}

#[derive(Debug, Clone)]
enum ArchiveTool {
    UnRar(PathBuf),
    SevenZip(PathBuf),
    WinRar(PathBuf),
    Tar,
}

fn find_executable(candidates: &[PathBuf], path_names: &[&str]) -> Option<PathBuf> {
    for p in candidates {
        if p.is_file() {
            return Some(p.clone());
        }
    }
    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            for name in path_names {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    None
}

fn pick_archive_tool(ext_lower: &str) -> ArchiveTool {
    let mut unrar_candidates = vec![
        PathBuf::from(r"C:\Program Files\WinRAR\UnRAR.exe"),
        PathBuf::from(r"C:\Program Files (x86)\WinRAR\UnRAR.exe"),
    ];
    let mut seven_zip_candidates = vec![
        PathBuf::from(r"C:\Program Files\7-Zip\7z.exe"),
        PathBuf::from(r"C:\Program Files (x86)\7-Zip\7z.exe"),
        PathBuf::from(r"C:\Program Files\NanaZip\NanaZipC.exe"),
    ];
    if let Some(local_app_data) = std::env::var_os("LOCALAPPDATA") {
        seven_zip_candidates.push(
            PathBuf::from(local_app_data)
                .join("Microsoft")
                .join("WindowsApps")
                .join("NanaZipC.exe"),
        );
    }
    let mut winrar_candidates = vec![
        PathBuf::from(r"C:\Program Files\WinRAR\WinRAR.exe"),
        PathBuf::from(r"C:\Program Files (x86)\WinRAR\WinRAR.exe"),
    ];

    if ext_lower == "rar" {
        if let Some(p) = find_executable(&unrar_candidates.drain(..).collect::<Vec<_>>(), &["UnRAR.exe", "unrar.exe"]) {
            return ArchiveTool::UnRar(p);
        }
        if let Some(p) = find_executable(&seven_zip_candidates, &["7z.exe", "NanaZipC.exe"]) {
            return ArchiveTool::SevenZip(p);
        }
        if let Some(p) = find_executable(&winrar_candidates.drain(..).collect::<Vec<_>>(), &["WinRAR.exe", "winrar.exe"]) {
            return ArchiveTool::WinRar(p);
        }
        return ArchiveTool::Tar;
    }

    if let Some(p) = find_executable(&seven_zip_candidates, &["7z.exe", "NanaZipC.exe"]) {
        return ArchiveTool::SevenZip(p);
    }
    if let Some(p) = find_executable(&winrar_candidates, &["WinRAR.exe", "winrar.exe"]) {
        return ArchiveTool::WinRar(p);
    }
    ArchiveTool::Tar
}

fn classify_archive_failure(
    tool: &ArchiveTool,
    exit_code: Option<i32>,
    combined_output: &str,
    had_password: bool,
) -> Option<&'static str> {
    let lower = combined_output.to_ascii_lowercase();
    let is_pw_err = match tool {
        ArchiveTool::UnRar(_) => {
            exit_code == Some(11)
                || lower.contains("password")
                || lower.contains("encrypted")
                || (had_password && exit_code == Some(3))
        }
        ArchiveTool::WinRar(_) => {
            exit_code == Some(11)
                || exit_code == Some(10)
                || lower.contains("password")
                || lower.contains("encrypted")
                || (had_password && exit_code == Some(3))
        }
        ArchiveTool::SevenZip(_) => {
            lower.contains("wrong password")
                || lower.contains("encrypted")
                || lower.contains("password")
        }
        ArchiveTool::Tar => {
            if lower.contains("passphrase")
                || lower.contains("encrypted")
                || lower.contains("password")
            {
                return Some("ARCHIVE_PASSWORD_UNSUPPORTED");
            }
            false
        }
    };
    if !is_pw_err {
        return None;
    }
    Some(if had_password {
        "ARCHIVE_WRONG_PASSWORD"
    } else {
        "ARCHIVE_PASSWORD_REQUIRED"
    })
}

fn lookup_resolution(
    resolutions: Option<&HashMap<String, String>>,
    src: &Path,
) -> ConflictResolution {
    let src_norm = crate::db::normalize_path(src);
    let raw = src.to_string_lossy();
    resolutions
        .and_then(|map| {
            map.get(&src_norm.to_lowercase())
                .or_else(|| map.get(&src_norm))
                .or_else(|| map.get(raw.as_ref()))
        })
        .map(|s| ConflictResolution::from_str(s))
        .unwrap_or(ConflictResolution::KeepBoth)
}

pub fn collect_staged_extract_conflicts(stage_dir: &Path, target_dir: &Path) -> Vec<ConflictEntry> {
    let mut conflicts = Vec::new();
    for entry in walkdir::WalkDir::new(stage_dir)
        .min_depth(1)
        .sort_by_file_name()
        .into_iter()
        .flatten()
    {
        let Ok(rel) = entry.path().strip_prefix(stage_dir) else {
            continue;
        };
        let dest = target_dir.join(rel);
        if entry.file_type().is_dir() {
            // Matching directories merge seamlessly; only flag if a file blocks creating the folder
            if dest.exists() && dest.is_file() {
                let rel_display = rel.to_string_lossy().replace('/', "\\");
                conflicts.push(build_conflict_entry(entry.path(), &dest, rel_display));
            }
        } else if entry.file_type().is_file() && dest.exists() {
            let rel_display = rel.to_string_lossy().replace('/', "\\");
            conflicts.push(build_conflict_entry(entry.path(), &dest, rel_display));
        }
    }
    conflicts
}

pub fn commit_staged_extract(
    stage_dir: &Path,
    target_dir: &Path,
    resolutions: Option<&HashMap<String, String>>,
) -> Result<usize, String> {
    if !stage_dir.is_dir() {
        return Ok(0);
    }
    let stage_is_valid = stage_dir
        .file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.starts_with(EXTRACT_STAGE_PREFIX));
    if !stage_is_valid {
        return Err("Invalid extract staging folder".to_string());
    }
    if !target_dir.exists() || !target_dir.is_dir() {
        let _ = fs::remove_dir_all(stage_dir);
        return Err("Destination folder does not exist".to_string());
    }

    let mut moved_count = 0usize;
    let mut skipped_dirs: Vec<PathBuf> = Vec::new();
    let mut dir_remaps: Vec<(PathBuf, PathBuf)> = Vec::new();

    let map_dest = |rel: &Path, remaps: &[(PathBuf, PathBuf)]| -> PathBuf {
        for (old_rel, new_dest) in remaps.iter().rev() {
            if let Ok(rest) = rel.strip_prefix(old_rel) {
                return new_dest.join(rest);
            }
        }
        target_dir.join(rel)
    };

    let mut entries = Vec::new();
    for entry in walkdir::WalkDir::new(stage_dir)
        .min_depth(1)
        .sort_by_file_name()
        .into_iter()
        .flatten()
    {
        entries.push(entry);
    }

    // Pass 1: create/merge directories (handling rare archive dir-vs-existing-file conflicts)
    for entry in &entries {
        if !entry.file_type().is_dir() {
            continue;
        }
        let Ok(rel) = entry.path().strip_prefix(stage_dir) else {
            continue;
        };
        if skipped_dirs.iter().any(|s| rel.starts_with(s)) {
            continue;
        }
        let dest = map_dest(rel, &dir_remaps);
        if dest.is_dir() {
            continue;
        }
        if dest.is_file() {
            match lookup_resolution(resolutions, entry.path()) {
                ConflictResolution::Skip => {
                    skipped_dirs.push(rel.to_path_buf());
                    continue;
                }
                ConflictResolution::Replace => {
                    let parent = dest.parent().unwrap_or(target_dir);
                    let bak = parent.join(format!(
                        ".__gallerypc_replace_bak_{}",
                        uuid::Uuid::new_v4().simple()
                    ));
                    fs::rename(&dest, &bak)
                        .map_err(|e| format!("Failed to replace destination file with folder: {e}"))?;
                    if let Err(e) = fs::create_dir_all(&dest) {
                        let _ = fs::rename(&bak, &dest);
                        return Err(format!("Failed to create extracted folder: {e}"));
                    }
                    let _ = fs::remove_file(&bak);
                }
                ConflictResolution::KeepBoth => {
                    let parent = dest.parent().unwrap_or(target_dir);
                    let name = dest
                        .file_name()
                        .map(|n| n.to_string_lossy().into_owned())
                        .unwrap_or_else(|| "Extracted".to_string());
                    let unique = unique_dest_path(parent, &name);
                    fs::create_dir_all(&unique)
                        .map_err(|e| format!("Failed to create extracted folder: {e}"))?;
                    dir_remaps.push((rel.to_path_buf(), unique));
                }
            }
        } else {
            fs::create_dir_all(&dest)
                .map_err(|e| format!("Failed to create extracted folder: {e}"))?;
        }
    }

    // Pass 2: move files respecting conflict resolutions (with backup before Replace)
    let result: Result<(), String> = (|| {
        for entry in &entries {
            if !entry.file_type().is_file() {
                continue;
            }
            let src = entry.path();
            let Ok(rel) = src.strip_prefix(stage_dir) else {
                continue;
            };
            if skipped_dirs.iter().any(|s| rel.starts_with(s)) {
                continue;
            }
            let direct_dest = map_dest(rel, &dir_remaps);
            let dest_parent = direct_dest.parent().unwrap_or(target_dir);
            fs::create_dir_all(dest_parent)
                .map_err(|e| format!("Failed to create destination folder: {e}"))?;

            if !direct_dest.exists() {
                move_file_cross_volume(src, &direct_dest)?;
                moved_count += 1;
                continue;
            }

            match lookup_resolution(resolutions, src) {
                ConflictResolution::Skip => continue,
                ConflictResolution::Replace => {
                    let bak = dest_parent.join(format!(
                        ".__gallerypc_replace_bak_{}",
                        uuid::Uuid::new_v4().simple()
                    ));
                    fs::rename(&direct_dest, &bak)
                        .map_err(|e| format!("Failed to replace destination file: {e}"))?;
                    if let Err(err) = move_file_cross_volume(src, &direct_dest) {
                        let _ = fs::rename(&bak, &direct_dest);
                        return Err(err);
                    }
                    let _ = if bak.is_dir() {
                        fs::remove_dir_all(&bak)
                    } else {
                        fs::remove_file(&bak)
                    };
                    moved_count += 1;
                }
                ConflictResolution::KeepBoth => {
                    let file_name = direct_dest
                        .file_name()
                        .map(|n| n.to_string_lossy().into_owned())
                        .unwrap_or_else(|| "file".to_string());
                    let unique = unique_dest_path(dest_parent, &file_name);
                    move_file_cross_volume(src, &unique)?;
                    moved_count += 1;
                }
            }
        }
        Ok(())
    })();

    let _ = fs::remove_dir_all(stage_dir);
    result?;
    Ok(moved_count)
}

pub fn extract_archives(
    archive_paths: &[String],
    into_subfolder: bool,
) -> Result<ExtractResult, String> {
    extract_archives_with_password(archive_paths, into_subfolder, None)
}

pub fn extract_archives_with_password(
    archive_paths: &[String],
    into_subfolder: bool,
    password: Option<&str>,
) -> Result<ExtractResult, String> {
    let active_pw = password.filter(|p| !p.is_empty());
    let mut destinations = Vec::new();
    for (idx, raw) in archive_paths.iter().enumerate() {
        let src = Path::new(raw);
        if !src.is_file() {
            continue;
        }
        let Some(parent) = src.parent() else {
            continue;
        };
        let stage_dir = if into_subfolder {
            None
        } else {
            let stage = parent.join(format!(
                "{EXTRACT_STAGE_PREFIX}{}",
                uuid::Uuid::new_v4().simple()
            ));
            fs::create_dir_all(&stage)
                .map_err(|e| format!("Failed to create extract staging folder: {e}"))?;
            Some(stage)
        };
        let dest_dir = if let Some(ref stage) = stage_dir {
            stage.clone()
        } else {
            let stem = src
                .file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Extracted".to_string());
            let target = unique_dest_path(parent, &stem);
            fs::create_dir_all(&target)
                .map_err(|e| format!("Failed to create extract folder: {e}"))?;
            target
        };

        let ext_lower = src
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();
        let tool = pick_archive_tool(&ext_lower);

        let cleanup_temp = || {
            if into_subfolder || stage_dir.is_some() {
                let _ = fs::remove_dir_all(&dest_dir);
            }
        };

        let mut cmd = match &tool {
            ArchiveTool::UnRar(exe) => {
                let mut c = std::process::Command::new(exe);
                let pw_arg = match active_pw {
                    Some(pw) => format!("-p{pw}"),
                    None => "-p-".to_string(),
                };
                let mut dst = dest_dir.to_string_lossy().into_owned();
                if !dst.ends_with(['\\', '/']) {
                    dst.push(std::path::MAIN_SEPARATOR);
                }
                // Staging folder is always empty when extracting in place, so -o+ is safe
                c.args(["x", "-y", "-o+", "-idq"])
                    .arg(pw_arg)
                    .arg("--")
                    .arg(src)
                    .arg(dst);
                c
            }
            ArchiveTool::WinRar(exe) => {
                let mut c = std::process::Command::new(exe);
                let pw_arg = match active_pw {
                    Some(pw) => format!("-p{pw}"),
                    None => "-p-".to_string(),
                };
                let mut dst = dest_dir.to_string_lossy().into_owned();
                if !dst.ends_with(['\\', '/']) {
                    dst.push(std::path::MAIN_SEPARATOR);
                }
                c.args(["x", "-ibck", "-inul", "-y", "-o+"])
                    .arg(pw_arg)
                    .arg("--")
                    .arg(src)
                    .arg(dst);
                c
            }
            ArchiveTool::SevenZip(exe) => {
                let mut c = std::process::Command::new(exe);
                let pw_arg = match active_pw {
                    Some(pw) => format!("-p{pw}"),
                    None => "-p".to_string(),
                };
                c.args(["x", "-y", "-bd", "-bb0"])
                    .arg(pw_arg)
                    .arg(format!("-o{}", dest_dir.display()))
                    .arg("--")
                    .arg(src);
                c
            }
            ArchiveTool::Tar => {
                // Stream file handle on stdin so Windows tar.exe avoids ANSI mangling ('???') on Unicode paths
                let file = match fs::File::open(src) {
                    Ok(f) => f,
                    Err(e) => {
                        cleanup_temp();
                        return Err(format!("Failed to open {}: {e}", src.display()));
                    }
                };
                let mut c = std::process::Command::new("tar.exe");
                c.args(["-xf", "-"])
                    .current_dir(&dest_dir)
                    .stdin(std::process::Stdio::from(file));
                c
            }
        };

        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        }

        let output = match cmd.output() {
            Ok(out) => out,
            Err(e) => {
                cleanup_temp();
                return Err(format!("Failed to run archive extractor: {e}"));
            }
        };
        if !output.status.success() {
            cleanup_temp();
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
            let combined = match (stderr.is_empty(), stdout.is_empty()) {
                (false, false) => format!("{stderr}\n{stdout}"),
                (false, true) => stderr,
                (true, false) => stdout,
                (true, true) => String::new(),
            };
            if let Some(code) =
                classify_archive_failure(&tool, output.status.code(), &combined, active_pw.is_some())
            {
                return Err(format!("{code}::{}", src.display()));
            }
            return Err(if combined.is_empty() {
                format!("Failed to extract {}", src.display())
            } else {
                combined
            });
        }

        if let Some(stage) = stage_dir {
            let conflicts = collect_staged_extract_conflicts(&stage, parent);
            if conflicts.is_empty() {
                commit_staged_extract(&stage, parent, None)?;
                destinations.push(parent.to_string_lossy().into_owned());
            } else {
                return Ok(ExtractResult::Conflict {
                    stage_dir: crate::db::normalize_path(&stage),
                    target_dir: crate::db::normalize_path(parent),
                    remaining_archives: archive_paths[idx + 1..].to_vec(),
                    conflicts,
                });
            }
        } else {
            destinations.push(dest_dir.to_string_lossy().into_owned());
        }
    }
    Ok(ExtractResult::Done { destinations })
}

fn sanitize_filename(raw: &str, fallback: &str) -> String {
    let invalid = ['<', '>', ':', '"', '/', '\\', '|', '?', '*'];
    let cleaned: String = raw
        .trim()
        .chars()
        .map(|c| {
            if invalid.contains(&c) || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('.').trim();
    if trimmed.is_empty() {
        fallback.to_string()
    } else if is_reserved_windows_name(trimmed) {
        format!("_{}", trimmed.chars().take(119).collect::<String>())
    } else {
        trimmed.chars().take(120).collect()
    }
}

fn guess_ext_from_magic(bytes: &[u8]) -> Option<&'static str> {
    if bytes.len() >= 8 && bytes[0..8] == [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A] {
        return Some("png");
    }
    if bytes.len() >= 3 && bytes[0..3] == [0xFF, 0xD8, 0xFF] {
        return Some("jpg");
    }
    if bytes.len() >= 6 && (&bytes[0..6] == b"GIF87a" || &bytes[0..6] == b"GIF89a") {
        return Some("gif");
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("webp");
    }
    if bytes.len() >= 2 && &bytes[0..2] == b"BM" {
        return Some("bmp");
    }
    if bytes.len() >= 12 && &bytes[4..8] == b"ftyp" {
        let brand = &bytes[8..12];
        if brand == b"avif" || brand == b"avis" {
            return Some("avif");
        }
        if brand == b"heic" || brand == b"heix" || brand == b"mif1" {
            return Some("heic");
        }
        if brand == b"qt  " {
            return Some("mov");
        }
        return Some("mp4");
    }
    if bytes.len() >= 4 && bytes[0..4] == [0x1A, 0x45, 0xDF, 0xA3] {
        return Some("webm");
    }
    None
}

const MAX_URL_DOWNLOAD_BYTES: u64 = 100 * 1024 * 1024; // 100 MB

fn resolve_downloaded_media_filename(base_name: &str, magic: &[u8]) -> Result<String, String> {
    let Some(guessed_ext) = guess_ext_from_magic(magic) else {
        return Err("Downloaded URL did not return a supported image or video".to_string());
    };

    if let Some(ext) = Path::new(base_name).extension().and_then(|e| e.to_str()) {
        let ext_l = ext.to_lowercase();
        let known = matches!(
            ext_l.as_str(),
            "jpg" | "jpeg" | "png" | "webp" | "gif" | "bmp" | "avif" | "heic" | "mp4" | "webm" | "mov"
        );
        if known {
            return Ok(base_name.to_string());
        }
        let stem = Path::new(base_name)
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|| "web_image".to_string());
        return Ok(format!("{stem}.{guessed_ext}"));
    }

    Ok(format!("{base_name}.{guessed_ext}"))
}

pub fn save_bytes_to_folder(
    target_dir: &Path,
    suggested_name: &str,
    bytes: &[u8],
) -> Result<WebSaveResult, String> {
    if !target_dir.exists() || !target_dir.is_dir() {
        return Err("Target folder does not exist".to_string());
    }
    if bytes.is_empty() {
        return Err("Dropped file is empty".to_string());
    }
    if bytes.len() as u64 > MAX_URL_DOWNLOAD_BYTES {
        return Err("Dropped file exceeds 100 MB limit".to_string());
    }
    let base_name = sanitize_filename(suggested_name, "web_image");
    let magic_len = bytes.len().min(16);
    let name = resolve_downloaded_media_filename(&base_name, &bytes[..magic_len])?;
    let dest = target_dir.join(&name);
    if !dest.exists() {
        fs::write(&dest, bytes).map_err(|e| format!("Failed to save file: {e}"))?;
        return Ok(WebSaveResult::Saved {
            path: crate::db::normalize_path(&dest),
        });
    }

    let stage_dir = create_web_stage_dir()?;
    let staged = stage_dir.join(&name);
    if let Err(e) = fs::write(&staged, bytes) {
        let _ = fs::remove_dir_all(&stage_dir);
        return Err(format!("Failed to stage conflicting file: {e}"));
    }
    Ok(WebSaveResult::Conflict {
        conflict: build_conflict_entry(&staged, &dest, name),
    })
}

pub fn download_url_to_folder(target_dir: &Path, url: &str) -> Result<WebSaveResult, String> {
    if !target_dir.exists() || !target_dir.is_dir() {
        return Err("Target folder does not exist".to_string());
    }
    let trimmed_url = url.trim();
    if !trimmed_url.starts_with("http://") && !trimmed_url.starts_with("https://") {
        return Err("Only http/https image URLs are supported".to_string());
    }

    let without_query = trimmed_url.split(&['?', '#'][..]).next().unwrap_or(trimmed_url);
    let raw_seg = without_query
        .rsplit('/')
        .next()
        .filter(|s| !s.is_empty())
        .unwrap_or("web_image");
    let decoded_seg = percent_encoding::percent_decode_str(raw_seg)
        .decode_utf8_lossy()
        .into_owned();
    let base_name = sanitize_filename(&decoded_seg, "web_image");

    let stage_dir = create_web_stage_dir()?;
    let tmp_path = stage_dir.join("download.tmp");

    let max_filesize_arg = MAX_URL_DOWNLOAD_BYTES.to_string();
    let mut cmd = std::process::Command::new("curl.exe");
    cmd.args([
        "-fsSL",
        "--max-time",
        "20",
        "--max-filesize",
        &max_filesize_arg,
        "-A",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "-o",
    ])
    .arg(&tmp_path)
    .arg("--")
    .arg(trimmed_url);

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }

    let status = match cmd.status() {
        Ok(s) => s,
        Err(e) => {
            let _ = fs::remove_dir_all(&stage_dir);
            return Err(format!("Failed to invoke curl.exe: {e}"));
        }
    };
    if !status.success() {
        let _ = fs::remove_dir_all(&stage_dir);
        return Err("Failed to download image from browser URL".to_string());
    }

    let meta = match fs::metadata(&tmp_path) {
        Ok(m) => m,
        Err(e) => {
            let _ = fs::remove_dir_all(&stage_dir);
            return Err(format!("Download failed: {e}"));
        }
    };
    if meta.len() == 0 {
        let _ = fs::remove_dir_all(&stage_dir);
        return Err("Downloaded file is empty".to_string());
    }
    if meta.len() > MAX_URL_DOWNLOAD_BYTES {
        let _ = fs::remove_dir_all(&stage_dir);
        return Err("Downloaded file exceeds 100 MB limit".to_string());
    }

    let mut magic = [0u8; 16];
    let magic_len = fs::File::open(&tmp_path)
        .ok()
        .and_then(|mut f| std::io::Read::read(&mut f, &mut magic).ok())
        .unwrap_or(0);
    let final_name = match resolve_downloaded_media_filename(&base_name, &magic[..magic_len]) {
        Ok(name) => name,
        Err(err) => {
            let _ = fs::remove_dir_all(&stage_dir);
            return Err(err);
        }
    };

    let dest = target_dir.join(&final_name);
    if !dest.exists() {
        let res = move_file_cross_volume(&tmp_path, &dest);
        let _ = fs::remove_dir_all(&stage_dir);
        res?;
        return Ok(WebSaveResult::Saved {
            path: crate::db::normalize_path(&dest),
        });
    }

    let staged = stage_dir.join(&final_name);
    if let Err(e) = fs::rename(&tmp_path, &staged) {
        let _ = fs::remove_dir_all(&stage_dir);
        return Err(format!("Failed to stage downloaded file: {e}"));
    }
    Ok(WebSaveResult::Conflict {
        conflict: build_conflict_entry(&staged, &dest, final_name),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(name: &str) -> PathBuf {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let p = std::env::temp_dir().join(format!("gallery_pc_fops_{name}_{unique}"));
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn test_unique_path_and_copy_move_rename() {
        let root = make_temp_dir("ops");
        let sub_a = PathBuf::from(create_subfolder(&root, "AlbumA").unwrap());
        let sub_b = PathBuf::from(create_subfolder(&root, "AlbumB").unwrap());

        let file_a = sub_a.join("photo.jpg");
        fs::write(&file_a, b"hello").unwrap();

        // Copy to same dir should create "photo (2).jpg"
        let copied = copy_or_move_items(
            &[file_a.to_string_lossy().into_owned()],
            &sub_a,
            false,
        )
        .unwrap();
        assert_eq!(copied.len(), 1);
        assert!(Path::new(&copied[0]).ends_with("photo (2).jpg"));

        // Rename "photo (2).jpg" -> "renamed.jpg"
        let renamed = rename_item(Path::new(&copied[0]), "renamed.jpg").unwrap();
        assert!(Path::new(&renamed).ends_with("renamed.jpg"));
        assert!(!Path::new(&copied[0]).exists());

        // Move "renamed.jpg" into AlbumB
        let moved = copy_or_move_items(&[renamed.clone()], &sub_b, true).unwrap();
        assert_eq!(moved.len(), 1);
        assert!(Path::new(&moved[0]).exists());
        assert!(!Path::new(&renamed).exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_extract_zip_into_subfolder() {
        let root = make_temp_dir("extract");
        let src_file = root.join("hello.txt");
        fs::write(&src_file, b"gallerypc").unwrap();
        let zip_path = root.join("sample_pack.zip");

        let mut create_cmd = std::process::Command::new("tar.exe");
        create_cmd
            .arg("-a")
            .arg("-cf")
            .arg(&zip_path)
            .arg("-C")
            .arg(&root)
            .arg("hello.txt");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            create_cmd.creation_flags(0x08000000);
        }
        let status = create_cmd.status().expect("tar.exe create zip");
        assert!(status.success());

        let ExtractResult::Done { destinations: dests } =
            extract_archives(&[zip_path.to_string_lossy().into_owned()], true).unwrap()
        else {
            panic!("Expected ExtractResult::Done");
        };
        assert_eq!(dests.len(), 1);
        let extracted_file = Path::new(&dests[0]).join("hello.txt");
        assert!(extracted_file.is_file());
        // Original archive must remain intact
        assert!(zip_path.is_file());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_conflict_detection_and_resolutions() {
        let root = make_temp_dir("conflicts");
        let src_dir = root.join("src");
        let dst_dir = root.join("dst");
        fs::create_dir_all(&src_dir).unwrap();
        fs::create_dir_all(&dst_dir).unwrap();

        let a_src = src_dir.join("a.jpg");
        let b_src = src_dir.join("b.jpg");
        let c_src = src_dir.join("c.jpg");
        fs::write(&a_src, b"new-a").unwrap();
        fs::write(&b_src, b"new-b").unwrap();
        fs::write(&c_src, b"new-c").unwrap();

        let a_dst = dst_dir.join("a.jpg");
        let b_dst = dst_dir.join("b.jpg");
        let c_dst = dst_dir.join("c.jpg");
        fs::write(&a_dst, b"old-a").unwrap();
        fs::write(&b_dst, b"old-b").unwrap();
        fs::write(&c_dst, b"old-c").unwrap();

        let sources = vec![
            a_src.to_string_lossy().into_owned(),
            b_src.to_string_lossy().into_owned(),
            c_src.to_string_lossy().into_owned(),
        ];

        let conflicts = detect_conflicts(&sources, &dst_dir, false);
        assert_eq!(conflicts.len(), 3);

        let mut res_map = HashMap::new();
        res_map.insert(
            crate::db::normalize_path(&a_src).to_lowercase(),
            "replace".to_string(),
        );
        res_map.insert(
            crate::db::normalize_path(&b_src).to_lowercase(),
            "skip".to_string(),
        );
        res_map.insert(
            crate::db::normalize_path(&c_src).to_lowercase(),
            "keep_both".to_string(),
        );

        let out =
            copy_or_move_items_with_resolutions(&sources, &dst_dir, false, Some(&res_map))
                .unwrap();
        assert_eq!(out.len(), 2);
        assert_eq!(fs::read(&a_dst).unwrap(), b"new-a");
        assert_eq!(fs::read(&b_dst).unwrap(), b"old-b");
        assert_eq!(fs::read(&c_dst).unwrap(), b"old-c");
        assert_eq!(fs::read(dst_dir.join("c (2).jpg")).unwrap(), b"new-c");

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_windows_name_validation_and_failed_extract_cleanup() {
        let root = make_temp_dir("validation");
        let file = root.join("ok.jpg");
        fs::write(&file, b"img").unwrap();

        assert!(rename_item(&file, "album.").is_err());
        assert!(rename_item(&file, "CON").is_err());
        assert!(rename_item(&file, "nul.jpg").is_err());
        assert!(create_subfolder(&root, "COM1").is_err());

        // Corrupt archive should not leave an empty subfolder behind
        let bad_zip = root.join("broken_pack.zip");
        fs::write(&bad_zip, b"not-a-valid-archive").unwrap();
        assert!(extract_archives(&[bad_zip.to_string_lossy().into_owned()], true).is_err());
        assert!(!root.join("broken_pack").exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_move_pairs_and_downloaded_media_validation() {
        let root = make_temp_dir("move_pairs");
        let src_dir = root.join("src");
        let dst_dir = root.join("dst");
        fs::create_dir_all(&src_dir).unwrap();
        fs::create_dir_all(&dst_dir).unwrap();

        let a_src = src_dir.join("sunset.jpg");
        let b_src = src_dir.join("skipme.jpg");
        fs::write(&a_src, b"a").unwrap();
        fs::write(&b_src, b"b").unwrap();
        fs::write(dst_dir.join("skipme.jpg"), b"existing").unwrap();

        let mut res_map = HashMap::new();
        res_map.insert(
            crate::db::normalize_path(&b_src).to_lowercase(),
            "skip".to_string(),
        );
        let pairs = copy_or_move_items_with_pairs(
            &[
                a_src.to_string_lossy().into_owned(),
                b_src.to_string_lossy().into_owned(),
            ],
            &dst_dir,
            true,
            Some(&res_map),
        )
        .unwrap();
        assert_eq!(pairs.len(), 1);
        assert_eq!(pairs[0].0, a_src.to_string_lossy());
        assert_eq!(pairs[0].1, dst_dir.join("sunset.jpg").to_string_lossy());

        // HTML payload must be rejected even if URL ended with .jpg
        assert!(resolve_downloaded_media_filename("photo.jpg", b"<!DOCTYPE html><html>").is_err());
        assert!(resolve_downloaded_media_filename("web_image", b"{\"error\":403}").is_err());
        // Valid PNG magic without extension gets .png
        let png_magic = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
        assert_eq!(
            resolve_downloaded_media_filename("web_image", &png_magic).unwrap(),
            "web_image.png"
        );
        // Valid WebM magic
        let webm_magic = [0x1A, 0x45, 0xDF, 0xA3, 0x01, 0x00, 0x00, 0x00];
        assert_eq!(
            resolve_downloaded_media_filename("clip", &webm_magic).unwrap(),
            "clip.webm"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_save_bytes_conflict_staging_and_cleanup() {
        let root = make_temp_dir("web_stage");
        let old_bytes = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2];
        let new_bytes = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 9, 8, 7];

        // First save creates photo.png directly
        let first = save_bytes_to_folder(&root, "photo.png", &old_bytes).unwrap();
        let saved_path = match first {
            WebSaveResult::Saved { path } => path,
            WebSaveResult::Conflict { .. } => panic!("Expected Saved on first drop"),
        };
        assert_eq!(fs::read(&saved_path).unwrap(), old_bytes);

        // Second save with same filename stages incoming file and returns Conflict
        let second = save_bytes_to_folder(&root, "photo.png", &new_bytes).unwrap();
        let conflict = match second {
            WebSaveResult::Conflict { conflict } => conflict,
            WebSaveResult::Saved { .. } => panic!("Expected Conflict on duplicate filename"),
        };
        assert_eq!(conflict.source_name, "photo.png");
        assert!(Path::new(&conflict.source_path).exists());
        assert!(conflict.source_path.contains(WEB_STAGE_PREFIX));
        assert_eq!(conflict.dest_path, saved_path);

        // Resolving with "replace" moves staged bytes over destination
        let mut res_map = HashMap::new();
        res_map.insert(conflict.source_path.to_lowercase(), "replace".to_string());
        let moved = copy_or_move_items_with_resolutions(
            &[conflict.source_path.clone()],
            &root,
            true,
            Some(&res_map),
        )
        .unwrap();
        assert_eq!(moved.len(), 1);
        assert_eq!(fs::read(&saved_path).unwrap(), new_bytes);

        // Cleanup removes stage dir in %TEMP% and refuses to touch real files outside stage dir
        let stage_dir = Path::new(&conflict.source_path).parent().unwrap().to_path_buf();
        cleanup_staged_files(&[conflict.source_path, saved_path.clone()]);
        assert!(!stage_dir.exists());
        assert!(Path::new(&saved_path).exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_archive_password_error_classification_and_unicode_zip_extract() {
        let unrar = ArchiveTool::UnRar(PathBuf::from("UnRAR.exe"));
        assert_eq!(
            classify_archive_failure(&unrar, Some(11), "", false),
            Some("ARCHIVE_PASSWORD_REQUIRED")
        );
        assert_eq!(
            classify_archive_failure(&unrar, Some(11), "The specified password is incorrect.", true),
            Some("ARCHIVE_WRONG_PASSWORD")
        );
        let winrar = ArchiveTool::WinRar(PathBuf::from("WinRAR.exe"));
        assert_eq!(
            classify_archive_failure(&winrar, Some(10), "", false),
            Some("ARCHIVE_PASSWORD_REQUIRED")
        );
        assert_eq!(
            classify_archive_failure(&winrar, Some(10), "", true),
            Some("ARCHIVE_WRONG_PASSWORD")
        );
        let sevenz = ArchiveTool::SevenZip(PathBuf::from("7z.exe"));
        assert_eq!(
            classify_archive_failure(&sevenz, Some(2), "ERROR: Wrong password?", false),
            Some("ARCHIVE_PASSWORD_REQUIRED")
        );
        assert_eq!(
            classify_archive_failure(&sevenz, Some(2), "ERROR: Wrong password?", true),
            Some("ARCHIVE_WRONG_PASSWORD")
        );
        assert_eq!(
            classify_archive_failure(&ArchiveTool::Tar, Some(1), "tar.exe: Passphrase required", false),
            Some("ARCHIVE_PASSWORD_UNSUPPORTED")
        );

        // Create a valid ZIP via tar.exe and rename it to a CJK + Vietnamese Unicode filename
        let root = make_temp_dir("unicode_zip");
        let src_file = root.join("ok.txt");
        fs::write(&src_file, b"hi").unwrap();
        let ascii_zip = root.join("ascii.zip");
        let mut create_cmd = std::process::Command::new("tar.exe");
        create_cmd
            .arg("-a")
            .arg("-cf")
            .arg(&ascii_zip)
            .arg("-C")
            .arg(&root)
            .arg("ok.txt");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            create_cmd.creation_flags(0x08000000);
        }
        assert!(create_cmd.status().expect("tar.exe create zip").success());

        let zip_path = root.join("测试_Ảnh_ảnh.zip");
        fs::rename(&ascii_zip, &zip_path).unwrap();

        let ExtractResult::Done { destinations: dests } =
            extract_archives(&[zip_path.to_string_lossy().into_owned()], true).unwrap()
        else {
            panic!("Expected ExtractResult::Done");
        };
        assert_eq!(dests.len(), 1);
        assert_eq!(fs::read(Path::new(&dests[0]).join("ok.txt")).unwrap(), b"hi");

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_cross_drive_move_cleanup_failure_preserves_destination() {
        let root = make_temp_dir("move_cleanup_safe");
        let src_dir = root.join("src_album");
        let dst_dir = root.join("dst_album");
        fs::create_dir_all(&src_dir).unwrap();
        fs::write(src_dir.join("1.jpg"), b"one").unwrap();
        fs::write(src_dir.join("2.jpg"), b"two").unwrap();

        let err = transfer_single_item_inner(&src_dir, &dst_dir, true, None, false, |s| {
            // Simulate partial deletion on source before hitting a locked file
            let _ = fs::remove_file(s.join("1.jpg"));
            Err("Simulated lock on 2.jpg".to_string())
        })
        .unwrap_err();
        assert!(err.contains("Simulated lock"));
        assert!(dst_dir.join("1.jpg").is_file());
        assert!(dst_dir.join("2.jpg").is_file());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_save_bytes_rejects_non_media_and_reserved_names() {
        let root = make_temp_dir("web_validate");
        let png_bytes = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3];

        assert!(save_bytes_to_folder(&root, "index.html", b"<html>nope</html>").is_err());
        assert!(save_bytes_to_folder(&root, "photo.jpg", b"{}").is_err());

        let res = save_bytes_to_folder(&root, "CON.png", &png_bytes).unwrap();
        match res {
            WebSaveResult::Saved { path } => {
                assert_eq!(Path::new(&path).file_name().unwrap(), "_CON.png");
                assert!(Path::new(&path).is_file());
            }
            WebSaveResult::Conflict { .. } => panic!("Expected Saved for _CON.png"),
        }

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_extract_here_detects_nested_conflicts_and_commits_resolutions() {
        let root = make_temp_dir("extract_conflicts");
        let payload = root.join("payload");
        let sub_payload = payload.join("sub");
        fs::create_dir_all(&sub_payload).unwrap();
        fs::write(payload.join("root_dup.jpg"), b"new-root-dup").unwrap();
        fs::write(payload.join("root_skip.jpg"), b"new-root-skip").unwrap();
        fs::write(payload.join("root_new.jpg"), b"fresh-root").unwrap();
        fs::write(sub_payload.join("nested_dup.jpg"), b"new-nested-dup").unwrap();
        fs::write(sub_payload.join("nested_new.jpg"), b"fresh-nested").unwrap();

        let target = root.join("dest");
        fs::create_dir_all(target.join("sub")).unwrap();
        fs::write(target.join("root_dup.jpg"), b"old-root-dup").unwrap();
        fs::write(target.join("root_skip.jpg"), b"old-root-skip").unwrap();
        fs::write(target.join("sub").join("nested_dup.jpg"), b"old-nested-dup").unwrap();

        let zip_path = target.join("pack.zip");
        let mut create_cmd = std::process::Command::new("tar.exe");
        create_cmd
            .arg("-a")
            .arg("-cf")
            .arg(&zip_path)
            .arg("-C")
            .arg(&payload)
            .arg("root_dup.jpg")
            .arg("root_skip.jpg")
            .arg("root_new.jpg")
            .arg("sub");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            create_cmd.creation_flags(0x08000000);
        }
        assert!(create_cmd.status().expect("tar.exe create zip").success());

        // 1. Cancel path: conflicts detected, cleanup removes staging dir and preserves destination
        let cancel_res = extract_archives(&[zip_path.to_string_lossy().into_owned()], false).unwrap();
        let (stage_cancel, conflicts_cancel) = match cancel_res {
            ExtractResult::Conflict { stage_dir, conflicts, .. } => (stage_dir, conflicts),
            ExtractResult::Done { .. } => panic!("Expected ExtractResult::Conflict"),
        };
        assert_eq!(conflicts_cancel.len(), 3);
        assert!(conflicts_cancel.iter().any(|c| c.source_name == "root_dup.jpg"));
        assert!(conflicts_cancel.iter().any(|c| c.source_name == "root_skip.jpg"));
        assert!(conflicts_cancel.iter().any(|c| c.source_name == r"sub\nested_dup.jpg"));
        cleanup_staged_files(&[stage_cancel.clone()]);
        assert!(!Path::new(&stage_cancel).exists());
        assert_eq!(fs::read(target.join("root_dup.jpg")).unwrap(), b"old-root-dup");
        assert!(!target.join("root_new.jpg").exists());

        // 2. Commit path: replace root_dup, skip root_skip, keep_both sub\nested_dup
        let commit_res = extract_archives(&[zip_path.to_string_lossy().into_owned()], false).unwrap();
        let (stage_dir, conflicts) = match commit_res {
            ExtractResult::Conflict { stage_dir, conflicts, .. } => (stage_dir, conflicts),
            ExtractResult::Done { .. } => panic!("Expected ExtractResult::Conflict"),
        };
        let mut res_map = HashMap::new();
        for c in &conflicts {
            let choice = match c.source_name.as_str() {
                "root_dup.jpg" => "replace",
                "root_skip.jpg" => "skip",
                r"sub\nested_dup.jpg" => "keep_both",
                _ => "keep_both",
            };
            res_map.insert(c.source_path.to_lowercase(), choice.to_string());
        }
        let moved = commit_staged_extract(Path::new(&stage_dir), &target, Some(&res_map)).unwrap();
        assert_eq!(moved, 4);
        assert!(!Path::new(&stage_dir).exists());
        assert_eq!(fs::read(target.join("root_dup.jpg")).unwrap(), b"new-root-dup");
        assert_eq!(fs::read(target.join("root_skip.jpg")).unwrap(), b"old-root-skip");
        assert_eq!(fs::read(target.join("root_new.jpg")).unwrap(), b"fresh-root");
        assert_eq!(fs::read(target.join("sub").join("nested_dup.jpg")).unwrap(), b"old-nested-dup");
        assert_eq!(fs::read(target.join("sub").join("nested_dup (2).jpg")).unwrap(), b"new-nested-dup");
        assert_eq!(fs::read(target.join("sub").join("nested_new.jpg")).unwrap(), b"fresh-nested");

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_rename_batch_preserves_extensions_skips_external_collisions_and_supports_swap() {
        let root = make_temp_dir("rename_batch");
        // External file already occupies `Trip (1).jpg` -> batch must skip to (2), (3), (4)
        let external = root.join("Trip (1).jpg");
        let f1 = root.join("old1.jpg");
        let f2 = root.join("old2.png");
        let d3 = root.join("old_dir");
        fs::write(&external, b"ext").unwrap();
        fs::write(&f1, b"one").unwrap();
        fs::write(&f2, b"two").unwrap();
        fs::create_dir(&d3).unwrap();

        let pairs = rename_batch(
            &[
                f1.to_string_lossy().into_owned(),
                f2.to_string_lossy().into_owned(),
                d3.to_string_lossy().into_owned(),
            ],
            "Trip",
        )
        .unwrap();
        assert_eq!(pairs.len(), 3);
        assert_eq!(Path::new(&pairs[0].1).file_name().unwrap(), "Trip (2).jpg");
        // .png extension doesn't collide with Trip (1).jpg so it gets Trip (1).png
        assert_eq!(Path::new(&pairs[1].1).file_name().unwrap(), "Trip (1).png");
        assert_eq!(Path::new(&pairs[2].1).file_name().unwrap(), "Trip (1)");
        assert_eq!(fs::read(&external).unwrap(), b"ext");
        assert_eq!(fs::read(&pairs[0].1).unwrap(), b"one");
        assert_eq!(fs::read(&pairs[1].1).unwrap(), b"two");
        assert!(Path::new(&pairs[2].1).is_dir());

        // Now rename all 3 jpg/png files back to `Trip` where `Trip (1).jpg` is inside the batch (2-phase swap)
        let swap_pairs = rename_batch(
            &[
                pairs[0].1.clone(),
                external.to_string_lossy().into_owned(),
            ],
            "Trip",
        )
        .unwrap();
        assert_eq!(Path::new(&swap_pairs[0].1).file_name().unwrap(), "Trip (1).jpg");
        assert_eq!(Path::new(&swap_pairs[1].1).file_name().unwrap(), "Trip (2).jpg");
        assert_eq!(fs::read(&swap_pairs[0].1).unwrap(), b"one");
        assert_eq!(fs::read(&swap_pairs[1].1).unwrap(), b"ext");

        let _ = fs::remove_dir_all(&root);
    }
}
