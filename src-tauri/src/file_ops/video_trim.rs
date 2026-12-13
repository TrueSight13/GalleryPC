use serde::Deserialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::thread;
use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TrimSaveMode {
    Copy,
    SaveAs,
    Overwrite,
}

/// Resolves the final output path and the temporary render path for a trim operation.
/// Returns `(render_path, final_path)`.
pub fn resolve_trim_paths(
    source: &Path,
    mode: TrimSaveMode,
    custom_output: Option<&Path>,
) -> Result<(PathBuf, PathBuf), String> {
    let parent = source
        .parent()
        .ok_or_else(|| "Cannot determine parent directory of source video".to_string())?;
    let stem = source
        .file_stem()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("video");

    match mode {
        TrimSaveMode::Copy => {
            let final_path = unique_mp4_path(parent, &format!("{stem}_trim"));
            Ok((final_path.clone(), final_path))
        }
        TrimSaveMode::SaveAs => {
            let raw = custom_output
                .ok_or_else(|| "Missing output path for Save As mode".to_string())?;
            let final_path = if raw.extension().is_none() {
                raw.with_extension("mp4")
            } else {
                raw.to_path_buf()
            };
            let same_as_source = crate::db::normalize_path(&final_path)
                .eq_ignore_ascii_case(&crate::db::normalize_path(source));
            if same_as_source {
                let ext = final_path
                    .extension()
                    .and_then(|e| e.to_str())
                    .filter(|e| !e.is_empty())
                    .unwrap_or("mp4");
                let temp_name = format!(
                    ".__gallerypc_trim_{}.{}",
                    uuid::Uuid::new_v4().simple(),
                    ext
                );
                Ok((parent.join(temp_name), final_path))
            } else {
                Ok((final_path.clone(), final_path))
            }
        }
        TrimSaveMode::Overwrite => {
            let ext = source
                .extension()
                .and_then(|e| e.to_str())
                .filter(|e| !e.is_empty())
                .unwrap_or("mp4");
            let temp_name = format!(
                ".__gallerypc_trim_{}.{}",
                uuid::Uuid::new_v4().simple(),
                ext
            );
            let render_path = parent.join(temp_name);
            Ok((render_path, source.to_path_buf()))
        }
    }
}

fn unique_mp4_path(dir: &Path, base_stem: &str) -> PathBuf {
    let candidate = dir.join(format!("{base_stem}.mp4"));
    if !candidate.exists() {
        return candidate;
    }
    let mut idx = 2u32;
    loop {
        let next = dir.join(format!("{base_stem} ({idx}).mp4"));
        if !next.exists() {
            return next;
        }
        idx += 1;
    }
}

fn strip_verbatim_prefix(p: &Path) -> String {
    let s = p.to_string_lossy().into_owned();
    if let Some(rest) = s.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        s
    }
}

/// Replaces `target` with `temp` safely using a backup swap and brief retries
/// in case WebView2 is still releasing the read handle on the original video.
pub fn replace_file_safely(temp: &Path, target: &Path) -> Result<(), String> {
    let parent = target
        .parent()
        .ok_or_else(|| "Cannot determine target directory".to_string())?;
    let backup = parent.join(format!(
        ".__gallerypc_backup_{}.tmp",
        uuid::Uuid::new_v4().simple()
    ));

    let mut moved_backup = false;
    let mut last_err = String::new();
    for _ in 0..18 {
        match fs::rename(target, &backup) {
            Ok(()) => {
                moved_backup = true;
                break;
            }
            Err(e) => {
                last_err = e.to_string();
                thread::sleep(Duration::from_millis(80));
            }
        }
    }

    if !moved_backup {
        let _ = fs::remove_file(temp);
        return Err(format!(
            "Original video is currently locked by another process ({last_err})"
        ));
    }

    if let Err(e) = fs::rename(temp, target) {
        // Restore original file if swap fails
        let _ = fs::rename(&backup, target);
        let _ = fs::remove_file(temp);
        return Err(format!("Failed to replace original video: {e}"));
    }

    let _ = fs::remove_file(&backup);
    Ok(())
}

