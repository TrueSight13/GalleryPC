use exif::{In, Reader as ExifReader, Tag};
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::DynamicImage;
use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::UNIX_EPOCH;

use crate::db::normalize_path_key;
use crate::win32::{generate_shell_thumbnail_jpeg, init_com_sta};

const MAX_QUEUE_LEN: usize = 512;
const THUMB_MAX_DIM: u32 = 512;
const THUMB_JPEG_QUALITY: u8 = 88;
const CACHE_SCHEMA_VERSION: &str = "v6";
const CACHE_VERSION_MARKER: &str = ".cache_version";
const RAM_LRU_MAX_BYTES: usize = 128 * 1024 * 1024;
const DISK_CACHE_MAX_BYTES: u64 = 1024 * 1024 * 1024; // 1 GB
const DISK_CACHE_MAX_FILES: usize = 20_000;

type ThumbCallback = Box<dyn FnOnce(Result<Vec<u8>, String>) + Send>;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearCacheResult {
    pub files_removed: usize,
    pub bytes_freed: u64,
}

struct ThumbLru {
    map: HashMap<String, (Vec<u8>, u64)>,
    order: VecDeque<(String, u64)>,
    total_bytes: usize,
    max_bytes: usize,
    seq: u64,
}

impl ThumbLru {
    fn new(max_bytes: usize) -> Self {
        Self {
            map: HashMap::new(),
            order: VecDeque::new(),
            total_bytes: 0,
            max_bytes,
            seq: 0,
        }
    }

    fn get(&mut self, key: &str) -> Option<Vec<u8>> {
        let next_seq = self.seq + 1;
        let bytes = {
            let entry = self.map.get_mut(key)?;
            entry.1 = next_seq;
            entry.0.clone()
        };
        self.seq = next_seq;
        self.order.push_back((key.to_string(), next_seq));
        if self.order.len() > self.map.len().saturating_mul(4).max(64) {
            self.compact_order();
        }
        Some(bytes)
    }

    fn insert(&mut self, key: String, bytes: Vec<u8>) {
        if bytes.len() > self.max_bytes {
            return;
        }
        if let Some((old, _)) = self.map.remove(&key) {
            self.total_bytes = self.total_bytes.saturating_sub(old.len());
        }
        self.seq += 1;
        let stamp = self.seq;
        self.total_bytes += bytes.len();
        self.map.insert(key.clone(), (bytes, stamp));
        self.order.push_back((key, stamp));

        while self.total_bytes > self.max_bytes {
            let Some((old_key, old_stamp)) = self.order.pop_front() else {
                break;
            };
            if let Some((_, cur_stamp)) = self.map.get(&old_key) {
                if *cur_stamp == old_stamp {
                    if let Some((removed, _)) = self.map.remove(&old_key) {
                        self.total_bytes = self.total_bytes.saturating_sub(removed.len());
                    }
                }
            }
        }
    }

    fn clear(&mut self) {
        self.map.clear();
        self.order.clear();
        self.total_bytes = 0;
    }

    fn compact_order(&mut self) {
        let map = &self.map;
        self.order
            .retain(|(k, s)| map.get(k).is_some_and(|(_, cur)| cur == s));
    }
}

struct ThumbJob {
    key: String,
    file_path: PathBuf,
    cache_path: PathBuf,
}

struct QueueState {
    jobs: VecDeque<ThumbJob>,
    in_flight: HashMap<String, Vec<ThumbCallback>>,
    shutdown: bool,
}

pub struct ThumbnailService {
    cache_dir: PathBuf,
    ram_cache: Arc<Mutex<ThumbLru>>,
    queue: Arc<(Mutex<QueueState>, Condvar)>,
    workers: Vec<thread::JoinHandle<()>>,
}

/// FNV-1a 128-bit hash producing a deterministic 32-char hex filename.
pub fn fnv1a_128_hex(input: &str) -> String {
    const OFFSET_BASIS: u128 = 0x6c62272e07bb0142_62b821756295c58d;
    const PRIME: u128 = 0x0000000001000000_000000000000013b;
    let mut hash = OFFSET_BASIS;
    for byte in input.as_bytes() {
        hash ^= *byte as u128;
        hash = hash.wrapping_mul(PRIME);
    }
    format!("{hash:032x}")
}

