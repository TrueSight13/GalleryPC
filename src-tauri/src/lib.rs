use percent_encoding::percent_decode_str;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

pub mod commands;
pub mod db;
pub mod file_ops;
pub mod scanner;
pub mod thumbnails;
pub mod watcher;
pub mod win32;

use thumbnails::ThumbnailService;
use watcher::FolderWatcher;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchTarget {
    pub kind: String,
    pub path: String,
}

#[derive(Debug, Clone, Default)]
pub struct ViewerBatchState {
    pub next_id: u64,
    pub active_batch_window: Option<String>,
    pub pending_paths: Vec<String>,
    pub batch_open: bool,
    pub generation: u64,
    pub window_paths: HashMap<String, Vec<String>>,
}

/// Shared application state managed by Tauri.
pub struct AppState {
    pub db_path: PathBuf,
    pub thumb_cache_dir: PathBuf,
    pub thumbnail_service: Arc<ThumbnailService>,
    pub watcher: FolderWatcher,
    pub launch_target: Mutex<Option<LaunchTarget>>,
    pub viewer_batch: Mutex<ViewerBatchState>,
    pub undo_manager: Mutex<file_ops::undo::UndoManager>,
    pub bg_scan_started: AtomicBool,
}

const VIEWER_BATCH_WINDOW_MS: u64 = 250;

pub fn parse_launch_args(args: &[String]) -> (Vec<String>, Vec<String>) {
    let mut files = Vec::new();
    let mut folders = Vec::new();
    let mut seen_files = HashSet::new();
    let mut seen_folders = HashSet::new();

    for arg in args.iter().skip(1) {
        let mut trimmed = arg.trim().trim_matches('"').to_string();
        if trimmed.is_empty() || trimmed.starts_with('-') {
            continue;
        }
        if trimmed.len() == 2 && trimmed.ends_with(':') {
            trimmed.push('\\');
        }
        let p = PathBuf::from(&trimmed);
        if p.is_dir() {
            let canonical = std::fs::canonicalize(&p).unwrap_or(p);
            let norm = db::normalize_path(&canonical);
            let key = db::normalize_path_key(&norm);
            if seen_folders.insert(key) {
                folders.push(norm);
            }
        } else if scanner::is_supported_media_file(&p) {
            let canonical = std::fs::canonicalize(&p).unwrap_or(p);
            let norm = db::normalize_path(&canonical);
            let key = db::normalize_path_key(&norm);
            if seen_files.insert(key) {
                files.push(norm);
            }
        }
    }

    (files, folders)
}

fn focus_window(win: &tauri::WebviewWindow) {
    let _ = win.unminimize();
    let _ = win.show();
    let _ = win.set_focus();
}

pub fn ensure_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        focus_window(&win);
        return;
    }

    let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("GalleryPC")
        .inner_size(1360.0, 860.0)
        .min_inner_size(960.0, 600.0)
        .center()
        .disable_drag_drop_handler();

    if let Ok(main_win) = builder.build() {
        focus_window(&main_win);

        // Install unified Win32 OLE IDropTarget supporting both File Explorer (CF_HDROP)
        // and Web Browser image drops (HTML Format / UniformResourceLocatorW / URLs).
        #[cfg(windows)]
        if let Ok(hwnd) = main_win.hwnd() {
            let hwnd_raw = hwnd.0 as isize;
            let app_h1 = app.clone();
            let _ = main_win.run_on_main_thread(move || {
                win32::drop_target::install_unified_drop_target(app_h1, hwnd_raw);
            });
            // Re-scan child HWNDs once WebView2 finishes spawning Chrome_RenderWidgetHostHWND
            let app_h2 = app.clone();
            let win_clone = main_win.clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(800));
                let app_h3 = app_h2.clone();
                let _ = win_clone.run_on_main_thread(move || {
                    win32::drop_target::install_unified_drop_target(app_h3, hwnd_raw);
                });
            });
        }

        // Start background 2-phase incremental scan once when main library window is opened
        let state = app.state::<AppState>();
        if !state.bg_scan_started.swap(true, Ordering::SeqCst) {
            let db_path = state.db_path.clone();
            let handle = app.clone();
            std::thread::spawn(move || {
                if scanner::fast_index_all_folders(&db_path).is_ok() {
                    let _ = handle.emit_to("main", "library-updated", ());
                    scanner::trigger_background_enrichment(db_path, Some(handle));
                }
            });
        }
    }
}