/// Trims a video between `start_ms` and `end_ms` using Windows 11 Native WinRT
/// `MediaComposition` first, falling back to `ffmpeg` in `PATH` if needed (e.g. MKV/WebM).
pub fn trim_video<F>(
    source: &Path,
    start_ms: u64,
    end_ms: u64,
    mode: TrimSaveMode,
    custom_output: Option<&Path>,
    mut on_progress: F,
) -> Result<PathBuf, String>
where
    F: FnMut(f64) + Send + 'static,
{
    if !source.is_file() {
        return Err("Source video file does not exist".to_string());
    }
    if end_ms <= start_ms + 100 {
        return Err("Selected trim range is too short (minimum 0.1s)".to_string());
    }

    let (render_path, final_path) = resolve_trim_paths(source, mode, custom_output)?;
    if let Some(parent) = render_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create output directory: {e}"))?;
    }

    on_progress(0.0);

    #[cfg(windows)]
    let winrt_result = trim_video_winrt(source, &render_path, start_ms, end_ms, &mut on_progress);

    #[cfg(not(windows))]
    let winrt_result: Result<(), String> =
        Err("Windows MediaComposition is only available on Windows".to_string());

    if let Err(winrt_err) = winrt_result {
        let _ = fs::remove_file(&render_path);
        // Try ffmpeg fallback if available in PATH (useful for .mkv / .webm)
        if let Err(ff_err) = trim_video_ffmpeg(source, &render_path, start_ms, end_ms) {
            let _ = fs::remove_file(&render_path);
            let ext = source
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_uppercase();
            return Err(format!(
                "Cannot trim {ext} video natively ({winrt_err}). FFmpeg fallback unavailable ({ff_err})."
            ));
        }
    }

    if mode == TrimSaveMode::Overwrite || render_path != final_path {
        replace_file_safely(&render_path, &final_path)?;
    }

    on_progress(100.0);
    Ok(final_path)
}

#[cfg(windows)]
fn trim_video_winrt<F>(
    source: &Path,
    dest: &Path,
    start_ms: u64,
    end_ms: u64,
    on_progress: &mut F,
) -> Result<(), String>
where
    F: FnMut(f64) + Send,
{
    use std::sync::{Arc, Mutex};
    use windows::core::{Interface, HSTRING};
    use windows::Foundation::{AsyncOperationProgressHandler, TimeSpan};
    use windows::Media::Editing::{MediaClip, MediaComposition, MediaTrimmingPreference};
    use windows::Media::Transcoding::TranscodeFailureReason;
    use windows::Storage::{CreationCollisionOption, IStorageFile, StorageFile, StorageFolder};
    use windows::Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED};

    let init_ok = unsafe { RoInitialize(RO_INIT_MULTITHREADED).is_ok() };

    let mut run = || -> Result<(), String> {
        let src_str = strip_verbatim_prefix(source);
        let dest_parent = dest
            .parent()
            .ok_or_else(|| "Missing destination parent directory".to_string())?;
        let dest_name = dest
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| "Invalid destination file name".to_string())?;
        let dest_parent_str = strip_verbatim_prefix(dest_parent);

        let src_file = StorageFile::GetFileFromPathAsync(&HSTRING::from(&src_str))
            .map_err(|e| format!("GetFileFromPathAsync failed: {e}"))?
            .get()
            .map_err(|e| format!("Failed to open source video: {e}"))?;

        let src_iface: IStorageFile = src_file
            .cast()
            .map_err(|e| format!("Cast source to IStorageFile failed: {e}"))?;
        let clip = MediaClip::CreateFromFileAsync(&src_iface)
            .map_err(|e| format!("CreateFromFileAsync failed: {e}"))?
            .get()
            .map_err(|e| format!("Unsupported video format for Windows Media Engine: {e}"))?;

        let orig_ticks = clip
            .OriginalDuration()
            .map_err(|e| format!("OriginalDuration failed: {e}"))?
            .Duration;

        // WinRT TimeSpan is in 100-nanosecond ticks (1 ms = 10_000 ticks)
        let start_ticks = ((start_ms as i64).saturating_mul(10_000)).clamp(0, orig_ticks);
        let end_ticks = ((end_ms as i64).saturating_mul(10_000)).clamp(start_ticks, orig_ticks);
        let trim_end_ticks = (orig_ticks - end_ticks).max(0);

        if end_ticks <= start_ticks {
            return Err("Trim range is outside video duration".to_string());
        }

        clip.SetTrimTimeFromStart(TimeSpan {
            Duration: start_ticks,
        })
        .map_err(|e| format!("SetTrimTimeFromStart failed: {e}"))?;

        clip.SetTrimTimeFromEnd(TimeSpan {
            Duration: trim_end_ticks,
        })
        .map_err(|e| format!("SetTrimTimeFromEnd failed: {e}"))?;

        let composition =
            MediaComposition::new().map_err(|e| format!("MediaComposition::new failed: {e}"))?;
        composition
            .Clips()
            .map_err(|e| format!("Clips() failed: {e}"))?
            .Append(&clip)
            .map_err(|e| format!("Clips::Append failed: {e}"))?;

        let dest_folder = StorageFolder::GetFolderFromPathAsync(&HSTRING::from(&dest_parent_str))
            .map_err(|e| format!("GetFolderFromPathAsync failed: {e}"))?
            .get()
            .map_err(|e| format!("Failed to open destination folder: {e}"))?;

        let dest_file = dest_folder
            .CreateFileAsync(
                &HSTRING::from(dest_name),
                CreationCollisionOption::ReplaceExisting,
            )
            .map_err(|e| format!("CreateFileAsync failed: {e}"))?
            .get()
            .map_err(|e| format!("Failed to create destination file: {e}"))?;

        let dest_iface: IStorageFile = dest_file
            .cast()
            .map_err(|e| format!("Cast destination to IStorageFile failed: {e}"))?;
        let render_op = composition
            .RenderToFileWithTrimmingPreferenceAsync(&dest_iface, MediaTrimmingPreference::Precise)
            .map_err(|e| format!("RenderToFileAsync failed: {e}"))?;

        // Track progress via an Arc<Mutex<f64>> polled or forwarded safely
        let last_pct = Arc::new(Mutex::new(0.0_f64));
        let last_pct_cb = Arc::clone(&last_pct);
        let _ = render_op.SetProgress(&AsyncOperationProgressHandler::new(move |_op, pct| {
            if let Ok(mut g) = last_pct_cb.lock() {
                *g = *pct;
            }
            Ok(())
        }));

        // Poll completion with 60ms cadence so we can invoke `on_progress` on this thread
        loop {
            match render_op.Status() {
                Ok(windows::Foundation::AsyncStatus::Started) => {
                    if let Ok(g) = last_pct.lock() {
                        on_progress(*g);
                    }
                    thread::sleep(Duration::from_millis(60));
                }
                _ => break,
            }
        }

        let reason = render_op
            .GetResults()
            .map_err(|e| format!("Render failed: {e}"))?;

        if reason != TranscodeFailureReason::None {
            return Err(format!("Windows transcode failed: {reason:?}"));
        }

        Ok(())
    };

    let result = run();
    if init_ok {
        unsafe {
            RoUninitialize();
        }
    }
    result
}