fn compute_cache_key(
    file_path: &Path,
    hint_size: Option<u64>,
    hint_mtime: Option<u64>,
) -> Result<String, String> {
    let (size, mtime) = match (hint_size, hint_mtime) {
        (Some(s), Some(m)) => (s, m),
        _ => {
            let meta = fs::metadata(file_path)
                .map_err(|e| format!("File not accessible: {e}"))?;
            let s = meta.len();
            let m = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0);
            (s, m)
        }
    };
    let key_src = format!(
        "{}|{}|{}|{}",
        CACHE_SCHEMA_VERSION,
        normalize_path_key(&file_path.to_string_lossy()),
        size,
        mtime
    );
    Ok(fnv1a_128_hex(&key_src))
}

fn apply_exif_orientation(path: &Path, img: DynamicImage) -> DynamicImage {
    let Ok(file) = fs::File::open(path) else {
        return img;
    };
    let mut reader = BufReader::new(file);
    let Ok(exif) = ExifReader::new().read_from_container(&mut reader) else {
        return img;
    };
    let Some(field) = exif.get_field(Tag::Orientation, In::PRIMARY) else {
        return img;
    };
    match field.value.get_uint(0) {
        Some(2) => img.fliph(),
        Some(3) => img.rotate180(),
        Some(4) => img.flipv(),
        Some(5) => img.rotate90().fliph(),
        Some(6) => img.rotate90(),
        Some(7) => img.rotate270().fliph(),
        Some(8) => img.rotate270(),
        _ => img,
    }
}

fn generate_direct_image_jpeg(path: &Path) -> Result<Vec<u8>, String> {
    let reader = image::ImageReader::open(path)
        .map_err(|e| format!("ImageReader::open failed: {e}"))?
        .with_guessed_format()
        .map_err(|e| format!("with_guessed_format failed: {e}"))?;
    let img = reader
        .decode()
        .map_err(|e| format!("Image decode failed: {e}"))?;
    let img = apply_exif_orientation(path, img);
    let target = img.width().min(img.height()).min(THUMB_MAX_DIM).max(1);
    let thumb = img.resize_to_fill(target, target, FilterType::CatmullRom);
    let rgb = thumb.to_rgb8();
    let mut out = Vec::with_capacity(48 * 1024);
    let mut encoder = JpegEncoder::new_with_quality(&mut out, THUMB_JPEG_QUALITY);
    encoder
        .encode(
            rgb.as_raw(),
            rgb.width(),
            rgb.height(),
            image::ColorType::Rgb8.into(),
        )
        .map_err(|e| format!("JPEG encode failed: {e}"))?;
    Ok(out)
}

fn generate_and_cache(
    file_path: &Path,
    cache_path: &Path,
    worker_id: usize,
) -> Result<Vec<u8>, String> {
    if let Ok(cached) = fs::read(cache_path) {
        return Ok(cached);
    }

    // Use Windows Explorer's native IShellItemImageFactory (WIC C++/SIMD) first for
    // speed, low CPU heat, and smooth anti-aliasing; fallback to Rust direct decode
    // for misnamed images (e.g. PNG/WebP saved with .jpg extension).
    let bytes = generate_shell_thumbnail_jpeg(file_path, THUMB_MAX_DIM as i32, THUMB_JPEG_QUALITY)
        .or_else(|_| generate_direct_image_jpeg(file_path))?;

    let tmp_path = cache_path.with_extension(format!("tmp.{worker_id}"));
    if fs::write(&tmp_path, &bytes).is_ok() {
        let _ = fs::rename(&tmp_path, cache_path);
    }

    Ok(bytes)
}

fn migrate_cache_dir_if_needed(cache_dir: &Path) {
    let marker_path = cache_dir.join(CACHE_VERSION_MARKER);
    let current = fs::read_to_string(&marker_path).unwrap_or_default();
    if current.trim() == CACHE_SCHEMA_VERSION {
        return;
    }
    if let Ok(entries) = fs::read_dir(cache_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file() {
                if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                    if name == CACHE_VERSION_MARKER {
                        continue;
                    }
                }
                let _ = fs::remove_file(&path);
            }
        }
    }
    let _ = fs::write(&marker_path, CACHE_SCHEMA_VERSION);
}

