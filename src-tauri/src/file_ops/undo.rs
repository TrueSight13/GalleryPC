use serde::Serialize;
use std::collections::HashSet;
use std::path::Path;

const MAX_UNDO_HISTORY: usize = 30;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum UndoActionKind {
    Delete,
    Rename,
    Move,
    Copy,
    CreateFolder,
}

// shortcut: in-memory Undo/Redo history (max 30 steps) resets on app restart; Recycle Bin restore depends on Windows Recycle Bin retention (virtual drives like G:\My Drive may not keep deleted items in Recycle Bin)
#[derive(Debug, Clone)]
pub enum UndoEntry {
    RecycleDelete {
        paths: Vec<String>,
        deleted_after_ts: i64,
    },
    Rename {
        pairs: Vec<(String, String)>, // (old_path, new_path)
    },
    Move {
        pairs: Vec<(String, String)>, // (src_path, dst_path)
    },
    Copy {
        created_paths: Vec<String>,
        trashed_after_ts: Option<i64>,
    },
    CreateFolder {
        path: String,
        trashed_after_ts: Option<i64>,
    },
}

impl UndoEntry {
    pub fn kind(&self) -> UndoActionKind {
        match self {
            Self::RecycleDelete { .. } => UndoActionKind::Delete,
            Self::Rename { .. } => UndoActionKind::Rename,
            Self::Move { .. } => UndoActionKind::Move,
            Self::Copy { .. } => UndoActionKind::Copy,
            Self::CreateFolder { .. } => UndoActionKind::CreateFolder,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoState {
    pub can_undo: bool,
    pub undo_kind: Option<UndoActionKind>,
    pub can_redo: bool,
    pub redo_kind: Option<UndoActionKind>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoRedoOutcome {
    pub action_kind: UndoActionKind,
    pub count: usize,
    pub renamed_pairs: Vec<(String, String)>,
    pub affected_paths: Vec<String>,
    pub state: UndoState,
}

pub struct UndoExecResult {
    pub action_kind: UndoActionKind,
    pub count: usize,
    pub renamed_pairs: Vec<(String, String)>,
    pub affected_paths: Vec<String>,
}

#[derive(Debug, Default)]
pub struct UndoManager {
    undo_stack: Vec<UndoEntry>,
    redo_stack: Vec<UndoEntry>,
}

impl UndoManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn push(&mut self, entry: UndoEntry) {
        self.undo_stack.push(entry);
        if self.undo_stack.len() > MAX_UNDO_HISTORY {
            let drain = self.undo_stack.len() - MAX_UNDO_HISTORY;
            self.undo_stack.drain(0..drain);
        }
        self.redo_stack.clear();
    }

    pub fn pop_undo(&mut self) -> Option<UndoEntry> {
        self.undo_stack.pop()
    }

    pub fn pop_redo(&mut self) -> Option<UndoEntry> {
        self.redo_stack.pop()
    }

    pub fn restore_undo(&mut self, entry: UndoEntry) {
        self.undo_stack.push(entry);
    }

    pub fn restore_redo(&mut self, entry: UndoEntry) {
        self.redo_stack.push(entry);
    }

    pub fn commit_undone(&mut self, entry: UndoEntry) {
        self.redo_stack.push(entry);
    }

    pub fn commit_redone(&mut self, entry: UndoEntry) {
        self.undo_stack.push(entry);
    }

    pub fn state(&self) -> UndoState {
        UndoState {
            can_undo: !self.undo_stack.is_empty(),
            undo_kind: self.undo_stack.last().map(UndoEntry::kind),
            can_redo: !self.redo_stack.is_empty(),
            redo_kind: self.redo_stack.last().map(UndoEntry::kind),
        }
    }
}

/// Pure matcher so Recycle Bin selection can be unit-tested without mutating the user's real Recycle Bin.
#[cfg(any(windows, target_os = "linux"))]
pub fn select_matching_trash_items(
    all_items: &[trash::TrashItem],
    target_paths: &[String],
    deleted_after_ts: i64,
) -> Vec<trash::TrashItem> {
    let min_ts = if deleted_after_ts > 0 {
        deleted_after_ts.saturating_sub(5)
    } else {
        i64::MIN
    };
    let mut used_ids: HashSet<std::ffi::OsString> = HashSet::new();
    let mut matched = Vec::new();

    for raw in target_paths {
        let key = crate::db::normalize_path(Path::new(raw)).to_lowercase();
        let best = all_items
            .iter()
            .filter(|item| {
                !used_ids.contains(&item.id)
                    && item.time_deleted >= min_ts
                    && crate::db::normalize_path(&item.original_path()).to_lowercase() == key
            })
            .max_by_key(|item| item.time_deleted);
        if let Some(item) = best {
            used_ids.insert(item.id.clone());
            matched.push(item.clone());
        }
    }
    matched
}

pub fn apply_undo(entry: &mut UndoEntry) -> Result<UndoExecResult, String> {
    match entry {
        UndoEntry::RecycleDelete {
            paths,
            deleted_after_ts,
        } => {
            let restored = super::restore_from_recycle_bin(paths, *deleted_after_ts)?;
            Ok(UndoExecResult {
                action_kind: UndoActionKind::Delete,
                count: restored,
                renamed_pairs: Vec::new(),
                affected_paths: paths.clone(),
            })
        }
        UndoEntry::Rename { pairs } => {
            let reversed: Vec<(String, String)> = pairs
                .iter()
                .rev()
                .map(|(old_p, new_p)| (new_p.clone(), old_p.clone()))
                .collect();
            super::rename_pairs_two_phase(&reversed)?;
            let mut affected = Vec::with_capacity(reversed.len() * 2);
            for (src, dst) in &reversed {
                affected.push(src.clone());
                affected.push(dst.clone());
            }
            Ok(UndoExecResult {
                action_kind: UndoActionKind::Rename,
                count: reversed.len(),
                renamed_pairs: reversed,
                affected_paths: affected,
            })
        }
        UndoEntry::Move { pairs } => {
            let reversed: Vec<(String, String)> = pairs
                .iter()
                .rev()
                .map(|(src, dst)| (dst.clone(), src.clone()))
                .collect();
            super::move_pairs_strict(&reversed)?;
            let mut affected = Vec::with_capacity(reversed.len() * 2);
            for (src, dst) in &reversed {
                affected.push(src.clone());
                affected.push(dst.clone());
            }
            Ok(UndoExecResult {
                action_kind: UndoActionKind::Move,
                count: reversed.len(),
                renamed_pairs: reversed,
                affected_paths: affected,
            })
        }
        UndoEntry::Copy {
            created_paths,
            trashed_after_ts,
        } => {
            let before_ts = crate::db::now_unix_secs().saturating_sub(2);
            let trashed = super::delete_items_returning_existing(created_paths, false)?;
            if trashed.is_empty() {
                return Err("Copied files no longer exist".to_string());
            }
            *trashed_after_ts = Some(before_ts);
            Ok(UndoExecResult {
                action_kind: UndoActionKind::Copy,
                count: trashed.len(),
                renamed_pairs: Vec::new(),
                affected_paths: trashed,
            })
        }
        UndoEntry::CreateFolder {
            path,
            trashed_after_ts,
        } => {
            let before_ts = crate::db::now_unix_secs().saturating_sub(2);
            let went_to_trash = super::undo_create_folder(Path::new(path))?;
            *trashed_after_ts = if went_to_trash { Some(before_ts) } else { None };
            Ok(UndoExecResult {
                action_kind: UndoActionKind::CreateFolder,
                count: 1,
                renamed_pairs: Vec::new(),
                affected_paths: vec![path.clone()],
            })
        }
    }
}

pub fn apply_redo(entry: &mut UndoEntry) -> Result<UndoExecResult, String> {
    match entry {
        UndoEntry::RecycleDelete {
            paths,
            deleted_after_ts,
        } => {
            let before_ts = crate::db::now_unix_secs().saturating_sub(2);
            let trashed = super::delete_items_returning_existing(paths, false)?;
            if trashed.is_empty() {
                return Err("Cannot redo delete: items no longer exist".to_string());
            }
            *deleted_after_ts = before_ts;
            Ok(UndoExecResult {
                action_kind: UndoActionKind::Delete,
                count: trashed.len(),
                renamed_pairs: Vec::new(),
                affected_paths: trashed,
            })
        }
        UndoEntry::Rename { pairs } => {
            super::rename_pairs_two_phase(pairs)?;
            let mut affected = Vec::with_capacity(pairs.len() * 2);
            for (src, dst) in pairs.iter() {
                affected.push(src.clone());
                affected.push(dst.clone());
            }
            Ok(UndoExecResult {
                action_kind: UndoActionKind::Rename,
                count: pairs.len(),
                renamed_pairs: pairs.clone(),
                affected_paths: affected,
            })
        }
        UndoEntry::Move { pairs } => {
            super::move_pairs_strict(pairs)?;
            let mut affected = Vec::with_capacity(pairs.len() * 2);
            for (src, dst) in pairs.iter() {
                affected.push(src.clone());
                affected.push(dst.clone());
            }
            Ok(UndoExecResult {
                action_kind: UndoActionKind::Move,
                count: pairs.len(),
                renamed_pairs: pairs.clone(),
                affected_paths: affected,
            })
        }
        UndoEntry::Copy {
            created_paths,
            trashed_after_ts,
        } => {
            let restored =
                super::restore_from_recycle_bin(created_paths, trashed_after_ts.unwrap_or(0))?;
            *trashed_after_ts = None;
            Ok(UndoExecResult {
                action_kind: UndoActionKind::Copy,
                count: restored,
                renamed_pairs: Vec::new(),
                affected_paths: created_paths.clone(),
            })
        }
        UndoEntry::CreateFolder {
            path,
            trashed_after_ts,
        } => {
            let p = Path::new(path);
            if p.exists() {
                return Err("Cannot redo: folder already exists".to_string());
            }
            if let Some(ts) = *trashed_after_ts {
                super::restore_from_recycle_bin(std::slice::from_ref(path), ts)?;
                *trashed_after_ts = None;
            } else {
                std::fs::create_dir_all(p)
                    .map_err(|e| format!("Failed to recreate folder: {e}"))?;
            }
            Ok(UndoExecResult {
                action_kind: UndoActionKind::CreateFolder,
                count: 1,
                renamed_pairs: Vec::new(),
                affected_paths: vec![path.clone()],
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;

    fn make_temp_dir(prefix: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "gallerypc_undo_{prefix}_{}",
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn test_undo_redo_rename_move_create_folder_and_conflict_guard() {
        let root = make_temp_dir("lifecycle");
        let a = root.join("a.jpg");
        let b = root.join("b.jpg");
        fs::write(&a, b"alpha").unwrap();
        fs::write(&b, b"beta").unwrap();

        // 1. Rename swap Undo & Redo
        let mut rename_entry = UndoEntry::Rename {
            pairs: vec![
                (a.to_string_lossy().into_owned(), b.to_string_lossy().into_owned()),
                (b.to_string_lossy().into_owned(), a.to_string_lossy().into_owned()),
            ],
        };
        apply_redo(&mut rename_entry).unwrap();
        assert_eq!(fs::read(&a).unwrap(), b"beta");
        assert_eq!(fs::read(&b).unwrap(), b"alpha");
        apply_undo(&mut rename_entry).unwrap();
        assert_eq!(fs::read(&a).unwrap(), b"alpha");
        assert_eq!(fs::read(&b).unwrap(), b"beta");

        // 2. Move Undo & Redo + non-overwrite guard
        let dst_dir = root.join("sub");
        fs::create_dir_all(&dst_dir).unwrap();
        let moved_a = dst_dir.join("a.jpg");
        fs::rename(&a, &moved_a).unwrap();
        let mut move_entry = UndoEntry::Move {
            pairs: vec![(
                a.to_string_lossy().into_owned(),
                moved_a.to_string_lossy().into_owned(),
            )],
        };
        // Place a conflicting file at `a` -> Undo must refuse to overwrite
        fs::write(&a, b"blocker").unwrap();
        assert!(apply_undo(&mut move_entry).is_err());
        assert_eq!(fs::read(&a).unwrap(), b"blocker");
        assert_eq!(fs::read(&moved_a).unwrap(), b"alpha");
        fs::remove_file(&a).unwrap();

        apply_undo(&mut move_entry).unwrap();
        assert_eq!(fs::read(&a).unwrap(), b"alpha");
        assert!(!moved_a.exists());
        apply_redo(&mut move_entry).unwrap();
        assert_eq!(fs::read(&moved_a).unwrap(), b"alpha");

        // 3. CreateFolder (empty folder removes cleanly without Recycle Bin & recreates on Redo)
        let new_dir = root.join("EmptyFolder");
        fs::create_dir(&new_dir).unwrap();
        let mut mkdir_entry = UndoEntry::CreateFolder {
            path: new_dir.to_string_lossy().into_owned(),
            trashed_after_ts: None,
        };
        apply_undo(&mut mkdir_entry).unwrap();
        assert!(!new_dir.exists());
        apply_redo(&mut mkdir_entry).unwrap();
        assert!(new_dir.is_dir());

        // 4. UndoManager history limit & redo clear on push
        let mut mgr = UndoManager::new();
        for i in 0..35 {
            mgr.push(UndoEntry::CreateFolder {
                path: format!(r"C:\tmp\f{i}"),
                trashed_after_ts: None,
            });
        }
        let mut popped = 0;
        while mgr.pop_undo().is_some() {
            popped += 1;
        }
        assert_eq!(popped, MAX_UNDO_HISTORY);

        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(any(windows, target_os = "linux"))]
    #[test]
    fn test_select_matching_trash_items_picks_latest_after_ts() {
        let items = vec![
            trash::TrashItem {
                id: "old".into(),
                name: "pic.jpg".into(),
                original_parent: PathBuf::from(r"D:\Photos"),
                time_deleted: 100,
            },
            trash::TrashItem {
                id: "new".into(),
                name: "pic.jpg".into(),
                original_parent: PathBuf::from(r"D:\Photos"),
                time_deleted: 200,
            },
        ];
        let matched = select_matching_trash_items(&items, &[r"d:\photos\PIC.JPG".to_string()], 198);
        assert_eq!(matched.len(), 1);
        assert_eq!(matched[0].id, "new");
        let empty = select_matching_trash_items(&items, &[r"D:\Photos\pic.jpg".to_string()], 500);
        assert!(empty.is_empty());
    }
}