fn trim_video_ffmpeg(
    source: &Path,
    dest: &Path,
    start_ms: u64,
    end_ms: u64,
) -> Result<(), String> {
    let start_secs = format!("{:.3}", start_ms as f64 / 1000.0);
    let end_secs = format!("{:.3}", end_ms as f64 / 1000.0);

    let mut cmd = Command::new("ffmpeg");
    cmd.args([
        "-y",
        "-ss",
        &start_secs,
        "-to",
        &end_secs,
        "-i",
    ])
    .arg(source)
    .args(["-c", "copy"])
    .arg(dest);

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let output = cmd
        .output()
        .map_err(|e| format!("ffmpeg not found in PATH: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("ffmpeg exited with error: {}", stderr.trim()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_trim_paths_handles_copy_save_as_and_overwrite() {
        let dir = std::env::temp_dir().join(format!(
            "gallerypc_trim_paths_{}",
            uuid::Uuid::new_v4()
        ));
        fs::create_dir_all(&dir).unwrap();
        let src = dir.join("clip.mp4");
        fs::write(&src, b"dummy").unwrap();

        // 1. Copy creates clip_trim.mp4, then clip_trim (2).mp4 if exists
        let (r1, f1) = resolve_trim_paths(&src, TrimSaveMode::Copy, None).unwrap();
        assert_eq!(r1, f1);
        assert_eq!(f1.file_name().unwrap(), "clip_trim.mp4");
        fs::write(&f1, b"trimmed").unwrap();

        let (_r2, f2) = resolve_trim_paths(&src, TrimSaveMode::Copy, None).unwrap();
        assert_eq!(f2.file_name().unwrap(), "clip_trim (2).mp4");

        // 2. SaveAs appends .mp4 if missing
        let custom = dir.join("my_cut");
        let (rs, fs_out) =
            resolve_trim_paths(&src, TrimSaveMode::SaveAs, Some(&custom)).unwrap();
        assert_eq!(rs, fs_out);
        assert_eq!(fs_out.file_name().unwrap(), "my_cut.mp4");

        // 3. SaveAs targeting the same source video routes via temp render path safely
        let (rss, fss) = resolve_trim_paths(&src, TrimSaveMode::SaveAs, Some(&src)).unwrap();
        assert_eq!(fss, src);
        assert_ne!(rss, src);
        assert_eq!(rss.parent(), src.parent());

        // 4. Overwrite renders to a temp file in the same folder and targets source
        let (ro, fo) = resolve_trim_paths(&src, TrimSaveMode::Overwrite, None).unwrap();
        assert_eq!(fo, src);
        assert_ne!(ro, src);
        assert_eq!(ro.parent(), src.parent());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn trim_video_rejects_invalid_range() {
        let dir = std::env::temp_dir().join(format!(
            "gallerypc_trim_invalid_{}",
            uuid::Uuid::new_v4()
        ));
        fs::create_dir_all(&dir).unwrap();
        let src = dir.join("clip.mp4");
        fs::write(&src, b"dummy").unwrap();

        let err = trim_video(&src, 2000, 2000, TrimSaveMode::Copy, None, |_| {}).unwrap_err();
        assert!(err.contains("short"));

        let _ = fs::remove_dir_all(&dir);
    }
}
