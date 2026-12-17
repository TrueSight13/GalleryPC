pub mod video_trim;

use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const WEB_STAGE_PREFIX: &str = "gallerypc_web_stage_";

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

/// Removes temporary staging folders created for conflicting web-browser drops.
pub fn cleanup_staged_files(paths: &[String]) {
    let temp_root = crate::db::normalize_path(&std::env::temp_dir());
    for raw in paths {
        let p = Path::new(raw);
        let Some(stage_dir) = p.parent() else {
            continue;
        };
        let Some(stage_name) = stage_dir.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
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

pub fn delete_items(paths: &[String], permanent: bool) -> Result<usize, String> {
    let existing: Vec<&String> = paths.iter().filter(|p| Path::new(p).exists()).collect();
    if existing.is_empty() {
        return Ok(0);
    }

    if !permanent {
        trash::delete_all(&existing).map_err(|e| format!("Recycle Bin delete failed: {e}"))?;
        return Ok(existing.len());
    }

    let mut deleted = 0usize;
    for p in existing {
        let path = Path::new(p);
        if path.is_dir() {
            fs::remove_dir_all(path).map_err(|e| format!("Permanent delete failed: {e}"))?;
        } else {
            fs::remove_file(path).map_err(|e| format!("Permanent delete failed: {e}"))?;
        }
        deleted += 1;
    }
    Ok(deleted)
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

pub fn extract_archives(
    archive_paths: &[String],
    into_subfolder: bool,
) -> Result<Vec<String>, String> {
    extract_archives_with_password(archive_paths, into_subfolder, None)
}

pub fn extract_archives_with_password(
    archive_paths: &[String],
    into_subfolder: bool,
    password: Option<&str>,
) -> Result<Vec<String>, String> {
    let active_pw = password.filter(|p| !p.is_empty());
    let mut destinations = Vec::new();
    for raw in archive_paths {
        let src = Path::new(raw);
        if !src.is_file() {
            continue;
        }
        let Some(parent) = src.parent() else {
            continue;
        };
        let created_target_dir = into_subfolder;
        let dest_dir = if into_subfolder {
            let stem = src
                .file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Extracted".to_string());
            let target = unique_dest_path(parent, &stem);
            fs::create_dir_all(&target)
                .map_err(|e| format!("Failed to create extract folder: {e}"))?;
            target
        } else {
            parent.to_path_buf()
        };

        let ext_lower = src
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();
        let tool = pick_archive_tool(&ext_lower);
        let tar_stage_dir = if matches!(tool, ArchiveTool::Tar) && !into_subfolder {
            let stage = parent.join(format!(
                ".__gallerypc_extract_{}",
                uuid::Uuid::new_v4().simple()
            ));
            fs::create_dir_all(&stage)
                .map_err(|e| format!("Failed to create extract staging folder: {e}"))?;
            Some(stage)
        } else {
            None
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
                let overwrite_flag = if into_subfolder { "-o+" } else { "-or" };
                c.args(["x", "-y", overwrite_flag, "-idq"])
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
                let overwrite_flag = if into_subfolder { "-o+" } else { "-or" };
                c.args(["x", "-ibck", "-inul", "-y", overwrite_flag])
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
                let mut args = vec!["x", "-y", "-bd", "-bb0"];
                if !into_subfolder {
                    args.push("-aou");
                }
                c.args(args)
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
                        if created_target_dir {
                            let _ = fs::remove_dir_all(&dest_dir);
                        }
                        if let Some(ref stage) = tar_stage_dir {
                            let _ = fs::remove_dir_all(stage);
                        }
                        return Err(format!("Failed to open {}: {e}", src.display()));
                    }
                };
                let tar_dir = tar_stage_dir.as_deref().unwrap_or(&dest_dir);
                let mut c = std::process::Command::new("tar.exe");
                c.args(["-xf", "-"])
                    .current_dir(tar_dir)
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
                if created_target_dir {
                    let _ = fs::remove_dir_all(&dest_dir);
                }
                if let Some(ref stage) = tar_stage_dir {
                    let _ = fs::remove_dir_all(stage);
                }
                return Err(format!("Failed to run archive extractor: {e}"));
            }
        };
        if !output.status.success() {
            if created_target_dir {
                let _ = fs::remove_dir_all(&dest_dir);
            }
            if let Some(ref stage) = tar_stage_dir {
                let _ = fs::remove_dir_all(stage);
            }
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
        if let Some(ref stage) = tar_stage_dir {
            let staged_entries: Vec<String> = fs::read_dir(stage)
                .map_err(|e| format!("Failed to read extract staging folder: {e}"))?
                .flatten()
                .map(|entry| entry.path().to_string_lossy().into_owned())
                .collect();
            let move_res = if staged_entries.is_empty() {
                Ok(Vec::new())
            } else {
                copy_or_move_items_with_pairs(&staged_entries, parent, true, None)
            };
            let _ = fs::remove_dir_all(stage);
            move_res?;
        }
        destinations.push(dest_dir.to_string_lossy().into_owned());
    }
    Ok(destinations)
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

        let dests = extract_archives(&[zip_path.to_string_lossy().into_owned()], true).unwrap();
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

        let dests = extract_archives(&[zip_path.to_string_lossy().into_owned()], true).unwrap();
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
}