const VIEWER_DEFAULT_WIDTH: f64 = 1200.0;
const VIEWER_DEFAULT_HEIGHT: f64 = 800.0;
const VIEWER_CASCADE_STEP: f64 = 32.0;

fn find_existing_single_file_viewer(
    window_paths: &HashMap<String, Vec<String>>,
    incoming: &[String],
) -> Option<String> {
    if incoming.len() != 1 {
        return None;
    }
    let target_key = db::normalize_path_key(&incoming[0]);
    window_paths.iter().find_map(|(label, paths)| {
        if paths.len() == 1 && db::normalize_path_key(&paths[0]) == target_key {
            Some(label.clone())
        } else {
            None
        }
    })
}

fn compute_cascade_position(
    prev_logical_pos: (f64, f64),
    win_size: (f64, f64),
    work_area: (f64, f64, f64, f64),
) -> (f64, f64) {
    let next_x = prev_logical_pos.0 + VIEWER_CASCADE_STEP;
    let next_y = prev_logical_pos.1 + VIEWER_CASCADE_STEP;
    if next_x + win_size.0 > work_area.0 + work_area.2
        || next_y + win_size.1 > work_area.1 + work_area.3
    {
        (work_area.0 + 48.0, work_area.1 + 48.0)
    } else {
        (next_x, next_y)
    }
}

fn viewer_window_title(paths: &[String]) -> String {
    if paths.len() == 1 {
        if let Some(name) = Path::new(&paths[0]).file_name() {
            let s = name.to_string_lossy();
            if !s.is_empty() {
                return format!("{s} - GalleryPC");
            }
        }
    }
    "GalleryPC".to_string()
}

pub fn create_viewer_window(
    app: &AppHandle,
    label: &str,
    title: &str,
    prev_label: Option<&str>,
) {
    let mut builder = WebviewWindowBuilder::new(
        app,
        label,
        WebviewUrl::App("index.html?window=viewer".into()),
    )
    .title(title)
    .inner_size(VIEWER_DEFAULT_WIDTH, VIEWER_DEFAULT_HEIGHT)
    .min_inner_size(720.0, 500.0)
    .disable_drag_drop_handler();

    let cascade_pos = prev_label
        .and_then(|pl| app.get_webview_window(pl))
        .and_then(|prev_win| {
            let scale = prev_win.scale_factor().ok()?;
            if scale <= 0.0 {
                return None;
            }
            let pos = prev_win.outer_position().ok()?;
            let prev_logical = (pos.x as f64 / scale, pos.y as f64 / scale);
            let monitor = prev_win.current_monitor().ok().flatten()?;
            let m_scale = monitor.scale_factor();
            if m_scale <= 0.0 {
                return None;
            }
            let m_pos = monitor.position();
            let m_size = monitor.size();
            let work_area = (
                m_pos.x as f64 / m_scale,
                m_pos.y as f64 / m_scale,
                m_size.width as f64 / m_scale,
                m_size.height as f64 / m_scale,
            );
            Some(compute_cascade_position(
                prev_logical,
                (VIEWER_DEFAULT_WIDTH, VIEWER_DEFAULT_HEIGHT),
                work_area,
            ))
        });

    if let Some((nx, ny)) = cascade_pos {
        builder = builder.position(nx, ny);
    } else {
        builder = builder.center();
    }

    if let Ok(viewer_win) = builder.build() {
        focus_window(&viewer_win);
    }
}

