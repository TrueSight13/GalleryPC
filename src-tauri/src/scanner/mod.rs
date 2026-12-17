use chrono::{Local, NaiveDateTime, TimeZone};
use exif::{In, Reader, Tag};
use image::ImageReader;
use rusqlite::params;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{Cursor, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc};
use std::thread;
use std::time::{Duration, Instant, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;
use walkdir::WalkDir;

use crate::db::{
    batch_update_metadata, fetch_pending_metadata_items, list_watched_folders, normalize_path,
    normalize_path_key, now_unix_secs, open_connection, MetadataUpdate, PendingMetadataItem,
};
use crate::win32::{init_com_sta, read_shell_properties, ExplorerFolderOrder, ExplorerSortKey};

const IMAGE_EXTS: &[&str] = &[
    "jpg", "jpeg", "png", "webp", "gif", "bmp", "avif", "ico", "tif", "tiff", "heic", "heif",
    "dng", "cr2", "cr3", "nef", "arw", "raf", "orf", "rw2",
];

const VIDEO_EXTS: &[&str] = &[
    "mp4", "m4v", "webm", "mov", "mkv", "avi", "wmv", "flv", "ts", "3gp",
];

const WEB_FAST_IMAGE_EXTS: &[&str] = &["png", "webp", "gif", "bmp", "ico", "avif"];
const EXIF_FAST_IMAGE_EXTS: &[&str] = &["jpg", "jpeg", "tif", "tiff"];
const MP4_FAST_VIDEO_EXTS: &[&str] = &["mp4", "m4v", "mov", "3gp"];

static ENRICH_RUNNING: AtomicBool = AtomicBool::new(false);
static ENRICH_DIRTY: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanSummary {
    pub folder_id: String,
    pub total_files: usize,
    pub upserted: usize,
    pub removed: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanProgress {
    pub active: bool,
    pub processed: usize,
    pub total: usize,
}

pub fn classify_media_ext(ext_lower: &str) -> Option<&'static str> {
    if IMAGE_EXTS.contains(&ext_lower) {
        Some("image")
    } else if VIDEO_EXTS.contains(&ext_lower) {
        Some("video")
    } else {
        None
    }
}

pub fn is_supported_media_file(path: &Path) -> bool {
    if !path.is_file() {
        return false;
    }
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    classify_media_ext(&ext.to_lowercase()).is_some()
}

fn load_favorite_keys(db_path: &Path) -> HashSet<String> {
    open_connection(db_path)
        .ok()
        .and_then(|conn| {
            let mut stmt = conn.prepare("SELECT path FROM favorites").ok()?;
            let rows = stmt
                .query_map([], |row| row.get::<_, String>(0))
                .ok()?;
            let mut set = HashSet::new();
            for r in rows.flatten() {
                set.insert(r);
            }
            Some(set)
        })
        .unwrap_or_default()
}

fn build_loose_media_item(
    p: &Path,
    parent_norm: &str,
    fav_set: &HashSet<String>,
) -> Option<crate::db::MediaItem> {
    if !p.is_file() {
        return None;
    }
    let ext_lower = p.extension().and_then(|e| e.to_str())?.to_lowercase();
    let media_type = classify_media_ext(&ext_lower)?;
    let meta = std::fs::metadata(p).ok()?;
    let norm = normalize_path(p);
    let key = normalize_path_key(&norm);
    let name = p.file_name()?.to_string_lossy().into_owned();
    let modified_at = system_time_to_unix(meta.modified());
    let created_at = system_time_to_unix(meta.created());
    Some(crate::db::MediaItem {
        id: format!("loose:{key}"),
        root_folder_id: "loose".to_string(),
        path: norm,
        parent_dir: parent_norm.to_string(),
        name,
        ext: ext_lower,
        media_type: media_type.to_string(),
        size: meta.len() as i64,
        created_at,
        modified_at,
        taken_at: None,
        width: None,
        height: None,
        duration_ms: None,
        is_favorite: fav_set.contains(&key),
    })
}

fn sort_loose_media_items(
    items: &mut [crate::db::MediaItem],
    order: Option<ExplorerFolderOrder>,
) {
    match order {
        Some(ExplorerFolderOrder::ExactPaths(paths)) => {
            let mut rank = HashMap::with_capacity(paths.len());
            for (idx, p) in paths.into_iter().enumerate() {
                rank.entry(normalize_path_key(&p)).or_insert(idx);
            }
            items.sort_by(|a, b| {
                let ra = rank.get(&normalize_path_key(&a.path)).copied().unwrap_or(usize::MAX);
                let rb = rank.get(&normalize_path_key(&b.path)).copied().unwrap_or(usize::MAX);
                ra.cmp(&rb)
                    .then_with(|| natord::compare_ignore_case(&a.name, &b.name))
            });
        }
        Some(ExplorerFolderOrder::SortColumn { key, asc }) => {
            items.sort_by(|a, b| {
                let mut ord = match key {
                    ExplorerSortKey::Name => natord::compare_ignore_case(&a.name, &b.name),
                    ExplorerSortKey::DateModified => a.modified_at.cmp(&b.modified_at),
                    ExplorerSortKey::DateCreated => a.created_at.cmp(&b.created_at),
                    ExplorerSortKey::Size => a.size.cmp(&b.size),
                    ExplorerSortKey::Type => a.ext.cmp(&b.ext),
                };
                if !asc {
                    ord = ord.reverse();
                }
                if key != ExplorerSortKey::Name {
                    ord = ord.then_with(|| natord::compare_ignore_case(&a.name, &b.name));
                }
                ord
            });
        }
        None => {
            items.sort_by(|a, b| natord::compare_ignore_case(&a.name, &b.name));
        }
    }
}

/// Lists all supported image/video files in the same directory as `file_path`
/// without mutating `watched_folders` or `media_items` (for Open With / Default App mode).
pub fn list_sibling_media_items(
    db_path: &Path,
    file_path: &Path,
) -> Result<Vec<crate::db::MediaItem>, String> {
    let canonical = std::fs::canonicalize(file_path).unwrap_or_else(|_| file_path.to_path_buf());
    let Some(parent) = canonical.parent() else {
        return Ok(Vec::new());
    };
    let parent_norm = normalize_path(parent);
    let fav_set = load_favorite_keys(db_path);

    let entries = std::fs::read_dir(parent).map_err(|e| format!("Failed to read directory: {e}"))?;
    let mut items = Vec::new();
    for entry in entries.flatten() {
        let p = entry.path();
        if let Some(item) = build_loose_media_item(&p, &parent_norm, &fav_set) {
            items.push(item);
        }
    }

    let explorer_order = crate::win32::get_explorer_folder_order(parent, Some(&canonical));
    sort_loose_media_items(&mut items, explorer_order);
    Ok(items)
}

/// Lists only the specifically selected image/video files (when the user opens
/// multiple files at once from Windows Explorer) without loading unrelated siblings.
pub fn list_specific_media_items(
    db_path: &Path,
    file_paths: &[String],
) -> Result<Vec<crate::db::MediaItem>, String> {
    let fav_set = load_favorite_keys(db_path);
    let mut seen = HashSet::new();
    let mut items = Vec::new();

    for raw in file_paths {
        let p = Path::new(raw);
        let canonical = std::fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
        let norm = normalize_path(&canonical);
        let key = normalize_path_key(&norm);
        if !seen.insert(key) {
            continue;
        }
        let parent_norm = canonical
            .parent()
            .map(normalize_path)
            .unwrap_or_default();
        if let Some(item) = build_loose_media_item(&canonical, &parent_norm, &fav_set) {
            items.push(item);
        }
    }

    let first_path = items.first().map(|it| PathBuf::from(&it.path));
    let explorer_order = first_path
        .as_deref()
        .and_then(|p| p.parent().and_then(|dir| crate::win32::get_explorer_folder_order(dir, Some(p))));
    sort_loose_media_items(&mut items, explorer_order);
    Ok(items)
}

fn system_time_to_unix(st: std::io::Result<std::time::SystemTime>) -> i64 {
    st.ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or_else(now_unix_secs)
}

fn should_skip_dir(entry: &walkdir::DirEntry) -> bool {
    if entry.depth() == 0 || !entry.file_type().is_dir() {
        return false;
    }
    let name = entry.file_name().to_string_lossy();
    if name.starts_with('.') {
        return true;
    }
    let upper = name.to_uppercase();
    upper == "$RECYCLE.BIN" || upper == "SYSTEM VOLUME INFORMATION"
}

fn extract_exif_timestamp(exif: &exif::Exif) -> Option<i64> {
    let field = exif
        .get_field(Tag::DateTimeOriginal, In::PRIMARY)
        .or_else(|| exif.get_field(Tag::DateTimeDigitized, In::PRIMARY))?;

    let raw = field.display_value().to_string();
    let trimmed = raw.trim().trim_matches('"');
    let naive = NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%d %H:%M:%S")
        .or_else(|_| NaiveDateTime::parse_from_str(trimmed, "%Y:%m:%d %H:%M:%S"))
        .ok()?;

    Local
        .from_local_datetime(&naive)
        .single()
        .or_else(|| Local.from_local_datetime(&naive).earliest())
        .map(|dt| dt.timestamp())
}

fn parse_exif_taken_at_bytes(bytes: &[u8]) -> Option<i64> {
    let mut cursor = Cursor::new(bytes);
    let exif = Reader::new().read_from_container(&mut cursor).ok()?;
    extract_exif_timestamp(&exif)
}

fn read_more_from_file(file: &mut File, buf: &mut [u8], already_read: usize) -> usize {
    let mut total = already_read;
    while total < buf.len() {
        match file.read(&mut buf[total..]) {
            Ok(0) => break,
            Ok(n) => total += n,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => break,
        }
    }
    total
}

fn read_header_bytes(path: &Path, buf: &mut [u8]) -> Option<usize> {
    let mut file = File::open(path).ok()?;
    Some(read_more_from_file(&mut file, buf, 0))
}

#[derive(Debug, Default)]
struct FastVideoMeta {
    taken_at: Option<i64>,
    width: Option<u32>,
    height: Option<u32>,
    duration_ms: Option<u64>,
}

fn read_box_header(
    file: &mut File,
    offset: u64,
    limit: u64,
) -> Option<([u8; 4], u64, u64)> {
    if offset.checked_add(8)? > limit {
        return None;
    }
    file.seek(SeekFrom::Start(offset)).ok()?;
    let mut hdr = [0u8; 8];
    file.read_exact(&mut hdr).ok()?;
    let size32 = u32::from_be_bytes([hdr[0], hdr[1], hdr[2], hdr[3]]) as u64;
    let box_type = [hdr[4], hdr[5], hdr[6], hdr[7]];
    let (box_size, header_len) = match size32 {
        1 => {
            if offset.checked_add(16)? > limit {
                return None;
            }
            let mut ext = [0u8; 8];
            file.read_exact(&mut ext).ok()?;
            (u64::from_be_bytes(ext), 16u64)
        }
        0 => (limit.saturating_sub(offset), 8u64),
        n => (n, 8u64),
    };
    if box_size < header_len || offset.checked_add(box_size)? > limit {
        return None;
    }
    Some((box_type, box_size, header_len))
}

fn parse_mp4_metadata(path: &Path) -> Option<FastVideoMeta> {
    let mut file = File::open(path).ok()?;
    let file_len = file.metadata().ok()?.len();
    if file_len < 16 {
        return None;
    }

    let mut moov_range: Option<(u64, u64)> = None;
    let mut offset = 0u64;
    for _ in 0..256 {
        let Some((box_type, box_size, header_len)) = read_box_header(&mut file, offset, file_len) else {
            break;
        };
        let next_offset = offset.checked_add(box_size)?;
        if box_type == *b"moov" {
            moov_range = Some((offset + header_len, next_offset));
            break;
        }
        offset = next_offset;
        if offset >= file_len {
            break;
        }
    }

    let (moov_start, moov_end) = moov_range?;
    let mut meta = FastVideoMeta::default();
    let max_unix_bound = now_unix_secs() + 86_400 * 365;
    const QT_TO_UNIX_EPOCH: u64 = 2_082_844_800;

    let mut pos = moov_start;
    for _ in 0..2048 {
        if pos >= moov_end {
            break;
        }
        let Some((box_type, box_size, header_len)) = read_box_header(&mut file, pos, moov_end) else {
            break;
        };
        let box_end = pos.checked_add(box_size)?;
        let payload_start = pos + header_len;
        let payload_len = box_end.saturating_sub(payload_start);

        if box_type == *b"mvhd" && payload_len >= 20 {
            let to_read = (payload_len as usize).min(36);
            let mut payload = [0u8; 36];
            file.seek(SeekFrom::Start(payload_start)).ok()?;
            if file.read_exact(&mut payload[..to_read]).is_ok() {
                let version = payload[0];
                let (creation_time, timescale, duration) = if version == 0 && to_read >= 20 {
                    (
                        u32::from_be_bytes([payload[4], payload[5], payload[6], payload[7]]) as u64,
                        u32::from_be_bytes([payload[12], payload[13], payload[14], payload[15]]),
                        u32::from_be_bytes([payload[16], payload[17], payload[18], payload[19]]) as u64,
                    )
                } else if version == 1 && to_read >= 32 {
                    (
                        u64::from_be_bytes([
                            payload[4], payload[5], payload[6], payload[7],
                            payload[8], payload[9], payload[10], payload[11],
                        ]),
                        u32::from_be_bytes([payload[20], payload[21], payload[22], payload[23]]),
                        u64::from_be_bytes([
                            payload[24], payload[25], payload[26], payload[27],
                            payload[28], payload[29], payload[30], payload[31],
                        ]),
                    )
                } else {
                    (0, 0, 0)
                };

                if timescale > 0 && duration > 0 {
                    meta.duration_ms =
                        Some(((duration as u128 * 1000) / timescale as u128) as u64);
                }
                if creation_time > QT_TO_UNIX_EPOCH + 631_152_000 {
                    let unix_ts = (creation_time - QT_TO_UNIX_EPOCH) as i64;
                    if unix_ts <= max_unix_bound {
                        meta.taken_at = Some(unix_ts);
                    }
                }
            }
        } else if box_type == *b"trak" && meta.width.is_none() {
            let mut trak_pos = payload_start;
            for _ in 0..256 {
                if trak_pos >= box_end {
                    break;
                }
                let Some((t_type, t_size, t_hdr)) = read_box_header(&mut file, trak_pos, box_end) else {
                    break;
                };
                let t_end = trak_pos.checked_add(t_size)?;
                if t_type == *b"tkhd" {
                    let tp_start = trak_pos + t_hdr;
                    let tp_len = t_end.saturating_sub(tp_start);
                    if tp_len >= 84 {
                        let to_read = (tp_len as usize).min(96);
                        let mut payload = [0u8; 96];
                        file.seek(SeekFrom::Start(tp_start)).ok()?;
                        if file.read_exact(&mut payload[..to_read]).is_ok() {
                            let version = payload[0];
                            let (matrix_off, dim_off) = if version == 0 {
                                (40usize, 76usize)
                            } else if version == 1 {
                                (52usize, 88usize)
                            } else {
                                (0usize, usize::MAX)
                            };
                            if dim_off + 8 <= to_read {
                                let raw_w = u32::from_be_bytes([
                                    payload[dim_off],
                                    payload[dim_off + 1],
                                    payload[dim_off + 2],
                                    payload[dim_off + 3],
                                ]) >> 16;
                                let raw_h = u32::from_be_bytes([
                                    payload[dim_off + 4],
                                    payload[dim_off + 5],
                                    payload[dim_off + 6],
                                    payload[dim_off + 7],
                                ]) >> 16;
                                if raw_w > 0 && raw_h > 0 {
                                    let a = i32::from_be_bytes([
                                        payload[matrix_off],
                                        payload[matrix_off + 1],
                                        payload[matrix_off + 2],
                                        payload[matrix_off + 3],
                                    ]);
                                    let b = i32::from_be_bytes([
                                        payload[matrix_off + 4],
                                        payload[matrix_off + 5],
                                        payload[matrix_off + 6],
                                        payload[matrix_off + 7],
                                    ]);
                                    let c = i32::from_be_bytes([
                                        payload[matrix_off + 12],
                                        payload[matrix_off + 13],
                                        payload[matrix_off + 14],
                                        payload[matrix_off + 15],
                                    ]);
                                    let d = i32::from_be_bytes([
                                        payload[matrix_off + 16],
                                        payload[matrix_off + 17],
                                        payload[matrix_off + 18],
                                        payload[matrix_off + 19],
                                    ]);
                                    let (w, h) = if a == 0 && d == 0 && b != 0 && c != 0 {
                                        (raw_h, raw_w)
                                    } else {
                                        (raw_w, raw_h)
                                    };
                                    meta.width = Some(w);
                                    meta.height = Some(h);
                                }
                            }
                        }
                    }
                    break;
                }
                trak_pos = t_end;
            }
        }

        if meta.duration_ms.is_some() && meta.width.is_some() {
            break;
        }
        pos = box_end;
    }

    if meta.duration_ms.is_some() || (meta.width.is_some() && meta.height.is_some()) {
        Some(meta)
    } else {
        None
    }
}

fn parse_heic_dimensions(path: &Path) -> Option<(u32, u32)> {
    let mut file = File::open(path).ok()?;
    let file_len = file.metadata().ok()?.len();
    if file_len < 16 {
        return None;
    }

    let mut meta_range: Option<(u64, u64)> = None;
    let mut offset = 0u64;
    for _ in 0..128 {
        let Some((box_type, box_size, header_len)) = read_box_header(&mut file, offset, file_len) else {
            break;
        };
        let next_offset = offset.checked_add(box_size)?;
        if box_type == *b"meta" {
            let start = offset.checked_add(header_len)?.checked_add(4)?;
            if start < next_offset {
                meta_range = Some((start, next_offset));
            }
            break;
        }
        offset = next_offset;
        if offset >= file_len {
            break;
        }
    }

    let (meta_start, meta_end) = meta_range?;
    let mut iprp_range: Option<(u64, u64)> = None;
    let mut pos = meta_start;
    for _ in 0..256 {
        if pos >= meta_end {
            break;
        }
        let Some((box_type, box_size, header_len)) = read_box_header(&mut file, pos, meta_end) else {
            break;
        };
        let box_end = pos.checked_add(box_size)?;
        if box_type == *b"iprp" {
            iprp_range = Some((pos + header_len, box_end));
            break;
        }
        pos = box_end;
    }

    let (iprp_start, iprp_end) = iprp_range?;
    let mut ipco_range: Option<(u64, u64)> = None;
    pos = iprp_start;
    for _ in 0..128 {
        if pos >= iprp_end {
            break;
        }
        let Some((box_type, box_size, header_len)) = read_box_header(&mut file, pos, iprp_end) else {
            break;
        };
        let box_end = pos.checked_add(box_size)?;
        if box_type == *b"ipco" {
            ipco_range = Some((pos + header_len, box_end));
            break;
        }
        pos = box_end;
    }

    let (ipco_start, ipco_end) = ipco_range?;
    let mut best_area: u64 = 0;
    let mut best_dims: Option<(u32, u32)> = None;
    let mut rotate_90 = false;

    pos = ipco_start;
    for _ in 0..512 {
        if pos >= ipco_end {
            break;
        }
        let Some((box_type, box_size, header_len)) = read_box_header(&mut file, pos, ipco_end) else {
            break;
        };
        let box_end = pos.checked_add(box_size)?;
        let payload_start = pos + header_len;
        let payload_len = box_end.saturating_sub(payload_start);

        if box_type == *b"ispe" && payload_len >= 12 {
            let mut buf = [0u8; 12];
            file.seek(SeekFrom::Start(payload_start)).ok()?;
            if file.read_exact(&mut buf).is_ok() {
                let w = u32::from_be_bytes([buf[4], buf[5], buf[6], buf[7]]);
                let h = u32::from_be_bytes([buf[8], buf[9], buf[10], buf[11]]);
                let area = (w as u64) * (h as u64);
                if area > best_area {
                    best_area = area;
                    best_dims = Some((w, h));
                }
            }
        } else if box_type == *b"irot" && payload_len >= 1 {
            let mut b = [0u8; 1];
            file.seek(SeekFrom::Start(payload_start)).ok()?;
            if file.read_exact(&mut b).is_ok() && matches!(b[0] & 0x03, 1 | 3) {
                rotate_90 = true;
            }
        }
        pos = box_end;
    }

    best_dims.map(|(w, h)| if rotate_90 { (h, w) } else { (w, h) })
}

fn read_ebml_id(data: &[u8], pos: usize) -> Option<(u32, usize)> {
    let first = *data.get(pos)?;
    if first == 0 {
        return None;
    }
    let lz = first.leading_zeros() as usize;
    let len = lz + 1;
    if len > 4 || pos + len > data.len() {
        return None;
    }
    let mut id: u32 = 0;
    for i in 0..len {
        id = (id << 8) | (data[pos + i] as u32);
    }
    Some((id, len))
}

fn read_ebml_size(data: &[u8], pos: usize) -> Option<(Option<u64>, usize)> {
    let first = *data.get(pos)?;
    if first == 0 {
        return None;
    }
    let lz = first.leading_zeros() as usize;
    let len = lz + 1;
    if len > 8 || pos + len > data.len() {
        return None;
    }
    let mut val: u64 = 0;
    for i in 0..len {
        val = (val << 8) | (data[pos + i] as u64);
    }
    let mask = if len == 8 {
        (1u64 << 56) - 1
    } else {
        (1u64 << (7 * len)) - 1
    };
    val &= mask;
    if val == mask {
        Some((None, len))
    } else {
        Some((Some(val), len))
    }
}

fn read_ebml_uint(slice: &[u8]) -> u64 {
    let mut v = 0u64;
    for &b in slice.iter().take(8) {
        v = (v << 8) | (b as u64);
    }
    v
}

fn read_ebml_float(slice: &[u8]) -> Option<f64> {
    if slice.len() == 4 {
        Some(f32::from_be_bytes([slice[0], slice[1], slice[2], slice[3]]) as f64)
    } else if slice.len() == 8 {
        Some(f64::from_be_bytes([
            slice[0], slice[1], slice[2], slice[3], slice[4], slice[5], slice[6], slice[7],
        ]))
    } else {
        None
    }
}

fn parse_ebml_video_metadata(path: &Path, scratch: &mut [u8]) -> Option<FastVideoMeta> {
    let read_len = read_header_bytes(path, scratch)?;
    let data = &scratch[..read_len];
    if data.len() < 16 || data[0..4] != [0x1A, 0x45, 0xDF, 0xA3] {
        return None;
    }

    let mut pos = 0usize;
    let mut seg_range: Option<(usize, usize)> = None;
    for _ in 0..64 {
        if pos >= data.len() {
            break;
        }
        let (id, id_len) = read_ebml_id(data, pos)?;
        let (size_opt, size_len) = read_ebml_size(data, pos + id_len)?;
        let payload_start = pos + id_len + size_len;
        let end = match size_opt {
            Some(sz) => payload_start.saturating_add(sz as usize).min(data.len()),
            None => data.len(),
        };
        if id == 0x1853_8067 {
            seg_range = Some((payload_start, end));
            break;
        }
        pos = end;
        if size_opt.is_none() {
            break;
        }
    }

    let (seg_start, seg_end) = seg_range?;
    let mut meta = FastVideoMeta::default();
    let mut timecode_scale: u64 = 1_000_000;
    let mut raw_duration: Option<f64> = None;

    let mut cur = seg_start;
    for _ in 0..512 {
        if cur >= seg_end {
            break;
        }
        let Some((id, id_len)) = read_ebml_id(data, cur) else {
            break;
        };
        let Some((size_opt, size_len)) = read_ebml_size(data, cur + id_len) else {
            break;
        };
        let p_start = cur + id_len + size_len;
        let p_end = match size_opt {
            Some(sz) => p_start.saturating_add(sz as usize).min(seg_end),
            None => seg_end,
        };

        if id == 0x1549_A966 {
            // Info
            let mut ip = p_start;
            while ip < p_end {
                let Some((cid, clen)) = read_ebml_id(data, ip) else {
                    break;
                };
                let Some((csz_opt, cslen)) = read_ebml_size(data, ip + clen) else {
                    break;
                };
                let cp_start = ip + clen + cslen;
                let cp_end = match csz_opt {
                    Some(sz) => cp_start.saturating_add(sz as usize).min(p_end),
                    None => break,
                };
                if cid == 0x2A_D7B1 {
                    let s = read_ebml_uint(&data[cp_start..cp_end]);
                    if s > 0 {
                        timecode_scale = s;
                    }
                } else if cid == 0x4489 {
                    raw_duration = read_ebml_float(&data[cp_start..cp_end]);
                }
                ip = cp_end;
            }
        } else if id == 0x1654_AE6B && meta.width.is_none() {
            // Tracks
            let mut tp = p_start;
            while tp < p_end && meta.width.is_none() {
                let Some((tid, tlen)) = read_ebml_id(data, tp) else {
                    break;
                };
                let Some((tsz_opt, tslen)) = read_ebml_size(data, tp + tlen) else {
                    break;
                };
                let t_start = tp + tlen + tslen;
                let t_end = match tsz_opt {
                    Some(sz) => t_start.saturating_add(sz as usize).min(p_end),
                    None => break,
                };
                if tid == 0xAE {
                    // TrackEntry
                    let mut ep = t_start;
                    while ep < t_end && meta.width.is_none() {
                        let Some((eid, elen)) = read_ebml_id(data, ep) else {
                            break;
                        };
                        let Some((esz_opt, eslen)) = read_ebml_size(data, ep + elen) else {
                            break;
                        };
                        let e_start = ep + elen + eslen;
                        let e_end = match esz_opt {
                            Some(sz) => e_start.saturating_add(sz as usize).min(t_end),
                            None => break,
                        };
                        if eid == 0xE0 {
                            // Video settings
                            let mut vp = e_start;
                            let mut vw = None;
                            let mut vh = None;
                            while vp < e_end {
                                let Some((vid, vlen)) = read_ebml_id(data, vp) else {
                                    break;
                                };
                                let Some((vsz_opt, vslen)) = read_ebml_size(data, vp + vlen) else {
                                    break;
                                };
                                let v_start = vp + vlen + vslen;
                                let v_end = match vsz_opt {
                                    Some(sz) => v_start.saturating_add(sz as usize).min(e_end),
                                    None => break,
                                };
                                if vid == 0xB0 {
                                    let val = read_ebml_uint(&data[v_start..v_end]) as u32;
                                    if val > 0 {
                                        vw = Some(val);
                                    }
                                } else if vid == 0xBA {
                                    let val = read_ebml_uint(&data[v_start..v_end]) as u32;
                                    if val > 0 {
                                        vh = Some(val);
                                    }
                                }
                                vp = v_end;
                            }
                            if vw.is_some() && vh.is_some() {
                                meta.width = vw;
                                meta.height = vh;
                            }
                        }
                        ep = e_end;
                    }
                }
                tp = t_end;
            }
        }

        if raw_duration.is_some() && meta.width.is_some() {
            break;
        }
        cur = p_end;
        if size_opt.is_none() {
            break;
        }
    }

    if let Some(dur) = raw_duration {
        if dur > 0.0 {
            let ms = ((dur * (timecode_scale as f64)) / 1_000_000.0).round();
            if ms > 0.0 && ms.is_finite() {
                meta.duration_ms = Some(ms as u64);
            }
        }
    }

    if meta.duration_ms.is_some() || (meta.width.is_some() && meta.height.is_some()) {
        Some(meta)
    } else {
        None
    }
}

fn extract_item_metadata(item: &PendingMetadataItem, scratch: &mut [u8]) -> MetadataUpdate {
    let path = Path::new(&item.path);
    let ext = item.ext.as_str();

    if item.media_type == "image" {
        if WEB_FAST_IMAGE_EXTS.contains(&ext) {
            // 1 NTFS cluster (4 KB) is enough for PNG/WebP/GIF/BMP/AVIF/ICO headers
            let init_cap = scratch.len().min(4_096);
            let read_len = read_header_bytes(path, &mut scratch[..init_cap]).unwrap_or(0);
            let mut dims = if read_len > 0 {
                ImageReader::new(Cursor::new(&scratch[..read_len]))
                    .with_guessed_format()
                    .ok()
                    .and_then(|r| r.into_dimensions().ok())
            } else {
                None
            };
            if dims.is_none() && read_len == init_cap {
                dims = image::image_dimensions(path).ok();
            }
            let (width, height) = dims.map(|(w, h)| (Some(w), Some(h))).unwrap_or((None, None));
            return MetadataUpdate {
                id: item.id.clone(),
                taken_at: None,
                width,
                height,
                duration_ms: None,
            };
        }

        if EXIF_FAST_IMAGE_EXTS.contains(&ext) {
            // Read 16 KB first in a single handle; expand to 64 KB only if EXIF/SOF0 exceeds 16 KB
            let mut taken_at = None;
            let mut dims = None;
            if let Ok(mut file) = File::open(path) {
                let first_cap = scratch.len().min(16_384);
                let mut total = read_more_from_file(&mut file, &mut scratch[..first_cap], 0);
                if total > 0 {
                    dims = ImageReader::new(Cursor::new(&scratch[..total]))
                        .with_guessed_format()
                        .ok()
                        .and_then(|r| r.into_dimensions().ok());
                    taken_at = parse_exif_taken_at_bytes(&scratch[..total]);
                }
                if total == first_cap
                    && (dims.is_none() || taken_at.is_none())
                    && scratch.len() > first_cap
                {
                    total = read_more_from_file(&mut file, scratch, total);
                    if dims.is_none() {
                        dims = ImageReader::new(Cursor::new(&scratch[..total]))
                            .with_guessed_format()
                            .ok()
                            .and_then(|r| r.into_dimensions().ok());
                    }
                    if taken_at.is_none() {
                        taken_at = parse_exif_taken_at_bytes(&scratch[..total]);
                    }
                }
                if dims.is_none() && total == scratch.len() {
                    dims = image::image_dimensions(path).ok();
                }
            }
            let (width, height) = dims.map(|(w, h)| (Some(w), Some(h))).unwrap_or((None, None));
            return MetadataUpdate {
                id: item.id.clone(),
                taken_at,
                width,
                height,
                duration_ms: None,
            };
        }

        // Pure-Rust HEIC/HEIF parser before slow COM fallback
        if matches!(ext, "heic" | "heif") {
            let read_len = read_header_bytes(path, scratch).unwrap_or(0);
            let exif_taken = if read_len > 0 {
                parse_exif_taken_at_bytes(&scratch[..read_len])
            } else {
                None
            };
            if let Some((w, h)) = parse_heic_dimensions(path) {
                return MetadataUpdate {
                    id: item.id.clone(),
                    taken_at: exif_taken,
                    width: Some(w),
                    height: Some(h),
                    duration_ms: None,
                };
            }
            let shell = read_shell_properties(path);
            return MetadataUpdate {
                id: item.id.clone(),
                taken_at: exif_taken.or(shell.taken_at),
                width: shell.width,
                height: shell.height,
                duration_ms: None,
            };
        }

        let shell = read_shell_properties(path);
        return MetadataUpdate {
            id: item.id.clone(),
            taken_at: shell.taken_at,
            width: shell.width,
            height: shell.height,
            duration_ms: None,
        };
    }

    // Fast pure-Rust header parser for MP4/MOV/M4V/3GP (~0.1ms, bypasses slow Windows COM)
    if MP4_FAST_VIDEO_EXTS.contains(&ext) {
        if let Some(fast) = parse_mp4_metadata(path) {
            return MetadataUpdate {
                id: item.id.clone(),
                taken_at: fast.taken_at,
                width: fast.width,
                height: fast.height,
                duration_ms: fast.duration_ms,
            };
        }
    }

    // Fast pure-Rust EBML parser for WebM/MKV (~0.1ms)
    if matches!(ext, "webm" | "mkv") {
        if let Some(fast) = parse_ebml_video_metadata(path, scratch) {
            return MetadataUpdate {
                id: item.id.clone(),
                taken_at: fast.taken_at,
                width: fast.width,
                height: fast.height,
                duration_ms: fast.duration_ms,
            };
        }
    }

    // Video fallback (AVI/WMV/FLV/TS or metadata past 64 KB) via Shell IPropertyStore
    let shell = read_shell_properties(path);
    MetadataUpdate {
        id: item.id.clone(),
        taken_at: shell.taken_at,
        width: shell.width,
        height: shell.height,
        duration_ms: shell.duration_ms,
    }
}

/// Phase 1 (Instant-First): Walks directory collecting ONLY filesystem entry metadata
/// (name, size, created_at, modified_at) without opening any file contents or COM.
pub fn fast_index_folder(
    db_path: &Path,
    folder_id: &str,
    folder_path: &Path,
) -> Result<ScanSummary, String> {
    if !folder_path.exists() || !folder_path.is_dir() {
        return Ok(ScanSummary {
            folder_id: folder_id.to_string(),
            total_files: 0,
            upserted: 0,
            removed: 0,
        });
    }

    let mut conn = open_connection(db_path).map_err(|e| e.to_string())?;

    let mut existing: HashMap<String, (String, i64, i64)> = HashMap::new();
    {
        let mut stmt = conn
            .prepare("SELECT id, path, size, modified_at FROM media_items WHERE root_folder_id = ?1")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![folder_id], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, i64>(3)?,
                ))
            })
            .map_err(|e| e.to_string())?;
        for r in rows {
            let (id, path, size, mtime) = r.map_err(|e| e.to_string())?;
            existing.insert(normalize_path_key(&path), (id, size, mtime));
        }
    }

    let mut seen_keys: HashSet<String> = HashSet::new();
    struct FastEntry {
        id: String,
        path: String,
        parent_dir: String,
        parent_dir_key: String,
        name: String,
        ext: String,
        media_type: String,
        size: i64,
        created_at: i64,
        modified_at: i64,
    }
    let mut to_upsert: Vec<FastEntry> = Vec::new();
    let mut total_files = 0usize;

    if folder_path.exists() && folder_path.is_dir() {
        let walker = WalkDir::new(folder_path)
            .follow_links(false)
            .into_iter()
            .filter_entry(|e| !should_skip_dir(e));

        for entry in walker.flatten() {
            if !entry.file_type().is_file() {
                continue;
            }
            let path = entry.path();
            let Some(ext) = path
                .extension()
                .map(|e| e.to_string_lossy().to_lowercase())
                .filter(|e| !e.is_empty())
            else {
                continue;
            };
            let Some(media_type) = classify_media_ext(&ext) else {
                continue;
            };
            let Ok(meta) = entry.metadata() else {
                continue;
            };

            total_files += 1;
            let norm_path = normalize_path(path);
            let norm_key = normalize_path_key(&norm_path);
            seen_keys.insert(norm_key.clone());

            let size = meta.len() as i64;
            let modified_at = system_time_to_unix(meta.modified());

            if let Some((_, prev_size, prev_mtime)) = existing.get(&norm_key) {
                if *prev_size == size && *prev_mtime == modified_at {
                    continue;
                }
            }

            let created_at = system_time_to_unix(meta.created());
            let parent_dir = path.parent().map(normalize_path).unwrap_or_default();
            let parent_dir_key = normalize_path_key(&parent_dir);
            let name = entry.file_name().to_string_lossy().into_owned();
            let item_id = existing
                .get(&norm_key)
                .map(|(id, _, _)| id.clone())
                .unwrap_or_else(|| Uuid::new_v4().to_string());

            to_upsert.push(FastEntry {
                id: item_id,
                path: norm_path,
                parent_dir,
                parent_dir_key,
                name,
                ext,
                media_type: media_type.to_string(),
                size,
                created_at,
                modified_at,
            });
        }
    }

    let stale_ids: Vec<String> = existing
        .iter()
        .filter(|(k, _)| !seen_keys.contains(*k))
        .map(|(_, (id, _, _))| id.clone())
        .collect();

    let upserted = to_upsert.len();
    let removed = stale_ids.len();

    let tx = conn.transaction().map_err(|e| e.to_string())?;
    {
        let mut del_stmt = tx
            .prepare_cached("DELETE FROM media_items WHERE id = ?1")
            .map_err(|e| e.to_string())?;
        for id in stale_ids {
            del_stmt.execute(params![id]).map_err(|e| e.to_string())?;
        }
    }
    {
        let mut up_stmt = tx
            .prepare_cached(
                "
                INSERT INTO media_items (
                    id, root_folder_id, path, parent_dir, parent_dir_key, name, ext, media_type,
                    size, created_at, modified_at, taken_at, width, height, duration_ms, metadata_scanned
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, NULL, NULL, NULL, NULL, 0)
                ON CONFLICT(path) DO UPDATE SET
                    root_folder_id = excluded.root_folder_id,
                    parent_dir = excluded.parent_dir,
                    parent_dir_key = excluded.parent_dir_key,
                    name = excluded.name,
                    ext = excluded.ext,
                    media_type = excluded.media_type,
                    size = excluded.size,
                    created_at = excluded.created_at,
                    modified_at = excluded.modified_at,
                    metadata_scanned = 0
                ",
            )
            .map_err(|e| e.to_string())?;

        for item in to_upsert {
            up_stmt
                .execute(params![
                    item.id,
                    folder_id,
                    item.path,
                    item.parent_dir,
                    item.parent_dir_key,
                    item.name,
                    item.ext,
                    item.media_type,
                    item.size,
                    item.created_at,
                    item.modified_at,
                ])
                .map_err(|e| e.to_string())?;
        }
    }
    tx.execute(
        "UPDATE watched_folders SET last_scanned_at = ?1 WHERE id = ?2",
        params![now_unix_secs(), folder_id],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;

    Ok(ScanSummary {
        folder_id: folder_id.to_string(),
        total_files,
        upserted,
        removed,
    })
}