fn prune_disk_cache_if_needed(cache_dir: &Path, max_bytes: u64, max_files: usize) {
    let Ok(entries) = fs::read_dir(cache_dir) else {
        return;
    };
    let mut files: Vec<(PathBuf, u64, std::time::SystemTime)> = Vec::new();
    let mut total_bytes: u64 = 0;

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        if path.file_name().and_then(|n| n.to_str()) == Some(CACHE_VERSION_MARKER) {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let len = meta.len();
        let modified = meta.modified().unwrap_or(UNIX_EPOCH);
        total_bytes = total_bytes.saturating_add(len);
        files.push((path, len, modified));
    }

    if total_bytes <= max_bytes && files.len() <= max_files {
        return;
    }

    // Evict oldest-modified thumbnails first until within both byte and file-count caps
    files.sort_unstable_by_key(|(_, _, modified)| *modified);
    let mut remaining = files.len();
    for (path, len, _) in files {
        if total_bytes <= max_bytes && remaining <= max_files {
            break;
        }
        if fs::remove_file(&path).is_ok() {
            total_bytes = total_bytes.saturating_sub(len);
            remaining = remaining.saturating_sub(1);
        }
    }
}

impl ThumbnailService {
    pub fn new(cache_dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&cache_dir);
        migrate_cache_dir_if_needed(&cache_dir);
        let prune_dir = cache_dir.clone();
        let _ = thread::Builder::new()
            .name("thumb-cache-prune".to_string())
            .spawn(move || {
                prune_disk_cache_if_needed(&prune_dir, DISK_CACHE_MAX_BYTES, DISK_CACHE_MAX_FILES);
            });
        let ram_cache = Arc::new(Mutex::new(ThumbLru::new(RAM_LRU_MAX_BYTES)));
        let queue = Arc::new((
            Mutex::new(QueueState {
                jobs: VecDeque::new(),
                in_flight: HashMap::new(),
                shutdown: false,
            }),
            Condvar::new(),
        ));

        let worker_count = (thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(4)
            / 4)
            .clamp(2, 4);

        let mut workers = Vec::with_capacity(worker_count);
        for worker_id in 0..worker_count {
            let q = Arc::clone(&queue);
            let ram = Arc::clone(&ram_cache);
            let handle = thread::Builder::new()
                .name(format!("thumb-sta-{worker_id}"))
                .spawn(move || {
                    let _com = init_com_sta();
                    let (lock, cvar) = &*q;
                    loop {
                        let job = {
                            let mut state = lock.lock().unwrap_or_else(|e| e.into_inner());
                            while state.jobs.is_empty() && !state.shutdown {
                                state = cvar.wait(state).unwrap_or_else(|e| e.into_inner());
                            }
                            if state.shutdown && state.jobs.is_empty() {
                                return;
                            }
                            // LIFO: prioritize newest visible viewport requests
                            state.jobs.pop_back()
                        };

                        if let Some(job) = job {
                            let res = generate_and_cache(
                                &job.file_path,
                                &job.cache_path,
                                worker_id,
                            );
                            if let Ok(ref bytes) = res {
                                ram.lock()
                                    .unwrap_or_else(|e| e.into_inner())
                                    .insert(job.key.clone(), bytes.clone());
                            }
                            let callbacks = {
                                let mut state = lock.lock().unwrap_or_else(|e| e.into_inner());
                                state.in_flight.remove(&job.key).unwrap_or_default()
                            };
                            for cb in callbacks {
                                cb(res.clone());
                            }
                        }
                    }
                })
                .expect("failed to spawn thumbnail worker");
            workers.push(handle);
        }