pub fn enqueue_viewer_files(app: &AppHandle, incoming: Vec<String>) {
    if incoming.is_empty() {
        return;
    }

    enum EnqueueAction {
        FocusExisting(String),
        CreateNew {
            label: String,
            title: String,
            prev_label: Option<String>,
            paths: Vec<String>,
            generation: u64,
        },
        MergedBatch {
            label: String,
            should_reset_title: bool,
            generation: u64,
        },
    }

    let action = {
        let state = app.state::<AppState>();
        let mut batch = match state.viewer_batch.lock() {
            Ok(g) => g,
            Err(_) => return,
        };

        batch
            .window_paths
            .retain(|label, _| app.get_webview_window(label).is_some());
        if let Some(ref active) = batch.active_batch_window {
            if app.get_webview_window(active).is_none() {
                batch.active_batch_window = None;
                batch.batch_open = false;
            }
        }

        if !batch.batch_open {
            // shortcut: dedupes by the viewer window's initially opened file path(s) rather than live arrow-navigated index
            if let Some(existing_label) =
                find_existing_single_file_viewer(&batch.window_paths, &incoming)
            {
                EnqueueAction::FocusExisting(existing_label)
            } else {
                let prev_label = batch
                    .window_paths
                    .keys()
                    .max_by_key(|label| {
                        label
                            .strip_prefix("viewer-")
                            .and_then(|n| n.parse::<u64>().ok())
                            .unwrap_or(0)
                    })
                    .cloned();
                batch.next_id += 1;
                let label = format!("viewer-{}", batch.next_id);
                let title = viewer_window_title(&incoming);
                batch.active_batch_window = Some(label.clone());
                batch.pending_paths = incoming.clone();
                batch.batch_open = true;
                batch.generation = batch.generation.wrapping_add(1);
                batch.window_paths.insert(label.clone(), incoming.clone());
                EnqueueAction::CreateNew {
                    label,
                    title,
                    prev_label,
                    paths: incoming,
                    generation: batch.generation,
                }
            }
        } else {
            let target_label = match batch.active_batch_window.clone() {
                Some(l) => l,
                None => return,
            };
            let mut existing_keys: HashSet<String> = batch
                .pending_paths
                .iter()
                .map(|p| db::normalize_path_key(p))
                .collect();
            for p in incoming {
                let key = db::normalize_path_key(&p);
                if existing_keys.insert(key) {
                    batch.pending_paths.push(p);
                }
            }
            let updated = batch.pending_paths.clone();
            batch.window_paths.insert(target_label.clone(), updated.clone());
            batch.generation = batch.generation.wrapping_add(1);
            EnqueueAction::MergedBatch {
                label: target_label,
                should_reset_title: updated.len() >= 2,
                generation: batch.generation,
            }
        }
    };

    let my_gen = match action {
        EnqueueAction::FocusExisting(existing_label) => {
            if let Some(win) = app.get_webview_window(&existing_label) {
                focus_window(&win);
            }
            return;
        }
        EnqueueAction::CreateNew {
            label,
            title,
            prev_label,
            paths,
            generation,
        } => {
            create_viewer_window(app, &label, &title, prev_label.as_deref());
            let _ = app.emit_to(&label, "viewer-open-files", paths);
            generation
        }
        EnqueueAction::MergedBatch {
            label,
            should_reset_title,
            generation,
        } => {
            if let Some(win) = app.get_webview_window(&label) {
                if should_reset_title {
                    let _ = win.set_title("GalleryPC");
                }
                focus_window(&win);
            }
            generation
        }
    };

    let app_handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(VIEWER_BATCH_WINDOW_MS));
        let settled_to_emit = {
            let state = app_handle.state::<AppState>();
            let mut batch = match state.viewer_batch.lock() {
                Ok(g) => g,
                Err(_) => return,
            };
            if batch.generation != my_gen {
                return;
            }
            batch.batch_open = false;
            let Some(target) = batch.active_batch_window.take() else {
                return;
            };
            let settled = batch.pending_paths.clone();
            if app_handle.get_webview_window(&target).is_some() {
                batch.window_paths.insert(target.clone(), settled.clone());
                if settled.len() >= 2 {
                    Some((target, settled))
                } else {
                    None
                }
            } else {
                batch.window_paths.remove(&target);
                None
            }
        };

        if let Some((target, paths)) = settled_to_emit {
            if let Some(win) = app_handle.get_webview_window(&target) {
                let _ = win.set_title("GalleryPC");
            }
            let _ = app_handle.emit_to(&target, "viewer-open-files", paths);
        }
    });
}

fn build_thumb_response(status: u16, content_type: &str, body: Vec<u8>) -> tauri::http::Response<Vec<u8>> {
    let mut builder = tauri::http::Response::builder()
        .status(status)
        .header("Content-Type", content_type);
    if status == 200 {
        builder = builder.header("Cache-Control", "public, max-age=31536000, immutable");
    } else {
        builder = builder.header("Cache-Control", "no-store");
    }
    builder
        .body(body)
        .unwrap_or_else(|_| tauri::http::Response::new(Vec::new()))
}