pub fn fast_index_all_folders(db_path: &Path) -> Result<Vec<ScanSummary>, String> {
    let folders = {
        let conn = open_connection(db_path).map_err(|e| e.to_string())?;
        list_watched_folders(&conn).map_err(|e| e.to_string())?
    };

    let mut summaries = Vec::with_capacity(folders.len());
    for folder in folders {
        summaries.push(fast_index_folder(
            db_path,
            &folder.id,
            Path::new(&folder.path),
        )?);
    }
    Ok(summaries)
}

/// Phase 2: Multi-threaded metadata extraction (EXIF, dimensions, video duration)
/// for all items where `metadata_scanned = 0`.
pub fn enrich_pending_metadata_sync(
    db_path: &Path,
    app: Option<&AppHandle>,
) -> Result<usize, String> {
    let mut pending = {
        let conn = open_connection(db_path).map_err(|e| e.to_string())?;
        fetch_pending_metadata_items(&conn).map_err(|e| e.to_string())?
    };

    // Prioritize video files so video duration badges appear immediately
    pending.sort_by_key(|it| if it.media_type == "video" { 0u8 } else { 1u8 });

    let total = pending.len();
    if total == 0 {
        if let Some(handle) = app {
            let _ = handle.emit(
                "scan-progress",
                ScanProgress {
                    active: false,
                    processed: 0,
                    total: 0,
                },
            );
        }
        return Ok(0);
    }

    if let Some(handle) = app {
        let _ = handle.emit(
            "scan-progress",
            ScanProgress {
                active: true,
                processed: 0,
                total,
            },
        );
    }

    let num_workers = thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
        .clamp(4, 8)
        .min(total);

    let items = Arc::new(pending);
    let next_idx = Arc::new(AtomicUsize::new(0));
    let (tx, rx) = mpsc::channel::<MetadataUpdate>();

    let mut handles = Vec::with_capacity(num_workers);
    for worker_id in 0..num_workers {
        let items_ref = Arc::clone(&items);
        let idx_ref = Arc::clone(&next_idx);
        let tx_worker = tx.clone();
        let h = thread::Builder::new()
            .name(format!("meta-enrich-{worker_id}"))
            .spawn(move || {
                let _com = init_com_sta();
                let mut scratch = vec![0u8; 65_536];
                loop {
                    let i = idx_ref.fetch_add(1, Ordering::Relaxed);
                    if i >= items_ref.len() {
                        break;
                    }
                    let upd = extract_item_metadata(&items_ref[i], &mut scratch);
                    if tx_worker.send(upd).is_err() {
                        break;
                    }
                }
            })
            .map_err(|e| format!("Failed to spawn metadata worker: {e}"))?;
        handles.push(h);
    }
    drop(tx);

    let mut conn = open_connection(db_path).map_err(|e| e.to_string())?;
    let mut batch: Vec<MetadataUpdate> = Vec::with_capacity(500);
    let mut processed = 0usize;
    let mut last_progress_emit = Instant::now();
    let mut last_library_emit = Instant::now();

    while let Ok(upd) = rx.recv() {
        batch.push(upd);
        processed += 1;

        if batch.len() >= 500 {
            batch_update_metadata(&mut conn, &batch).map_err(|e| e.to_string())?;
            batch.clear();
            if let Some(handle) = app {
                if last_progress_emit.elapsed() >= Duration::from_millis(350) {
                    let _ = handle.emit(
                        "scan-progress",
                        ScanProgress {
                            active: true,
                            processed,
                            total,
                        },
                    );
                    last_progress_emit = Instant::now();
                }
                // Avoid flooding the UI with full 25k+ item reloads every 300ms
                if last_library_emit.elapsed() >= Duration::from_secs(8) {
                    let _ = handle.emit("library-updated", ());
                    last_library_emit = Instant::now();
                }
            }
        }
    }

    if !batch.is_empty() {
        batch_update_metadata(&mut conn, &batch).map_err(|e| e.to_string())?;
    }

    for h in handles {
        let _ = h.join();
    }

    if let Some(handle) = app {
        let _ = handle.emit(
            "scan-progress",
            ScanProgress {
                active: false,
                processed: total,
                total,
            },
        );
        let _ = handle.emit("library-updated", ());
    }

    Ok(processed)
}