        Self {
            cache_dir,
            ram_cache,
            queue,
            workers,
        }
    }

    /// Fast Tier-1 (RAM LRU) + Tier-2 (Zero-stat disk cache) lookup.
    pub fn try_read_fast(
        &self,
        file_path: &Path,
        hint_size: Option<u64>,
        hint_mtime: Option<u64>,
    ) -> Option<Vec<u8>> {
        let key = compute_cache_key(file_path, hint_size, hint_mtime).ok()?;
        if let Some(bytes) = self.ram_cache.lock().unwrap_or_else(|e| e.into_inner()).get(&key) {
            return Some(bytes);
        }
        let cache_path = self.cache_dir.join(format!("{key}.jpg"));
        if let Ok(bytes) = fs::read(&cache_path) {
            self.ram_cache
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .insert(key, bytes.clone());
            return Some(bytes);
        }
        None
    }

    /// Enqueues thumbnail generation with in-flight deduplication and LIFO priority.
    pub fn request_async<F>(
        &self,
        file_path: PathBuf,
        hint_size: Option<u64>,
        hint_mtime: Option<u64>,
        callback: F,
    ) where
        F: FnOnce(Result<Vec<u8>, String>) + Send + 'static,
    {
        let key = match compute_cache_key(&file_path, hint_size, hint_mtime) {
            Ok(k) => k,
            Err(e) => {
                callback(Err(e));
                return;
            }
        };

        if let Some(bytes) = self.ram_cache.lock().unwrap_or_else(|e| e.into_inner()).get(&key) {
            callback(Ok(bytes));
            return;
        }

        let cache_path = self.cache_dir.join(format!("{key}.jpg"));
        if let Ok(bytes) = fs::read(&cache_path) {
            self.ram_cache
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .insert(key, bytes.clone());
            callback(Ok(bytes));
            return;
        }

        let cb: ThumbCallback = Box::new(callback);
        let (lock, cvar) = &*self.queue;
        let mut dropped_cbs: Vec<ThumbCallback> = Vec::new();
        {
            let mut state = lock.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(waiters) = state.in_flight.get_mut(&key) {
                waiters.push(cb);
                return;
            }

            state.in_flight.insert(key.clone(), vec![cb]);
            if state.jobs.len() >= MAX_QUEUE_LEN {
                if let Some(old) = state.jobs.pop_front() {
                    if let Some(cbs) = state.in_flight.remove(&old.key) {
                        dropped_cbs = cbs;
                    }
                }
            }
            state.jobs.push_back(ThumbJob {
                key,
                file_path,
                cache_path,
            });
            cvar.notify_one();
        }

        for old_cb in dropped_cbs {
            old_cb(Err("Thumbnail request superseded by scroll".to_string()));
        }
    }

    pub fn clear_cache(&self) -> Result<ClearCacheResult, String> {
        self.ram_cache.lock().unwrap_or_else(|e| e.into_inner()).clear();
        let mut files_removed = 0usize;
        let mut bytes_freed = 0u64;
        if let Ok(entries) = fs::read_dir(&self.cache_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_file() {
                    if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                        if name == CACHE_VERSION_MARKER {
                            continue;
                        }
                    }
                    if let Ok(meta) = entry.metadata() {
                        bytes_freed += meta.len();
                    }
                    if fs::remove_file(&path).is_ok() {
                        files_removed += 1;
                    }
                }
            }
        }
        Ok(ClearCacheResult {
            files_removed,
            bytes_freed,
        })
    }
}

