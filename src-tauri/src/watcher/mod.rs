use notify::{recommended_watcher, Event, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

const WATCHER_DEBOUNCE: Duration = Duration::from_millis(350);
const WATCHER_MAX_WAIT: Duration = Duration::from_secs(2);
const WATCHER_MAX_BATCH: usize = 2000;

use crate::db::{is_subpath_or_equal, WatchedFolder};
use crate::scanner::{fast_index_folder, trigger_background_enrichment};

struct WatcherInner {
    watcher: Option<RecommendedWatcher>,
    watched_paths: HashSet<PathBuf>,
    folders: Vec<WatchedFolder>,
}

pub struct FolderWatcher {
    inner: Arc<Mutex<WatcherInner>>,
}

impl FolderWatcher {
    pub fn start(db_path: PathBuf, app_handle: AppHandle) -> Self {
        let (tx, rx) = mpsc::channel::<notify::Result<Event>>();

        let watcher = recommended_watcher(move |res| {
            let _ = tx.send(res);
        })
        .ok();

        let inner = Arc::new(Mutex::new(WatcherInner {
            watcher,
            watched_paths: HashSet::new(),
            folders: Vec::new(),
        }));

        let inner_bg = Arc::clone(&inner);
        thread::Builder::new()
            .name("folder-watcher-debounce".to_string())
            .spawn(move || {
                let mut dirty_paths: Vec<PathBuf> = Vec::new();
                let mut first_dirty_at: Option<Instant> = None;
                loop {
                    let msg = if dirty_paths.is_empty() {
                        match rx.recv() {
                            Ok(ev) => Some(ev),
                            Err(_) => return,
                        }
                    } else {
                        let remaining_max = first_dirty_at
                            .map(|t| WATCHER_MAX_WAIT.saturating_sub(t.elapsed()))
                            .unwrap_or(WATCHER_DEBOUNCE);
                        let wait = WATCHER_DEBOUNCE.min(remaining_max);
                        if wait.is_zero() {
                            Self::flush_dirty(&db_path, &app_handle, &inner_bg, &mut dirty_paths);
                            first_dirty_at = None;
                            continue;
                        }
                        match rx.recv_timeout(wait) {
                            Ok(ev) => Some(ev),
                            Err(mpsc::RecvTimeoutError::Timeout) => {
                                Self::flush_dirty(&db_path, &app_handle, &inner_bg, &mut dirty_paths);
                                first_dirty_at = None;
                                None
                            }
                            Err(mpsc::RecvTimeoutError::Disconnected) => return,
                        }
                    };

                    if let Some(Ok(event)) = msg {
                        if first_dirty_at.is_none() && !event.paths.is_empty() {
                            first_dirty_at = Some(Instant::now());
                        }
                        for p in event.paths {
                            dirty_paths.push(p);
                        }
                        if dirty_paths.len() >= WATCHER_MAX_BATCH
                            || first_dirty_at.is_some_and(|t| t.elapsed() >= WATCHER_MAX_WAIT)
                        {
                            Self::flush_dirty(&db_path, &app_handle, &inner_bg, &mut dirty_paths);
                            first_dirty_at = None;
                        }
                    }
                }
            })
            .expect("failed to spawn watcher debounce thread");

        Self { inner }
    }

    fn flush_dirty(
        db_path: &Path,
        app_handle: &AppHandle,
        inner: &Arc<Mutex<WatcherInner>>,
        dirty_paths: &mut Vec<PathBuf>,
    ) {
        if dirty_paths.is_empty() {
            return;
        }
        let folders = {
            let guard = inner.lock().unwrap_or_else(|e| e.into_inner());
            guard.folders.clone()
        };

        let mut affected_ids = HashSet::new();
        for changed in dirty_paths.drain(..) {
            let changed_str = changed.to_string_lossy();
            for f in &folders {
                if is_subpath_or_equal(&changed_str, &f.path) {
                    affected_ids.insert(f.id.clone());
                }
            }
        }

        let mut changed_any = false;
        for f in folders {
            if affected_ids.contains(&f.id) {
                if let Ok(summary) = fast_index_folder(db_path, &f.id, Path::new(&f.path)) {
                    if summary.upserted > 0 || summary.removed > 0 {
                        changed_any = true;
                    }
                }
            }
        }

        if changed_any {
            let _ = app_handle.emit("library-updated", ());
            trigger_background_enrichment(db_path.to_path_buf(), Some(app_handle.clone()));
        }
    }

    pub fn sync_watched_paths(&self, folders: &[WatchedFolder]) {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.folders = folders.to_vec();

        let desired: HashSet<PathBuf> = folders
            .iter()
            .map(|f| PathBuf::from(&f.path))
            .filter(|p| p.exists() && p.is_dir())
            .collect();

        let current = guard.watched_paths.clone();
        let to_remove: Vec<PathBuf> = current.difference(&desired).cloned().collect();
        let to_add: Vec<PathBuf> = desired.difference(&current).cloned().collect();

        let WatcherInner {
            ref mut watcher,
            ref mut watched_paths,
            ..
        } = *guard;

        if let Some(watcher) = watcher.as_mut() {
            for p in to_remove {
                let _ = watcher.unwatch(&p);
                watched_paths.remove(&p);
            }
            for p in to_add {
                if watcher.watch(&p, RecursiveMode::Recursive).is_ok() {
                    watched_paths.insert(p);
                }
            }
        }
    }
}