/// Spawns (or signals) the single background Phase 2 metadata enrichment loop.
pub fn trigger_background_enrichment(db_path: PathBuf, app: Option<AppHandle>) {
    ENRICH_DIRTY.store(true, Ordering::Release);
    if ENRICH_RUNNING
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return;
    }

    thread::Builder::new()
        .name("meta-enrich-coordinator".to_string())
        .spawn(move || {
            loop {
                ENRICH_DIRTY.store(false, Ordering::Release);
                let _ = enrich_pending_metadata_sync(&db_path, app.as_ref());
                if !ENRICH_DIRTY.load(Ordering::Acquire) {
                    ENRICH_RUNNING.store(false, Ordering::Release);
                    if !ENRICH_DIRTY.load(Ordering::Acquire) {
                        break;
                    }
                    if ENRICH_RUNNING
                        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
                        .is_err()
                    {
                        break;
                    }
                }
            }
        })
        .ok();
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{add_watched_folder, init_db, query_media, MediaQuery};
    use image::{RgbImage, ImageFormat};
    use std::fs;
    use std::time::SystemTime;

    #[test]
    fn test_two_phase_fast_scan_and_enrichment() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("gallery_pc_scan2p_{unique}"));
        let media_dir = root.join("Album");
        fs::create_dir_all(&media_dir).unwrap();

        let db_path = root.join("test.db");
        init_db(&db_path).unwrap();

        // Create sample PNG & JPEG
        let img = RgbImage::new(64, 48);
        img.save_with_format(media_dir.join("one.png"), ImageFormat::Png)
            .unwrap();
        img.save_with_format(media_dir.join("two.jpg"), ImageFormat::Jpeg)
            .unwrap();

        let folder = {
            let conn = open_connection(&db_path).unwrap();
            add_watched_folder(&conn, &media_dir.to_string_lossy()).unwrap()
        };

        // Phase 1: fast index
        let summary = fast_index_folder(&db_path, &folder.id, &media_dir).unwrap();
        assert_eq!(summary.total_files, 2);
        assert_eq!(summary.upserted, 2);

        {
            let conn = open_connection(&db_path).unwrap();
            let pending = fetch_pending_metadata_items(&conn).unwrap();
            assert_eq!(pending.len(), 2);
        }

        // Phase 2: enrichment
        let enriched = enrich_pending_metadata_sync(&db_path, None).unwrap();
        assert_eq!(enriched, 2);

        {
            let conn = open_connection(&db_path).unwrap();
            let pending = fetch_pending_metadata_items(&conn).unwrap();
            assert_eq!(pending.len(), 0);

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
            assert_eq!(res.items.len(), 2);
            assert_eq!(res.items[0].width, Some(64));
            assert_eq!(res.items[0].height, Some(48));
            assert_eq!(res.items[1].width, Some(64));
            assert_eq!(res.items[1].height, Some(48));
        }

        let _ = fs::remove_dir_all(&root);
    }

    fn make_box(box_type: &[u8; 4], payload: &[u8]) -> Vec<u8> {
        let size = (8 + payload.len()) as u32;
        let mut out = Vec::with_capacity(size as usize);
        out.extend_from_slice(&size.to_be_bytes());
        out.extend_from_slice(box_type);
        out.extend_from_slice(payload);
        out
    }

    fn make_synthetic_mp4(width: u32, height: u32, rotated_90: bool, unix_ts: u64, duration_ms: u64) -> Vec<u8> {
        let mut ftyp_payload = Vec::new();
        ftyp_payload.extend_from_slice(b"isom");
        ftyp_payload.extend_from_slice(&0u32.to_be_bytes());
        ftyp_payload.extend_from_slice(b"isom");
        let ftyp = make_box(b"ftyp", &ftyp_payload);
        let mdat = make_box(b"mdat", &[0u8; 32]);

        let qt_creation = (unix_ts + 2_082_844_800) as u32;
        let timescale: u32 = 1000;
        let duration = duration_ms as u32;
        let mut mvhd_payload = vec![0u8; 96];
        mvhd_payload[4..8].copy_from_slice(&qt_creation.to_be_bytes());
        mvhd_payload[12..16].copy_from_slice(&timescale.to_be_bytes());
        mvhd_payload[16..20].copy_from_slice(&duration.to_be_bytes());
        let mvhd = make_box(b"mvhd", &mvhd_payload);

        let mut tkhd_payload = vec![0u8; 84];
        // Matrix starts at byte 40 (9 * 4 bytes)
        let matrix: [i32; 9] = if rotated_90 {
            [0, 1 << 16, 0, -(1 << 16), 0, 0, 0, 0, 1 << 30]
        } else {
            [1 << 16, 0, 0, 0, 1 << 16, 0, 0, 0, 1 << 30]
        };
        for (idx, val) in matrix.iter().enumerate() {
            let off = 40 + idx * 4;
            tkhd_payload[off..off + 4].copy_from_slice(&val.to_be_bytes());
        }
        tkhd_payload[76..80].copy_from_slice(&(width << 16).to_be_bytes());
        tkhd_payload[80..84].copy_from_slice(&(height << 16).to_be_bytes());
        let tkhd = make_box(b"tkhd", &tkhd_payload);
        let trak = make_box(b"trak", &tkhd);

        let mut moov_payload = Vec::new();
        moov_payload.extend_from_slice(&mvhd);
        moov_payload.extend_from_slice(&trak);
        let moov = make_box(b"moov", &moov_payload);

        let mut file_bytes = Vec::new();
        file_bytes.extend_from_slice(&ftyp);
        file_bytes.extend_from_slice(&mdat);
        file_bytes.extend_from_slice(&moov);
        file_bytes
    }

    #[test]
    fn test_parse_mp4_metadata_and_rotation() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("gallery_pc_mp4_{unique}"));
        fs::create_dir_all(&dir).unwrap();

        let ts: u64 = 1_700_000_000;
        let landscape_path = dir.join("landscape.mp4");
        fs::write(&landscape_path, make_synthetic_mp4(1920, 1080, false, ts, 12_500)).unwrap();

        let portrait_path = dir.join("portrait.mov");
        fs::write(&portrait_path, make_synthetic_mp4(1920, 1080, true, ts, 8_250)).unwrap();

        let meta_l = parse_mp4_metadata(&landscape_path).unwrap();
        assert_eq!(meta_l.width, Some(1920));
        assert_eq!(meta_l.height, Some(1080));
        assert_eq!(meta_l.duration_ms, Some(12_500));
        assert_eq!(meta_l.taken_at, Some(ts as i64));

        let meta_p = parse_mp4_metadata(&portrait_path).unwrap();
        assert_eq!(meta_p.width, Some(1080));
        assert_eq!(meta_p.height, Some(1920));
        assert_eq!(meta_p.duration_ms, Some(8_250));
        assert_eq!(meta_p.taken_at, Some(ts as i64));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_parse_heic_dimensions_pure_rust() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("gallery_pc_heic_{unique}"));
        fs::create_dir_all(&dir).unwrap();

        let ftyp = make_box(b"ftyp", b"heic\0\0\0\0heic");
        let mut ispe_payload = vec![0u8; 12];
        ispe_payload[4..8].copy_from_slice(&4032u32.to_be_bytes());
        ispe_payload[8..12].copy_from_slice(&3024u32.to_be_bytes());
        let ispe = make_box(b"ispe", &ispe_payload);
        let ipco = make_box(b"ipco", &ispe);
        let iprp = make_box(b"iprp", &ipco);
        let mut meta_payload = vec![0u8; 4]; // FullBox version + flags
        meta_payload.extend_from_slice(&iprp);
        let meta = make_box(b"meta", &meta_payload);

        let mut heic_bytes = Vec::new();
        heic_bytes.extend_from_slice(&ftyp);
        heic_bytes.extend_from_slice(&meta);

        let heic_path = dir.join("photo.heic");
        fs::write(&heic_path, &heic_bytes).unwrap();

        assert_eq!(parse_heic_dimensions(&heic_path), Some((4032, 3024)));

        let _ = fs::remove_dir_all(&dir);
    }

    fn ebml_elem(id: u32, payload: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        for shift in (0..4).rev() {
            let byte = ((id >> (shift * 8)) & 0xFF) as u8;
            if !out.is_empty() || byte != 0 {
                out.push(byte);
            }
        }
        let sz = payload.len() as u64;
        if sz < 127 {
            out.push((sz as u8) | 0x80);
        } else {
            out.push(((sz >> 8) as u8) | 0x40);
            out.push((sz & 0xFF) as u8);
        }
        out.extend_from_slice(payload);
        out
    }

    #[test]
    fn test_parse_ebml_webm_metadata() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("gallery_pc_webm_{unique}"));
        fs::create_dir_all(&dir).unwrap();

        let ebml_hdr = ebml_elem(0x1A45_DFA3, &[0x42, 0x86, 0x81, 0x01]);
        let mut info_payload = Vec::new();
        info_payload.extend_from_slice(&ebml_elem(0x2A_D7B1, &1_000_000u32.to_be_bytes()));
        info_payload.extend_from_slice(&ebml_elem(0x4489, &15_000.0f64.to_be_bytes()));
        let info = ebml_elem(0x1549_A966, &info_payload);

        let mut video_payload = Vec::new();
        video_payload.extend_from_slice(&ebml_elem(0xB0, &1280u16.to_be_bytes()));
        video_payload.extend_from_slice(&ebml_elem(0xBA, &720u16.to_be_bytes()));
        let video = ebml_elem(0xE0, &video_payload);
        let track_entry = ebml_elem(0xAE, &video);
        let tracks = ebml_elem(0x1654_AE6B, &track_entry);

        let mut seg_payload = Vec::new();
        seg_payload.extend_from_slice(&info);
        seg_payload.extend_from_slice(&tracks);
        let segment = ebml_elem(0x1853_8067, &seg_payload);

        let mut webm_bytes = Vec::new();
        webm_bytes.extend_from_slice(&ebml_hdr);
        webm_bytes.extend_from_slice(&segment);

        let webm_path = dir.join("clip.webm");
        fs::write(&webm_path, &webm_bytes).unwrap();

        let mut scratch = vec![0u8; 65_536];
        let parsed = parse_ebml_video_metadata(&webm_path, &mut scratch).unwrap();
        assert_eq!(parsed.duration_ms, Some(15_000));
        assert_eq!(parsed.width, Some(1280));
        assert_eq!(parsed.height, Some(720));

        let _ = fs::remove_dir_all(&dir);
    }

    fn dummy_loose_item(name: &str, ext: &str, size: i64, modified_at: i64) -> crate::db::MediaItem {
        let path = format!("C:\\Temp\\{name}");
        crate::db::MediaItem {
            id: format!("loose:{path}"),
            root_folder_id: "loose".to_string(),
            path,
            parent_dir: "C:\\Temp".to_string(),
            name: name.to_string(),
            ext: ext.to_string(),
            media_type: "image".to_string(),
            size,
            created_at: modified_at,
            modified_at,
            taken_at: None,
            width: None,
            height: None,
            duration_ms: None,
            is_favorite: false,
        }
    }

    #[test]
    fn test_sort_loose_media_items_matches_explorer_order() {
        let base = vec![
            dummy_loose_item("img_10.jpg", "jpg", 200, 10),
            dummy_loose_item("img_2.png", "png", 500, 30),
            dummy_loose_item("clip.mp4", "mp4", 100, 20),
        ];

        // ExactPaths preserves Explorer order and places unlisted files last in natural order
        let mut exact = base.clone();
        sort_loose_media_items(
            &mut exact,
            Some(ExplorerFolderOrder::ExactPaths(vec![
                "C:\\Temp\\clip.mp4".to_string(),
                "C:\\Temp\\IMG_10.JPG".to_string(),
            ])),
        );
        let exact_names: Vec<&str> = exact.iter().map(|it| it.name.as_str()).collect();
        assert_eq!(exact_names, vec!["clip.mp4", "img_10.jpg", "img_2.png"]);

        // SortColumn DateModified desc -> img_2 (30), clip (20), img_10 (10)
        let mut by_date = base.clone();
        sort_loose_media_items(
            &mut by_date,
            Some(ExplorerFolderOrder::SortColumn {
                key: ExplorerSortKey::DateModified,
                asc: false,
            }),
        );
        let date_names: Vec<&str> = by_date.iter().map(|it| it.name.as_str()).collect();
        assert_eq!(date_names, vec!["img_2.png", "clip.mp4", "img_10.jpg"]);

        // SortColumn Size desc -> img_2 (500), img_10 (200), clip (100)
        let mut by_size = base.clone();
        sort_loose_media_items(
            &mut by_size,
            Some(ExplorerFolderOrder::SortColumn {
                key: ExplorerSortKey::Size,
                asc: false,
            }),
        );
        let size_names: Vec<&str> = by_size.iter().map(|it| it.name.as_str()).collect();
        assert_eq!(size_names, vec!["img_2.png", "img_10.jpg", "clip.mp4"]);

        // None fallback -> natural Name asc
        let mut fallback = base;
        sort_loose_media_items(&mut fallback, None);
        let fallback_names: Vec<&str> = fallback.iter().map(|it| it.name.as_str()).collect();
        assert_eq!(fallback_names, vec!["clip.mp4", "img_2.png", "img_10.jpg"]);
    }

    #[test]
    fn test_fast_index_folder_offline_preserves_existing_items() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("gallery_pc_offline_idx_{unique}"));
        let media_dir = root.join("drive_root");
        fs::create_dir_all(&media_dir).unwrap();
        fs::write(media_dir.join("stay.jpg"), vec![0xFF, 0xD8, 0xFF, 0xE0]).unwrap();

        let db_path = root.join("test.db");
        crate::db::init_db(&db_path).unwrap();
        let wf = {
            let conn = open_connection(&db_path).unwrap();
            crate::db::add_watched_folder(&conn, &media_dir.to_string_lossy()).unwrap()
        };

        let first = fast_index_folder(&db_path, &wf.id, &media_dir).unwrap();
        assert_eq!(first.total_files, 1);

        // Simulate drive offline / unmounted without deleting library rows
        fs::remove_dir_all(&media_dir).unwrap();
        let offline = fast_index_folder(&db_path, &wf.id, &media_dir).unwrap();
        assert_eq!(offline.removed, 0);
        assert_eq!(offline.total_files, 0);

        let count: i64 = open_connection(&db_path)
            .unwrap()
            .query_row("SELECT COUNT(*) FROM media_items", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 1);

        let _ = fs::remove_dir_all(&root);
    }
}