fn parse_thumb_hints(query: Option<&str>) -> (Option<u64>, Option<u64>) {
    let mut size: Option<u64> = None;
    let mut mtime: Option<u64> = None;
    if let Some(q) = query {
        for pair in q.split('&') {
            if let Some((k, v)) = pair.split_once('=') {
                match k {
                    "s" => size = v.parse::<u64>().ok(),
                    "m" => mtime = v.parse::<u64>().ok(),
                    _ => {}
                }
            }
        }
    }
    (size, mtime)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let (files, folders) = parse_launch_args(&argv);
            if !files.is_empty() {
                enqueue_viewer_files(app, files);
            } else if let Some(folder_path) = folders.into_iter().next() {
                let main_existed = app.get_webview_window("main").is_some();
                if !main_existed {
                    if let Ok(mut guard) = app.state::<AppState>().launch_target.lock() {
                        *guard = Some(LaunchTarget {
                            kind: "folder".to_string(),
                            path: folder_path.clone(),
                        });
                    }
                }
                ensure_main_window(app);
                if main_existed {
                    let _ = app.emit_to("main", "open-temp-folder", folder_path);
                }
            } else {
                ensure_main_window(app);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .register_asynchronous_uri_scheme_protocol("thumb", |ctx, request, responder| {
            let raw_path = request.uri().path();
            let trimmed = raw_path.trim_start_matches('/');
            let decoded = percent_decode_str(trimmed).decode_utf8_lossy().into_owned();
            let file_path = PathBuf::from(decoded);
            let is_media_ext = file_path
                .extension()
                .and_then(|e| e.to_str())
                .and_then(|ext| scanner::classify_media_ext(&ext.to_lowercase()))
                .is_some();
            if !is_media_ext {
                responder.respond(build_thumb_response(
                    403,
                    "text/plain",
                    b"Unsupported media type".to_vec(),
                ));
                return;
            }
            let (hint_size, hint_mtime) = parse_thumb_hints(request.uri().query());

            let state = ctx.app_handle().state::<AppState>();
            if let Some(cached) =
                state
                    .thumbnail_service
                    .try_read_fast(&file_path, hint_size, hint_mtime)
            {
                responder.respond(build_thumb_response(200, "image/jpeg", cached));
                return;
            }

            state
                .thumbnail_service
                .request_async(file_path, hint_size, hint_mtime, move |res| match res {
                    Ok(bytes) => {
                        responder.respond(build_thumb_response(200, "image/jpeg", bytes));
                    }
                    Err(err) => {
                        responder.respond(build_thumb_response(
                            503,
                            "text/plain",
                            err.into_bytes(),
                        ));
                    }
                });
        })
        .setup(|app| {
            let data_dir = app
                .path()
                .app_local_data_dir()
                .map_err(|e| format!("Failed to resolve app_local_data_dir: {e}"))?;

            std::fs::create_dir_all(&data_dir)?;

            let thumb_cache_dir = data_dir.join("thumb_cache");
            std::fs::create_dir_all(&thumb_cache_dir)?;

            let db_path = data_dir.join("gallery_pc.db");
            db::init_db(&db_path)?;

            let thumbnail_service = Arc::new(ThumbnailService::new(thumb_cache_dir.clone()));
            let watcher = FolderWatcher::start(db_path.clone(), app.handle().clone());

            let initial_folders = {
                let conn = db::open_connection(&db_path)?;
                db::list_watched_folders(&conn)?
            };
            watcher.sync_watched_paths(&initial_folders);

            let raw_args: Vec<String> = std::env::args().collect();
            let (launch_files, launch_folders) = parse_launch_args(&raw_args);
            let launch_target = if launch_files.is_empty() {
                launch_folders.into_iter().next().map(|path| LaunchTarget {
                    kind: "folder".to_string(),
                    path,
                })
            } else {
                None
            };

            app.manage(AppState {
                db_path: db_path.clone(),
                thumb_cache_dir,
                thumbnail_service,
                watcher,
                launch_target: Mutex::new(launch_target),
                viewer_batch: Mutex::new(ViewerBatchState::default()),
                undo_manager: Mutex::new(file_ops::undo::UndoManager::new()),
                bg_scan_started: AtomicBool::new(false),
            });

            if !launch_files.is_empty() {
                enqueue_viewer_files(app.handle(), launch_files);
            } else {
                ensure_main_window(app.handle());
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Destroyed = event {
                let label = window.label();
                if label == "main" {
                    #[cfg(windows)]
                    win32::drop_target::clear_registered_drop_targets();
                } else if label.starts_with("viewer-") {
                    let state = window.app_handle().state::<AppState>();
                    let Ok(mut batch) = state.viewer_batch.lock() else {
                        return;
                    };
                    batch.window_paths.remove(label);
                    if batch.active_batch_window.as_deref() == Some(label) {
                        batch.active_batch_window = None;
                        batch.batch_open = false;
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_info,
            commands::clear_thumbnail_cache,
            commands::list_watched_folders,
            commands::add_watched_folders,
            commands::remove_watched_folder,
            commands::reorder_watched_folders,
            commands::rescan_folders,
            commands::list_folder_children,
            commands::query_media,
            commands::query_temp_folder,
            commands::toggle_favorite,
            commands::clipboard_copy,
            commands::clipboard_cut,
            commands::clipboard_has_files,
            commands::clipboard_check_paste_conflicts,
            commands::clipboard_paste,
            commands::file_create_folder,
            commands::file_rename,
            commands::file_rename_batch,
            commands::file_delete,
            commands::get_undo_state,
            commands::undo_last_action,
            commands::redo_last_action,
            commands::file_check_conflicts,
            commands::file_move_or_copy,
            commands::win_reveal_in_explorer,
            commands::win_open_properties,
            commands::win_open_default_app,
            commands::win_set_wallpaper,
            commands::win_print_file,
            commands::win_start_file_drag,
            commands::take_launch_target,
            commands::get_viewer_files,
            commands::list_sibling_media,
            commands::list_specific_media,
            commands::exit_app,
            commands::win_get_default_app_status,
            commands::win_register_default_app,
            commands::filter_existing_dirs,
            commands::file_save_bytes_to_folder,
            commands::file_download_url_to_folder,
            commands::file_cleanup_staged,
            commands::file_extract_archives,
            commands::file_commit_extract_stage,
            commands::video_trim,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_launch_args_collects_multiple_files_and_deduplicates() {
        let dir = std::env::temp_dir().join(format!(
            "gallerypc_launch_test_{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let f1 = dir.join("img_10.jpg");
        let f2 = dir.join("img_2.png");
        let txt = dir.join("notes.txt");
        std::fs::write(&f1, b"fakejpg").unwrap();
        std::fs::write(&f2, b"fakepng").unwrap();
        std::fs::write(&txt, b"text").unwrap();

        let args = vec![
            "gallery-pc.exe".to_string(),
            "--some-flag".to_string(),
            f1.to_string_lossy().into_owned(),
            f2.to_string_lossy().into_owned(),
            f1.to_string_lossy().to_uppercase(),
            txt.to_string_lossy().into_owned(),
            dir.to_string_lossy().into_owned(),
        ];

        let (files, folders) = parse_launch_args(&args);
        assert_eq!(files.len(), 2);
        assert_eq!(folders.len(), 1);

        let db_path = dir.join("test.db");
        db::init_db(&db_path).unwrap();
        let items = scanner::list_specific_media_items(&db_path, &files).unwrap();
        assert_eq!(items.len(), 2);
        // Natural sort: img_2.png before img_10.jpg
        assert_eq!(items[0].name, "img_2.png");
        assert_eq!(items[1].name, "img_10.jpg");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_multi_viewer_dedup_cascade_and_title() {
        let mut window_paths = HashMap::new();
        window_paths.insert(
            "viewer-1".to_string(),
            vec![r"D:\Photos\Summer\img_1.jpg".to_string()],
        );
        window_paths.insert(
            "viewer-2".to_string(),
            vec![
                r"D:\Photos\Summer\a.jpg".to_string(),
                r"D:\Photos\Summer\b.jpg".to_string(),
            ],
        );

        assert_eq!(
            find_existing_single_file_viewer(
                &window_paths,
                &[r"d:\photos\summer\IMG_1.JPG".to_string()]
            ),
            Some("viewer-1".to_string())
        );
        assert_eq!(
            find_existing_single_file_viewer(&window_paths, &[r"D:\Photos\Summer\a.jpg".to_string()]),
            None
        );
        assert_eq!(
            find_existing_single_file_viewer(&window_paths, &[r"D:\Photos\Other\img_9.jpg".to_string()]),
            None
        );

        assert_eq!(
            compute_cascade_position((100.0, 80.0), (1200.0, 800.0), (0.0, 0.0, 1920.0, 1080.0)),
            (132.0, 112.0)
        );
        assert_eq!(
            compute_cascade_position((700.0, 260.0), (1200.0, 800.0), (0.0, 0.0, 1920.0, 1080.0)),
            (48.0, 48.0)
        );

        assert_eq!(
            viewer_window_title(&[r"D:\Photos\photo.jpg".to_string()]),
            "photo.jpg - GalleryPC"
        );
        assert_eq!(
            viewer_window_title(&[r"D:\Photos\a.jpg".to_string(), r"D:\Photos\b.jpg".to_string()]),
            "GalleryPC"
        );
    }
}