impl Drop for ThumbnailService {
    fn drop(&mut self) {
        {
            let (lock, cvar) = &*self.queue;
            let mut state = lock.lock().unwrap_or_else(|e| e.into_inner());
            state.shutdown = true;
            cvar.notify_all();
        }
        for handle in self.workers.drain(..) {
            let _ = handle.join();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_thumbnail_lru_eviction() {
        let mut lru = ThumbLru::new(10);
        lru.insert("a".into(), vec![1, 2, 3, 4]);
        lru.insert("b".into(), vec![5, 6, 7, 8]);
        assert!(lru.get("a").is_some()); // bumps "a" above "b"
        lru.insert("c".into(), vec![9, 10, 11, 12]); // total 12 > 10 -> evicts "b"
        assert!(lru.get("b").is_none());
        assert!(lru.get("a").is_some());
        assert!(lru.get("c").is_some());
    }

    #[test]
    fn test_magic_bytes_thumbnail_for_misnamed_extension() {
        let unique = std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!("gallery_pc_misnamed_{unique}.jpg"));
        let img = image::RgbImage::new(32, 32);
        img.save_with_format(&path, image::ImageFormat::Png)
            .unwrap();

        let jpeg = generate_direct_image_jpeg(&path)
            .expect("magic-byte sniffer should decode PNG bytes inside .jpg path");
        assert!(jpeg.starts_with(&[0xFF, 0xD8]));

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn test_disk_cache_pruning_evicts_oldest_files() {
        let unique = std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("gallery_pc_prune_{unique}"));
        fs::create_dir_all(&dir).unwrap();

        fs::write(dir.join(CACHE_VERSION_MARKER), CACHE_SCHEMA_VERSION).unwrap();
        let f1 = dir.join("old.jpg");
        let f2 = dir.join("mid.jpg");
        let f3 = dir.join("new.jpg");
        fs::write(&f1, vec![1u8; 60]).unwrap();
        thread::sleep(std::time::Duration::from_millis(25));
        fs::write(&f2, vec![2u8; 60]).unwrap();
        thread::sleep(std::time::Duration::from_millis(25));
        fs::write(&f3, vec![3u8; 60]).unwrap();

        // Cap at 130 bytes (and 10 files): oldest 60-byte file must be evicted, keeping 120 bytes
        prune_disk_cache_if_needed(&dir, 130, 10);
        assert!(!f1.exists());
        assert!(f2.exists());
        assert!(f3.exists());
        assert!(dir.join(CACHE_VERSION_MARKER).exists());

        // Cap at 1 file: evicts mid.jpg, keeps only newest new.jpg
        prune_disk_cache_if_needed(&dir, 10_000, 1);
        assert!(!f2.exists());
        assert!(f3.exists());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_crop_to_square_thumbnail_preserves_sharpness_without_upscaling() {
        let unique = std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        // Tall portrait image larger than 512 -> cropped to 512x512
        let tall_path = std::env::temp_dir().join(format!("gallery_pc_tall_{unique}.png"));
        let tall_img = image::RgbImage::new(900, 1600);
        tall_img.save(&tall_path).unwrap();
        let tall_jpeg = generate_direct_image_jpeg(&tall_path).unwrap();
        let decoded_tall = image::load_from_memory(&tall_jpeg).unwrap();
        assert_eq!(decoded_tall.width(), 512);
        assert_eq!(decoded_tall.height(), 512);
        let _ = fs::remove_file(&tall_path);

        // Tall portrait image with short side 200 (< 512) -> cropped to 200x200 (no upscaling)
        let small_path = std::env::temp_dir().join(format!("gallery_pc_small_{unique}.png"));
        let small_img = image::RgbImage::new(200, 800);
        small_img.save(&small_path).unwrap();
        let small_jpeg = generate_direct_image_jpeg(&small_path).unwrap();
        let decoded_small = image::load_from_memory(&small_jpeg).unwrap();
        assert_eq!(decoded_small.width(), 200);
        assert_eq!(decoded_small.height(), 200);
        let _ = fs::remove_file(&small_path);
    }

    #[test]
    fn test_cache_migration_purges_old_files_once() {
        let unique = std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("gallery_pc_cache_mig_{unique}"));
        fs::create_dir_all(&dir).unwrap();
        let old_file = dir.join("old_v2_thumb.jpg");
        fs::write(&old_file, b"legacy").unwrap();

        migrate_cache_dir_if_needed(&dir);
        assert!(!old_file.exists());
        assert_eq!(
            fs::read_to_string(dir.join(CACHE_VERSION_MARKER)).unwrap(),
            CACHE_SCHEMA_VERSION
        );

        // Subsequent runs with v3 marker must keep new cache files intact
        let new_file = dir.join("new_v3_thumb.jpg");
        fs::write(&new_file, b"fresh").unwrap();
        migrate_cache_dir_if_needed(&dir);
        assert!(new_file.exists());

        let _ = fs::remove_dir_all(&dir);
    }
}
