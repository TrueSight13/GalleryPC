#[cfg(windows)]
pub mod drop_target;

#[derive(Debug, Default, Clone)]
pub struct ShellMediaProps {
    pub taken_at: Option<i64>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub duration_ms: Option<u64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExplorerSortKey {
    Name,
    DateModified,
    DateCreated,
    Size,
    Type,
}

#[derive(Debug, Clone)]
pub enum ExplorerFolderOrder {
    /// Exact visual path order from Explorer's IFolderView2 (for folders <= 1,500 items).
    ExactPaths(Vec<String>),
    /// Primary sort column from Explorer's IFolderView2 (O(1) COM fallback for huge folders).
    SortColumn { key: ExplorerSortKey, asc: bool },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DragDropOutcome {
    pub dropped: bool,
    pub effect: &'static str,
}

#[cfg(windows)]
mod imp {
    use super::{DragDropOutcome, ExplorerFolderOrder, ExplorerSortKey, ShellMediaProps};
    use image::codecs::jpeg::JpegEncoder;
    use image::imageops::FilterType;
    use image::{ColorType, DynamicImage, RgbImage};
    use std::ffi::OsStr;
    use std::mem::{size_of, zeroed, ManuallyDrop};
    use std::os::windows::ffi::OsStrExt;
    use std::os::windows::process::CommandExt;
    use std::path::Path;
    use std::ptr::{copy_nonoverlapping, null_mut};
    use windows::core::{implement, Interface, GUID, HRESULT, PCWSTR, PROPVARIANT, PWSTR, VARIANT};
    use windows::Win32::Foundation::{
        BOOL, COLORREF, DRAGDROP_S_CANCEL, DRAGDROP_S_DROP, DRAGDROP_S_USEDEFAULTCURSORS, FILETIME,
        GlobalFree, HANDLE, HGLOBAL, HWND, POINT, RPC_E_CHANGED_MODE, SIZE, S_OK,
    };
    use windows::Win32::Graphics::Gdi::{
        CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetDIBits, GetObjectW,
        BITMAP, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HBITMAP, HDC, HGDIOBJ,
    };
    use windows::Win32::System::Com::StructuredStorage::{
        PropVariantToFileTime, PropVariantToUInt32, PropVariantToUInt64,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, IDataObject,
        IServiceProvider, CLSCTX_ALL, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
        DVASPECT_CONTENT, FORMATETC, STGMEDIUM, STGMEDIUM_0, TYMED_HGLOBAL,
    };
    use windows::Win32::System::Ole::{
        DoDragDrop, IDropSource, IDropSource_Impl, OleInitialize, ReleaseStgMedium, DROPEFFECT,
        DROPEFFECT_COPY as OLE_DROPEFFECT_COPY, DROPEFFECT_MOVE as OLE_DROPEFFECT_MOVE,
    };
    use windows::Win32::System::Registry::{
        RegCloseKey, RegCreateKeyW, RegOpenKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER,
        KEY_READ, REG_SZ,
    };
    use windows::Win32::System::SystemServices::{MK_LBUTTON, MODIFIERKEYS_FLAGS};
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, GetClipboardData, IsClipboardFormatAvailable,
        OpenClipboard, RegisterClipboardFormatW, SetClipboardData,
    };
    use windows::Win32::System::Memory::{
        GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE, GMEM_ZEROINIT,
    };
    use windows::Win32::System::Variant::PSTF_UTC;
    use windows::Win32::UI::Shell::PropertiesSystem::{
        IPropertyStore, SHGetPropertyStoreFromParsingName, GPS_DEFAULT, GPS_FASTPROPERTIESONLY,
        PROPERTYKEY,
    };
    use windows::Win32::UI::Shell::{
        CLSID_DragDropHelper, DragQueryFileW, IDragSourceHelper, IFolderView2,
        ILCreateFromPathW, ILFree, IPersistFolder2, IShellBrowser, IShellItemArray,
        IShellItemImageFactory, IShellWindows, SHChangeNotify, SHCreateDataObject,
        SHCreateItemFromParsingName, SHGetNameFromIDList, SHOpenFolderAndSelectItems,
        ShellExecuteExW, ShellExecuteW, ShellWindows, DROPFILES, HDROP, SEE_MASK_INVOKEIDLIST,
        SHCNE_ASSOCCHANGED, SHCNF_IDLIST, SHDRAGIMAGE, SHELLEXECUTEINFOW, SID_STopLevelBrowser,
        SIGDN_FILESYSPATH, SIIGBF, SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY, SIIGBF_INCACHEONLY,
        SIIGBF_RESIZETOFIT, SIIGBF_THUMBNAILONLY, SORTCOLUMN, SORTDIRECTION, SVGIO_ALLVIEW,
        SVGIO_FLAG_VIEWORDER, SVGIO_SELECTION, _SVGIO,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        SystemParametersInfoW, SPIF_SENDCHANGE, SPIF_UPDATEINIFILE, SPI_SETDESKWALLPAPER,
        SW_SHOWNORMAL,
    };

    const CF_HDROP_FORMAT: u32 = 15;
    const DROPEFFECT_COPY: u32 = 1;
    const DROPEFFECT_MOVE: u32 = 2;

    const PKEY_MEDIA_DURATION: PROPERTYKEY = PROPERTYKEY {
        fmtid: GUID::from_u128(0x64440490_4C8B_11D1_8B70_080036B11A03),
        pid: 3,
    };
    const PKEY_VIDEO_FRAME_WIDTH: PROPERTYKEY = PROPERTYKEY {
        fmtid: GUID::from_u128(0x64440491_4C8B_11D1_8B70_080036B11A03),
        pid: 3,
    };
    const PKEY_VIDEO_FRAME_HEIGHT: PROPERTYKEY = PROPERTYKEY {
        fmtid: GUID::from_u128(0x64440491_4C8B_11D1_8B70_080036B11A03),
        pid: 4,
    };
    const PKEY_IMAGE_HORIZONTAL_SIZE: PROPERTYKEY = PROPERTYKEY {
        fmtid: GUID::from_u128(0x6444048F_4C8B_11D1_8B70_080036B11A03),
        pid: 3,
    };
    const PKEY_IMAGE_VERTICAL_SIZE: PROPERTYKEY = PROPERTYKEY {
        fmtid: GUID::from_u128(0x6444048F_4C8B_11D1_8B70_080036B11A03),
        pid: 4,
    };
    const PKEY_PHOTO_DATE_TAKEN: PROPERTYKEY = PROPERTYKEY {
        fmtid: GUID::from_u128(0x14B81DA1_0135_4D31_96D9_6CBFC9671A99),
        pid: 36867,
    };

    pub struct ComStaGuard {
        should_uninit: bool,
    }

    impl Drop for ComStaGuard {
        fn drop(&mut self) {
            if self.should_uninit {
                unsafe { CoUninitialize() };
            }
        }
    }

    pub fn init_com_sta() -> ComStaGuard {
        let hr = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
        let should_uninit = hr.is_ok() && hr != RPC_E_CHANGED_MODE;
        ComStaGuard { should_uninit }
    }

    fn to_wide_null(s: &OsStr) -> Vec<u16> {
        s.encode_wide().chain(std::iter::once(0)).collect()
    }

    fn filetime_to_unix_secs(ft: FILETIME) -> Option<i64> {
        let ticks = ((ft.dwHighDateTime as u64) << 32) | (ft.dwLowDateTime as u64);
        if ticks == 0 {
            return None;
        }
        const WINDOWS_TICK: i64 = 10_000_000;
        const SEC_TO_UNIX_EPOCH: i64 = 11_644_473_600;
        let secs = (ticks as i64 / WINDOWS_TICK) - SEC_TO_UNIX_EPOCH;
        if secs > 0 {
            Some(secs)
        } else {
            None
        }
    }

    fn get_u32_prop(store: &IPropertyStore, key: &PROPERTYKEY) -> Option<u32> {
        let pv: PROPVARIANT = unsafe { store.GetValue(key).ok()? };
        let val = unsafe { PropVariantToUInt32(&pv).ok()? };
        if val > 0 {
            Some(val)
        } else {
            None
        }
    }

    fn get_u64_prop(store: &IPropertyStore, key: &PROPERTYKEY) -> Option<u64> {
        let pv: PROPVARIANT = unsafe { store.GetValue(key).ok()? };
        let val = unsafe { PropVariantToUInt64(&pv).ok()? };
        if val > 0 {
            Some(val)
        } else {
            None
        }
    }

    fn get_filetime_prop(store: &IPropertyStore, key: &PROPERTYKEY) -> Option<i64> {
        let pv: PROPVARIANT = unsafe { store.GetValue(key).ok()? };
        let ft = unsafe { PropVariantToFileTime(&pv, PSTF_UTC).ok()? };
        filetime_to_unix_secs(ft)
    }

    pub fn read_shell_properties(path: &Path) -> ShellMediaProps {
        let wide = to_wide_null(path.as_os_str());
        let read_from_store = |store: &IPropertyStore| -> ShellMediaProps {
            let duration_ms = get_u64_prop(store, &PKEY_MEDIA_DURATION).map(|t| t / 10_000);
            let width = get_u32_prop(store, &PKEY_VIDEO_FRAME_WIDTH)
                .or_else(|| get_u32_prop(store, &PKEY_IMAGE_HORIZONTAL_SIZE));
            let height = get_u32_prop(store, &PKEY_VIDEO_FRAME_HEIGHT)
                .or_else(|| get_u32_prop(store, &PKEY_IMAGE_VERTICAL_SIZE));
            let taken_at = get_filetime_prop(store, &PKEY_PHOTO_DATE_TAKEN);
            ShellMediaProps {
                taken_at,
                width,
                height,
                duration_ms,
            }
        };

        if let Ok(fast_store) = unsafe {
            SHGetPropertyStoreFromParsingName::<_, _, IPropertyStore>(
                PCWSTR(wide.as_ptr()),
                None,
                GPS_FASTPROPERTIESONLY,
            )
        } {
            let props = read_from_store(&fast_store);
            if props.duration_ms.is_some()
                || props.width.is_some()
                || props.taken_at.is_some()
            {
                return props;
            }
        }

        let Ok(store) = (unsafe {
            SHGetPropertyStoreFromParsingName::<_, _, IPropertyStore>(
                PCWSTR(wide.as_ptr()),
                None,
                GPS_DEFAULT,
            )
        }) else {
            return ShellMediaProps::default();
        };

        read_from_store(&store)
    }

    pub fn generate_shell_thumbnail_jpeg(
        path: &Path,
        max_size: i32,
        jpeg_quality: u8,
    ) -> Result<Vec<u8>, String> {
        let wide = to_wide_null(path.as_os_str());
        let factory: IShellItemImageFactory =
            unsafe { SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None) }
                .map_err(|e| format!("SHCreateItemFromParsingName failed: {e}"))?;

        struct BitmapGuard(HBITMAP);
        impl Drop for BitmapGuard {
            fn drop(&mut self) {
                unsafe {
                    let _ = DeleteObject(HGDIOBJ(self.0 .0));
                }
            }
        }

        let query_dims = |hb: HBITMAP| -> Option<(i32, i32)> {
            let mut bmp: BITMAP = unsafe { zeroed() };
            let obj_bytes = unsafe {
                GetObjectW(
                    HGDIOBJ(hb.0),
                    size_of::<BITMAP>() as i32,
                    Some(&mut bmp as *mut BITMAP as *mut _),
                )
            };
            if obj_bytes == 0 || bmp.bmWidth <= 0 || bmp.bmHeight <= 0 {
                None
            } else {
                Some((bmp.bmWidth, bmp.bmHeight))
            }
        };

        let target_size = SIZE {
            cx: max_size,
            cy: max_size,
        };

        // Request Explorer's exact native WIC path (SIIGBF_THUMBNAILONLY | SIIGBF_RESIZETOFIT):
        // preserves aspect ratio, avoids tiny cached Explorer bitmaps, and runs fast in C++/SIMD.
        let hb = unsafe {
            factory.GetImage(target_size, SIIGBF_THUMBNAILONLY | SIIGBF_RESIZETOFIT)
        }
        .map_err(|e| format!("IShellItemImageFactory::GetImage failed: {e}"))?;
        let bmp_guard = BitmapGuard(hb);
        let (bm_width, bm_height) = query_dims(hb)
            .ok_or_else(|| "Invalid HBITMAP dimensions".to_string())?;
        let hbitmap = bmp_guard.0;

        let width = bm_width as usize;
        let height = bm_height as usize;

        let hdc = unsafe { CreateCompatibleDC(None) };
        if hdc.is_invalid() {
            return Err("CreateCompatibleDC failed".to_string());
        }
        struct DcGuard(windows::Win32::Graphics::Gdi::HDC);
        impl Drop for DcGuard {
            fn drop(&mut self) {
                unsafe {
                    let _ = DeleteDC(self.0);
                }
            }
        }
        let _dc_guard = DcGuard(hdc);

        let mut bmi: BITMAPINFO = unsafe { zeroed() };
        bmi.bmiHeader = BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: bm_width,
            biHeight: -bm_height, // top-down
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..unsafe { zeroed() }
        };

        let mut bgra = vec![0u8; width * height * 4];
        let scanlines = unsafe {
            GetDIBits(
                hdc,
                hbitmap,
                0,
                height as u32,
                Some(bgra.as_mut_ptr() as *mut _),
                &mut bmi,
                DIB_RGB_COLORS,
            )
        };
        if scanlines == 0 {
            return Err("GetDIBits failed".to_string());
        }

        // Convert BGRA to RGB (compositing semi-transparent edges on dark neutral #171717)
        let mut rgb = Vec::with_capacity(width * height * 3);
        for px in bgra.chunks_exact(4) {
            let b = px[0] as u16;
            let g = px[1] as u16;
            let r = px[2] as u16;
            let a = px[3] as u16;
            if a == 255 || a == 0 {
                rgb.push(r as u8);
                rgb.push(g as u8);
                rgb.push(b as u8);
            } else {
                let bg = 23u16;
                let inv = 255 - a;
                rgb.push(((r * a + bg * inv) / 255) as u8);
                rgb.push(((g * a + bg * inv) / 255) as u8);
                rgb.push(((b * a + bg * inv) / 255) as u8);
            }
        }

        // Zero-overhead fast path: encode Windows WIC bitmaps directly to JPEG;
        // only downscale if a third-party handler exceeds max_size.
        let max_dim = max_size.max(1) as u32;
        let (final_rgb, final_w, final_h) = if width as u32 > max_dim || height as u32 > max_dim {
            if let Some(img) = RgbImage::from_raw(width as u32, height as u32, rgb) {
                let resized = DynamicImage::ImageRgb8(img)
                    .resize(max_dim, max_dim, FilterType::CatmullRom)
                    .to_rgb8();
                let w = resized.width();
                let h = resized.height();
                (resized.into_raw(), w, h)
            } else {
                return Err("Failed to construct RgbImage from shell bitmap".to_string());
            }
        } else {
            (rgb, width as u32, height as u32)
        };

        let mut out = Vec::with_capacity(28 * 1024);
        let mut encoder = JpegEncoder::new_with_quality(&mut out, jpeg_quality);
        encoder
            .encode(&final_rgb, final_w, final_h, ColorType::Rgb8.into())
            .map_err(|e| format!("JPEG encode failed: {e}"))?;

        Ok(out)
    }

    struct ClipboardGuard;
    impl Drop for ClipboardGuard {
        fn drop(&mut self) {
            unsafe {
                let _ = CloseClipboard();
            }
        }
    }

    fn build_hdrop_global(paths: &[String]) -> Result<HGLOBAL, String> {
        let mut wide_paths: Vec<u16> = Vec::new();
        for p in paths {
            wide_paths.extend(OsStr::new(p).encode_wide());
            wide_paths.push(0);
        }
        wide_paths.push(0); // double null terminator

        let dropfiles_size = size_of::<DROPFILES>();
        let total_bytes = dropfiles_size + wide_paths.len() * size_of::<u16>();

        let hdrop_mem: HGLOBAL =
            unsafe { GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, total_bytes) }
                .map_err(|e| format!("GlobalAlloc CF_HDROP failed: {e}"))?;

        let ptr = unsafe { GlobalLock(hdrop_mem) } as *mut u8;
        if ptr.is_null() {
            unsafe {
                let _ = GlobalFree(hdrop_mem);
            }
            return Err("GlobalLock CF_HDROP failed".to_string());
        }

        unsafe {
            let df = DROPFILES {
                pFiles: dropfiles_size as u32,
                pt: POINT { x: 0, y: 0 },
                fNC: BOOL(0),
                fWide: BOOL(1),
            };
            copy_nonoverlapping(&df as *const DROPFILES as *const u8, ptr, dropfiles_size);
            copy_nonoverlapping(
                wide_paths.as_ptr() as *const u8,
                ptr.add(dropfiles_size),
                wide_paths.len() * size_of::<u16>(),
            );
            let _ = GlobalUnlock(hdrop_mem);
        }
        Ok(hdrop_mem)
    }

    pub fn clipboard_set_files(paths: &[String], is_cut: bool) -> Result<(), String> {
        if paths.is_empty() {
            return Err("No paths to copy".to_string());
        }

        let hdrop_mem = build_hdrop_global(paths)?;

        let effect_mem: HGLOBAL =
            unsafe { GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, size_of::<u32>()) }
                .map_err(|e| {
                    unsafe {
                        let _ = GlobalFree(hdrop_mem);
                    }
                    format!("GlobalAlloc DropEffect failed: {e}")
                })?;

        let effect_ptr = unsafe { GlobalLock(effect_mem) } as *mut u32;
        if effect_ptr.is_null() {
            unsafe {
                let _ = GlobalFree(hdrop_mem);
                let _ = GlobalFree(effect_mem);
            }
            return Err("GlobalLock DropEffect failed".to_string());
        }
        unsafe {
            *effect_ptr = if is_cut {
                DROPEFFECT_MOVE
            } else {
                DROPEFFECT_COPY
            };
            let _ = GlobalUnlock(effect_mem);
        }

        let _cb_guard = open_clipboard_with_retry().map_err(|e| {
            unsafe {
                let _ = GlobalFree(hdrop_mem);
                let _ = GlobalFree(effect_mem);
            }
            e
        })?;

        if let Err(e) = unsafe { EmptyClipboard() } {
            unsafe {
                let _ = GlobalFree(hdrop_mem);
                let _ = GlobalFree(effect_mem);
            }
            return Err(format!("EmptyClipboard failed: {e}"));
        }

        if let Err(e) = unsafe { SetClipboardData(CF_HDROP_FORMAT, HANDLE(hdrop_mem.0)) } {
            unsafe {
                let _ = GlobalFree(hdrop_mem);
                let _ = GlobalFree(effect_mem);
            }
            return Err(format!("SetClipboardData CF_HDROP failed: {e}"));
        }

        let fmt_name = to_wide_null(OsStr::new("Preferred DropEffect"));
        let drop_effect_fmt = unsafe { RegisterClipboardFormatW(PCWSTR(fmt_name.as_ptr())) };
        if drop_effect_fmt != 0 {
            if unsafe { SetClipboardData(drop_effect_fmt, HANDLE(effect_mem.0)) }.is_err() {
                unsafe {
                    let _ = GlobalFree(effect_mem);
                }
            }
        } else {
            unsafe {
                let _ = GlobalFree(effect_mem);
            }
        }

        Ok(())
    }

    pub fn clipboard_has_files() -> bool {
        unsafe { IsClipboardFormatAvailable(CF_HDROP_FORMAT).is_ok() }
    }

    fn open_clipboard_with_retry() -> Result<ClipboardGuard, String> {
        let mut last_err = String::new();
        for attempt in 0..10 {
            match unsafe { OpenClipboard(HWND::default()) } {
                Ok(()) => return Ok(ClipboardGuard),
                Err(e) => {
                    last_err = e.to_string();
                    if attempt < 9 {
                        std::thread::sleep(std::time::Duration::from_millis(15));
                    }
                }
            }
        }
        Err(format!("OpenClipboard failed: {last_err}"))
    }

    pub fn clipboard_get_files() -> Result<(Vec<String>, bool), String> {
        if !clipboard_has_files() {
            return Ok((Vec::new(), false));
        }

        let _cb_guard = open_clipboard_with_retry()?;

        let handle = unsafe { GetClipboardData(CF_HDROP_FORMAT) }
            .map_err(|e| format!("GetClipboardData CF_HDROP failed: {e}"))?;
        let hdrop = HDROP(handle.0);

        let count = unsafe { DragQueryFileW(hdrop, 0xFFFFFFFF, None) };
        let mut paths = Vec::with_capacity(count as usize);
        for i in 0..count {
            let len = unsafe { DragQueryFileW(hdrop, i, None) };
            if len == 0 {
                continue;
            }
            let mut buf = vec![0u16; (len + 1) as usize];
            let read = unsafe { DragQueryFileW(hdrop, i, Some(&mut buf)) };
            if read > 0 {
                paths.push(String::from_utf16_lossy(&buf[..read as usize]));
            }
        }

        let mut is_cut = false;
        let fmt_name = to_wide_null(OsStr::new("Preferred DropEffect"));
        let drop_effect_fmt = unsafe { RegisterClipboardFormatW(PCWSTR(fmt_name.as_ptr())) };
        if drop_effect_fmt != 0 && unsafe { IsClipboardFormatAvailable(drop_effect_fmt).is_ok() }
        {
            if let Ok(eff_handle) = unsafe { GetClipboardData(drop_effect_fmt) } {
                let hglobal = HGLOBAL(eff_handle.0);
                let ptr = unsafe { GlobalLock(hglobal) } as *const u32;
                if !ptr.is_null() {
                    let effect = unsafe { *ptr };
                    is_cut = (effect & DROPEFFECT_MOVE) != 0;
                    unsafe {
                        let _ = GlobalUnlock(hglobal);
                    }
                }
            }
        }

        Ok((paths, is_cut))
    }

    pub fn reveal_in_explorer(path: &str) -> Result<(), String> {
        let norm = crate::db::normalize_path(Path::new(path));
        let wide = to_wide_null(OsStr::new(&norm));
        let _com = init_com_sta();

        let pidl = unsafe { ILCreateFromPathW(PCWSTR(wide.as_ptr())) };
        if !pidl.is_null() {
            let res = unsafe { SHOpenFolderAndSelectItems(pidl, None, 0) };
            unsafe { ILFree(Some(pidl)) };
            if res.is_ok() {
                return Ok(());
            }
        }

        std::process::Command::new("explorer")
            .raw_arg(format!("/select,\"{norm}\""))
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {e}"))?;
        Ok(())
    }

    pub fn open_file_properties(path: &str) -> Result<(), String> {
        let verb = to_wide_null(OsStr::new("properties"));
        let file = to_wide_null(OsStr::new(path));
        let mut sei = SHELLEXECUTEINFOW {
            cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
            fMask: SEE_MASK_INVOKEIDLIST,
            hwnd: HWND::default(),
            lpVerb: PCWSTR(verb.as_ptr()),
            lpFile: PCWSTR(file.as_ptr()),
            lpParameters: PCWSTR::null(),
            lpDirectory: PCWSTR::null(),
            nShow: SW_SHOWNORMAL.0,
            hInstApp: Default::default(),
            lpIDList: null_mut(),
            lpClass: PCWSTR::null(),
            hkeyClass: Default::default(),
            dwHotKey: 0,
            Anonymous: unsafe { zeroed() },
            hProcess: HANDLE::default(),
        };
        unsafe { ShellExecuteExW(&mut sei) }
            .map_err(|e| format!("Failed to open properties: {e}"))?;
        Ok(())
    }

    pub fn open_with_default_app(path: &str) -> Result<(), String> {
        let verb = to_wide_null(OsStr::new("open"));
        let file = to_wide_null(OsStr::new(path));
        let res = unsafe {
            ShellExecuteW(
                HWND::default(),
                PCWSTR(verb.as_ptr()),
                PCWSTR(file.as_ptr()),
                PCWSTR::null(),
                PCWSTR::null(),
                SW_SHOWNORMAL,
            )
        };
        if (res.0 as isize) <= 32 {
            return Err(format!("ShellExecuteW failed with code {}", res.0 as isize));
        }
        Ok(())
    }

    pub fn set_desktop_wallpaper(path: &str) -> Result<(), String> {
        let wide = to_wide_null(OsStr::new(path));
        unsafe {
            SystemParametersInfoW(
                SPI_SETDESKWALLPAPER,
                0,
                Some(wide.as_ptr() as *mut _),
                SPIF_UPDATEINIFILE | SPIF_SENDCHANGE,
            )
        }
        .map_err(|e| format!("Failed to set wallpaper: {e}"))?;
        Ok(())
    }

    #[implement(IDropSource)]
    struct FileDropSource;

    impl IDropSource_Impl for FileDropSource_Impl {
        fn QueryContinueDrag(
            &self,
            fescapepressed: BOOL,
            grfkeystate: MODIFIERKEYS_FLAGS,
        ) -> HRESULT {
            if fescapepressed.as_bool() {
                return DRAGDROP_S_CANCEL;
            }
            if (grfkeystate & MK_LBUTTON).0 == 0 {
                return DRAGDROP_S_DROP;
            }
            S_OK
        }

        fn GiveFeedback(&self, _dweffect: DROPEFFECT) -> HRESULT {
            DRAGDROP_S_USEDEFAULTCURSORS
        }
    }

    fn load_shell_thumb_bgra(
        path: &str,
        max_dim: i32,
        flags: SIIGBF,
    ) -> Option<(usize, usize, Vec<u8>)> {
        let wide = to_wide_null(OsStr::new(path));
        let factory: IShellItemImageFactory =
            unsafe { SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None) }.ok()?;
        let hbmp = unsafe {
            factory
                .GetImage(
                    SIZE {
                        cx: max_dim,
                        cy: max_dim,
                    },
                    flags,
                )
                .ok()?
        };

        struct HbmpGuard(HBITMAP);
        impl Drop for HbmpGuard {
            fn drop(&mut self) {
                unsafe {
                    let _ = DeleteObject(HGDIOBJ(self.0 .0));
                }
            }
        }
        let _guard = HbmpGuard(hbmp);

        let mut bmp: BITMAP = unsafe { zeroed() };
        let got = unsafe {
            GetObjectW(
                HGDIOBJ(hbmp.0),
                size_of::<BITMAP>() as i32,
                Some(&mut bmp as *mut _ as *mut _),
            )
        };
        if got == 0 || bmp.bmWidth <= 0 || bmp.bmHeight <= 0 {
            return None;
        }
        let w = bmp.bmWidth as usize;
        let h = bmp.bmHeight as usize;
        let mut bi: BITMAPINFO = unsafe { zeroed() };
        bi.bmiHeader.biSize = size_of::<BITMAPINFOHEADER>() as u32;
        bi.bmiHeader.biWidth = bmp.bmWidth;
        bi.bmiHeader.biHeight = -bmp.bmHeight; // top-down
        bi.bmiHeader.biPlanes = 1;
        bi.bmiHeader.biBitCount = 32;
        bi.bmiHeader.biCompression = BI_RGB.0;

        let mut pixels = vec![0u8; w * h * 4];
        let hdc = unsafe { CreateCompatibleDC(None) };
        if hdc.is_invalid() {
            return None;
        }
        let lines = unsafe {
            GetDIBits(
                hdc,
                hbmp,
                0,
                h as u32,
                Some(pixels.as_mut_ptr() as *mut _),
                &mut bi,
                DIB_RGB_COLORS,
            )
        };
        unsafe {
            let _ = DeleteDC(hdc);
        }
        if lines == 0 {
            return None;
        }
        Some((w, h, pixels))
    }

    fn glyph_5x7(ch: char) -> [u8; 7] {
        match ch {
            '0' => [0b01110, 0b10001, 0b10011, 0b10101, 0b11001, 0b10001, 0b01110],
            '1' => [0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
            '2' => [0b01110, 0b10001, 0b00001, 0b00110, 0b01000, 0b10000, 0b11111],
            '3' => [0b11110, 0b00001, 0b00001, 0b01110, 0b00001, 0b00001, 0b11110],
            '4' => [0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010],
            '5' => [0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110],
            '6' => [0b01110, 0b10000, 0b11110, 0b10001, 0b10001, 0b10001, 0b01110],
            '7' => [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000],
            '8' => [0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110],
            '9' => [0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00010, 0b01100],
            '+' => [0b00000, 0b00100, 0b00100, 0b11111, 0b00100, 0b00100, 0b00000],
            _ => [0; 7],
        }
    }

    fn build_drag_preview_bitmap(paths: &[String]) -> Option<(HBITMAP, SIZE)> {
        const CANVAS: usize = 104;
        const THUMB_BOX: usize = 74;
        let mut bi: BITMAPINFO = unsafe { zeroed() };
        bi.bmiHeader.biSize = size_of::<BITMAPINFOHEADER>() as u32;
        bi.bmiHeader.biWidth = CANVAS as i32;
        bi.bmiHeader.biHeight = -(CANVAS as i32); // top-down
        bi.bmiHeader.biPlanes = 1;
        bi.bmiHeader.biBitCount = 32;
        bi.bmiHeader.biCompression = BI_RGB.0;

        let mut bits_ptr: *mut std::ffi::c_void = null_mut();
        let hbmp = unsafe {
            CreateDIBSection(
                HDC::default(),
                &bi,
                DIB_RGB_COLORS,
                &mut bits_ptr,
                None,
                0,
            )
            .ok()?
        };
        if bits_ptr.is_null() {
            unsafe {
                let _ = DeleteObject(HGDIOBJ(hbmp.0));
            }
            return None;
        }

        let buf = unsafe { std::slice::from_raw_parts_mut(bits_ptr as *mut u8, CANVAS * CANVAS * 4) };
        buf.fill(0);

        let set_px = |buf: &mut [u8], x: usize, y: usize, b: u8, g: u8, r: u8, a: u8| {
            if x >= CANVAS || y >= CANVAS {
                return;
            }
            let idx = (y * CANVAS + x) * 4;
            let af = a as f32 / 255.0;
            buf[idx] = (b as f32 * af) as u8;
            buf[idx + 1] = (g as f32 * af) as u8;
            buf[idx + 2] = (r as f32 * af) as u8;
            buf[idx + 3] = a;
        };

        // Rounded white floating card background
        let radius = 10.0f32;
        for y in 2..(CANVAS - 2) {
            for x in 2..(CANVAS - 2) {
                let dx = if (x as f32) < 2.0 + radius {
                    2.0 + radius - x as f32
                } else if (x as f32) > (CANVAS as f32 - 3.0) - radius {
                    x as f32 - ((CANVAS as f32 - 3.0) - radius)
                } else {
                    0.0
                };
                let dy = if (y as f32) < 2.0 + radius {
                    2.0 + radius - y as f32
                } else if (y as f32) > (CANVAS as f32 - 3.0) - radius {
                    y as f32 - ((CANVAS as f32 - 3.0) - radius)
                } else {
                    0.0
                };
                let dist = (dx * dx + dy * dy).sqrt();
                if dist <= radius {
                    let is_border = dist > radius - 1.2
                        || x == 2
                        || x == CANVAS - 3
                        || y == 2
                        || y == CANVAS - 3;
                    if is_border {
                        set_px(buf, x, y, 200, 196, 192, 235);
                    } else {
                        set_px(buf, x, y, 252, 252, 252, 245);
                    }
                }
            }
        }

        // Load up to 3 thumbnails from Windows cache only (0ms stall on uncached videos/cloud files)
        let mut thumbs: Vec<(usize, usize, Vec<u8>)> = Vec::new();
        for p in paths.iter().take(3) {
            if let Some(t) = load_shell_thumb_bgra(
                p,
                THUMB_BOX as i32,
                SIIGBF_RESIZETOFIT | SIIGBF_BIGGERSIZEOK | SIIGBF_INCACHEONLY,
            ) {
                thumbs.push(t);
            }
        }
        if thumbs.is_empty() && paths.len() == 1 {
            if let Some(t) = load_shell_thumb_bgra(
                &paths[0],
                THUMB_BOX as i32,
                SIIGBF_ICONONLY | SIIGBF_RESIZETOFIT,
            ) {
                thumbs.push(t);
            }
        }

        let stack_count = thumbs.len();
        for (rev_i, (tw, th, tpix)) in thumbs.iter().rev().enumerate() {
            let offset_idx = stack_count.saturating_sub(1).saturating_sub(rev_i);
            let shift = (offset_idx as isize) * 4 - ((stack_count.saturating_sub(1) as isize) * 2);
            let draw_x = ((CANVAS.saturating_sub(*tw)) / 2) as isize - shift;
            let draw_y = ((CANVAS.saturating_sub(*th)) / 2) as isize + shift;

            for ty in 0..*th {
                let cy = draw_y + ty as isize;
                if cy < 4 || cy >= (CANVAS - 4) as isize {
                    continue;
                }
                for tx in 0..*tw {
                    let cx = draw_x + tx as isize;
                    if cx < 4 || cx >= (CANVAS - 4) as isize {
                        continue;
                    }
                    let src_idx = (ty * *tw + tx) * 4;
                    let is_edge = tx == 0 || ty == 0 || tx + 1 == *tw || ty + 1 == *th;
                    if is_edge {
                        set_px(buf, cx as usize, cy as usize, 180, 175, 170, 255);
                    } else {
                        set_px(
                            buf,
                            cx as usize,
                            cy as usize,
                            tpix[src_idx],
                            tpix[src_idx + 1],
                            tpix[src_idx + 2],
                            255,
                        );
                    }
                }
            }
        }

        // Draw crisp Windows blue count badge when dragging > 1 item
        if paths.len() > 1 {
            let label = if paths.len() > 99 {
                "99+".to_string()
            } else {
                paths.len().to_string()
            };
            let scale = 2usize;
            let char_w = 5 * scale;
            let char_h = 7 * scale;
            let spacing = 2usize;
            let text_w = label.len() * char_w + label.len().saturating_sub(1) * spacing;
            let pad_x = 7usize;
            let pad_y = 5usize;
            let badge_w = (text_w + pad_x * 2).max(26);
            let badge_h = char_h + pad_y * 2;
            let bx0 = (CANVAS - badge_w) / 2;
            let by0 = (CANVAS - badge_h) / 2;

            for by in by0..(by0 + badge_h) {
                for bx in bx0..(bx0 + badge_w) {
                    let is_border =
                        bx == bx0 || bx + 1 == bx0 + badge_w || by == by0 || by + 1 == by0 + badge_h;
                    if is_border {
                        set_px(buf, bx, by, 255, 255, 255, 255);
                    } else {
                        // #0072DE -> BGR (0xDE, 0x72, 0x00)
                        set_px(buf, bx, by, 0xDE, 0x72, 0x00, 255);
                    }
                }
            }

            let tx0 = bx0 + (badge_w - text_w) / 2;
            let ty0 = by0 + (badge_h - char_h) / 2;
            for (ci, ch) in label.chars().enumerate() {
                let rows = glyph_5x7(ch);
                let cx_base = tx0 + ci * (char_w + spacing);
                for (ry, bits) in rows.iter().enumerate() {
                    for rx in 0..5usize {
                        if (bits & (1 << (4 - rx))) != 0 {
                            for sy in 0..scale {
                                for sx in 0..scale {
                                    set_px(
                                        buf,
                                        cx_base + rx * scale + sx,
                                        ty0 + ry * scale + sy,
                                        255,
                                        255,
                                        255,
                                        255,
                                    );
                                }
                            }
                        }
                    }
                }
            }
        }

        Some((
            hbmp,
            SIZE {
                cx: CANVAS as i32,
                cy: CANVAS as i32,
            },
        ))
    }

    fn build_file_drag_data_object(paths: &[String]) -> Result<IDataObject, String> {
        let hdrop_mem = build_hdrop_global(paths)?;
        let data_object: IDataObject = match unsafe { SHCreateDataObject(None, None, None) } {
            Ok(obj) => obj,
            Err(e) => {
                unsafe {
                    let _ = GlobalFree(hdrop_mem);
                }
                return Err(format!("SHCreateDataObject failed: {e}"));
            }
        };

        let fmt = FORMATETC {
            cfFormat: CF_HDROP_FORMAT as u16,
            ptd: null_mut(),
            dwAspect: DVASPECT_CONTENT.0,
            lindex: -1,
            tymed: TYMED_HGLOBAL.0 as u32,
        };
        let med = STGMEDIUM {
            tymed: TYMED_HGLOBAL.0 as u32,
            u: STGMEDIUM_0 { hGlobal: hdrop_mem },
            pUnkForRelease: ManuallyDrop::new(None),
        };
        if let Err(e) = unsafe { data_object.SetData(&fmt, &med, true) } {
            unsafe {
                let _ = GlobalFree(hdrop_mem);
            }
            return Err(format!("IDataObject::SetData CF_HDROP failed: {e}"));
        }
        Ok(data_object)
    }

    unsafe fn read_data_object_dword(data_object: &IDataObject, format_name: &str) -> Option<u32> {
        let wide_name = to_wide_null(OsStr::new(format_name));
        let cf = RegisterClipboardFormatW(PCWSTR(wide_name.as_ptr()));
        if cf == 0 {
            return None;
        }
        let fmt = FORMATETC {
            cfFormat: cf as u16,
            ptd: null_mut(),
            dwAspect: DVASPECT_CONTENT.0,
            lindex: -1,
            tymed: TYMED_HGLOBAL.0 as u32,
        };
        let mut med = data_object.GetData(&fmt).ok()?;
        let mut out = None;
        if med.tymed == TYMED_HGLOBAL.0 as u32 {
            let hglobal = med.u.hGlobal;
            if !hglobal.0.is_null() && GlobalSize(hglobal) >= size_of::<u32>() {
                let ptr = GlobalLock(hglobal) as *const u32;
                if !ptr.is_null() {
                    out = Some(*ptr);
                    let _ = GlobalUnlock(hglobal);
                }
            }
        }
        ReleaseStgMedium(&mut med);
        out
    }

    fn resolve_drag_drop_effect(
        hr_is_drop: bool,
        out_effect: u32,
        performed: Option<u32>,
        logical_performed: Option<u32>,
    ) -> &'static str {
        if !hr_is_drop {
            return "none";
        }
        let combined = out_effect | performed.unwrap_or(0) | logical_performed.unwrap_or(0);
        if (combined & DROPEFFECT_MOVE) != 0 {
            "move"
        } else if (combined & DROPEFFECT_COPY) != 0 {
            "copy"
        } else {
            "none"
        }
    }

    pub fn start_file_drag(paths: &[String]) -> Result<DragDropOutcome, String> {
        if paths.is_empty() {
            return Ok(DragDropOutcome {
                dropped: false,
                effect: "none",
            });
        }

        unsafe {
            let _ = OleInitialize(None);
        }

        let data_object = build_file_drag_data_object(paths)?;

        // Attach native Explorer-style stacked drag thumbnail + count badge
        if let Some((hbmp, size)) = build_drag_preview_bitmap(paths) {
            let mut shdi = SHDRAGIMAGE {
                sizeDragImage: size,
                ptOffset: POINT {
                    x: size.cx / 2,
                    y: size.cy / 2,
                },
                hbmpDragImage: hbmp,
                crColorKey: COLORREF(0xFFFFFFFF),
            };
            let attached = unsafe {
                CoCreateInstance::<_, IDragSourceHelper>(
                    &CLSID_DragDropHelper,
                    None,
                    CLSCTX_INPROC_SERVER,
                )
                .and_then(|helper| helper.InitializeFromBitmap(&mut shdi, &data_object))
                .is_ok()
            };
            if !attached {
                unsafe {
                    let _ = DeleteObject(HGDIOBJ(hbmp.0));
                }
            }
        }

        let drop_source: IDropSource = FileDropSource.into();
        let mut out_effect = DROPEFFECT(0);
        let hr = unsafe {
            DoDragDrop(
                &data_object,
                &drop_source,
                OLE_DROPEFFECT_COPY | OLE_DROPEFFECT_MOVE,
                &mut out_effect,
            )
        };

        if hr == DRAGDROP_S_DROP {
            let performed = unsafe { read_data_object_dword(&data_object, "Performed DropEffect") };
            let logical_performed =
                unsafe { read_data_object_dword(&data_object, "Logical Performed DropEffect") };
            return Ok(DragDropOutcome {
                dropped: true,
                effect: resolve_drag_drop_effect(
                    true,
                    out_effect.0,
                    performed,
                    logical_performed,
                ),
            });
        }
        Ok(DragDropOutcome {
            dropped: false,
            effect: "none",
        })
    }

    pub fn print_file(path: &str) -> Result<(), String> {
        let verb = to_wide_null(OsStr::new("print"));
        let file = to_wide_null(OsStr::new(path));
        let res = unsafe {
            ShellExecuteW(
                HWND::default(),
                PCWSTR(verb.as_ptr()),
                PCWSTR(file.as_ptr()),
                PCWSTR::null(),
                PCWSTR::null(),
                SW_SHOWNORMAL,
            )
        };
        if (res.0 as isize) <= 32 {
            return Err(format!("Print command failed with code {}", res.0 as isize));
        }
        Ok(())
    }

    const DEFAULT_APP_EXTENSIONS: &[&str] = &[
        ".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".avif", ".ico", ".tif", ".tiff",
        ".heic", ".heif", ".dng", ".cr2", ".cr3", ".nef", ".arw", ".raf", ".orf", ".rw2",
        ".mp4", ".m4v", ".webm", ".mov", ".mkv", ".avi", ".wmv", ".flv", ".ts", ".3gp",
    ];

    fn reg_set_hkcu_sz(subkey: &str, value_name: Option<&str>, data: &str) -> Result<(), String> {
        let subkey_w = to_wide_null(OsStr::new(subkey));
        let mut hkey = HKEY::default();
        let err = unsafe { RegCreateKeyW(HKEY_CURRENT_USER, PCWSTR(subkey_w.as_ptr()), &mut hkey) };
        if err.0 != 0 {
            return Err(format!(
                "RegCreateKeyW failed for '{subkey}' (code {})",
                err.0
            ));
        }

        let val_name_w = value_name.map(|n| to_wide_null(OsStr::new(n)));
        let val_name_ptr = match &val_name_w {
            Some(v) => PCWSTR(v.as_ptr()),
            None => PCWSTR::null(),
        };
        let data_w = to_wide_null(OsStr::new(data));
        let data_bytes: &[u8] = unsafe {
            std::slice::from_raw_parts(data_w.as_ptr() as *const u8, data_w.len() * 2)
        };

        let set_err = unsafe { RegSetValueExW(hkey, val_name_ptr, 0, REG_SZ, Some(data_bytes)) };
        unsafe {
            let _ = RegCloseKey(hkey);
        }
        if set_err.0 != 0 {
            return Err(format!(
                "RegSetValueExW failed for '{subkey}' (code {})",
                set_err.0
            ));
        }
        Ok(())
    }

    pub fn is_default_app_registered() -> bool {
        let subkey_w = to_wide_null(OsStr::new("Software\\GalleryPC\\Capabilities"));
        let mut hkey = HKEY::default();
        let err = unsafe {
            RegOpenKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(subkey_w.as_ptr()),
                0,
                KEY_READ,
                &mut hkey,
            )
        };
        if err.0 == 0 {
            unsafe {
                let _ = RegCloseKey(hkey);
            }
            true
        } else {
            false
        }
    }

    pub fn register_default_app_and_open_settings() -> Result<(), String> {
        let exe_path = std::env::current_exe()
            .map_err(|e| format!("Failed to locate current executable: {e}"))?;
        let exe_str = exe_path.to_string_lossy().into_owned();
        let exe_name = exe_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("gallery-pc.exe");

        // 1. Register ProgID for GalleryPC media files
        reg_set_hkcu_sz(
            "Software\\Classes\\GalleryPC.Media",
            None,
            "GalleryPC Media File",
        )?;
        reg_set_hkcu_sz(
            "Software\\Classes\\GalleryPC.Media",
            Some("FriendlyTypeName"),
            "GalleryPC Media File",
        )?;
        reg_set_hkcu_sz(
            "Software\\Classes\\GalleryPC.Media\\DefaultIcon",
            None,
            &format!("\"{exe_str}\",0"),
        )?;
        reg_set_hkcu_sz(
            "Software\\Classes\\GalleryPC.Media\\shell\\open\\command",
            None,
            &format!("\"{exe_str}\" \"%1\""),
        )?;

        // 2. Register Applications\<exe> so Open With displays clean name "GalleryPC"
        let app_key = format!("Software\\Classes\\Applications\\{exe_name}");
        reg_set_hkcu_sz(&app_key, Some("FriendlyAppName"), "GalleryPC")?;
        reg_set_hkcu_sz(
            &format!("{app_key}\\DefaultIcon"),
            None,
            &format!("\"{exe_str}\",0"),
        )?;
        reg_set_hkcu_sz(
            &format!("{app_key}\\shell\\open\\command"),
            None,
            &format!("\"{exe_str}\" \"%1\""),
        )?;

        // 3. Register Capabilities + FileAssociations for Windows 11 Default Apps
        reg_set_hkcu_sz(
            "Software\\GalleryPC\\Capabilities",
            Some("ApplicationName"),
            "GalleryPC",
        )?;
        reg_set_hkcu_sz(
            "Software\\GalleryPC\\Capabilities",
            Some("ApplicationDescription"),
            "Modern photo & video viewer and folder gallery for Windows 11",
        )?;

        for ext in DEFAULT_APP_EXTENSIONS {
            reg_set_hkcu_sz(
                "Software\\GalleryPC\\Capabilities\\FileAssociations",
                Some(ext),
                "GalleryPC.Media",
            )?;
            reg_set_hkcu_sz(&format!("{app_key}\\SupportedTypes"), Some(ext), "")?;
        }

        // 4. Register in HKCU\Software\RegisteredApplications
        reg_set_hkcu_sz(
            "Software\\RegisteredApplications",
            Some("GalleryPC"),
            "Software\\GalleryPC\\Capabilities",
        )?;

        // 5. Notify Windows Shell that file associations changed
        unsafe {
            SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None);
        }

        // 6. Open Windows 11 Settings -> Default Apps directly to GalleryPC
        let verb = to_wide_null(OsStr::new("open"));
        let uri = to_wide_null(OsStr::new(
            "ms-settings:defaultapps?registeredAppUser=GalleryPC",
        ));
        let res = unsafe {
            ShellExecuteW(
                HWND::default(),
                PCWSTR(verb.as_ptr()),
                PCWSTR(uri.as_ptr()),
                PCWSTR::null(),
                PCWSTR::null(),
                SW_SHOWNORMAL,
            )
        };
        if (res.0 as isize) <= 32 {
            // Fallback to generic Default Apps page if deep-link is unsupported
            let fallback = to_wide_null(OsStr::new("ms-settings:defaultapps"));
            let res2 = unsafe {
                ShellExecuteW(
                    HWND::default(),
                    PCWSTR(verb.as_ptr()),
                    PCWSTR(fallback.as_ptr()),
                    PCWSTR::null(),
                    PCWSTR::null(),
                    SW_SHOWNORMAL,
                )
            };
            if (res2.0 as isize) <= 32 {
                return Err(format!(
                    "Failed to open Windows Default Apps settings (code {})",
                    res2.0 as isize
                ));
            }
        }

        Ok(())
    }

    fn pwstr_to_string_and_free(pwstr: PWSTR) -> Option<String> {
        if pwstr.is_null() {
            return None;
        }
        let s = unsafe { pwstr.to_string() }.ok();
        unsafe { CoTaskMemFree(Some(pwstr.0 as *const _)) };
        s
    }

    fn shell_item_array_paths(arr: &IShellItemArray) -> Vec<String> {
        let count = unsafe { arr.GetCount() }.unwrap_or(0);
        let mut paths = Vec::with_capacity(count as usize);
        for i in 0..count {
            if let Ok(item) = unsafe { arr.GetItemAt(i) } {
                if let Ok(pwstr) = unsafe { item.GetDisplayName(SIGDN_FILESYSPATH) } {
                    if let Some(s) = pwstr_to_string_and_free(pwstr) {
                        paths.push(s);
                    }
                }
            }
        }
        paths
    }

    fn map_explorer_propkey(pk: &PROPERTYKEY) -> ExplorerSortKey {
        const FMTID_STORAGE: GUID = GUID::from_u128(0xB725F130_47EF_101A_A5F1_02608C9EEBAC);
        const FMTID_SHELL_DETAILS: GUID = GUID::from_u128(0x28636AA6_953D_11D2_B5D6_00C04FD918D0);
        const FMTID_ITEM_DATE: GUID = GUID::from_u128(0xF7DB74B4_4287_4103_AFBA_F1B13DCD75CF);
        if pk.fmtid == FMTID_STORAGE {
            match pk.pid {
                14 => ExplorerSortKey::DateModified,
                15 => ExplorerSortKey::DateCreated,
                12 => ExplorerSortKey::Size,
                4 => ExplorerSortKey::Type,
                _ => ExplorerSortKey::Name,
            }
        } else if pk.fmtid == FMTID_SHELL_DETAILS && pk.pid == 11 {
            ExplorerSortKey::Type
        } else if (pk.fmtid == FMTID_ITEM_DATE && pk.pid == 100)
            || *pk == PKEY_PHOTO_DATE_TAKEN
        {
            // Proxy Date/Date Taken sort with DateModified on >1,500-item folders to avoid full EXIF scan
            ExplorerSortKey::DateModified
        } else {
            ExplorerSortKey::Name
        }
    }

    /// Reads the active sort/display order of an open File Explorer window/tab showing `folder_dir`.
    pub fn get_explorer_folder_order(
        folder_dir: &Path,
        selected_file: Option<&Path>,
    ) -> Option<ExplorerFolderOrder> {
        const MAX_EXACT_VIEW_ITEMS: i32 = 1500;
        let _com = init_com_sta();
        let shell_windows: IShellWindows =
            unsafe { CoCreateInstance(&ShellWindows, None, CLSCTX_ALL) }.ok()?;
        let win_count = unsafe { shell_windows.Count() }.ok()?;
        if win_count <= 0 {
            return None;
        }

        let target_dir_key = crate::db::normalize_path_key(&crate::db::normalize_path(folder_dir));
        let target_file_key =
            selected_file.map(|p| crate::db::normalize_path_key(&crate::db::normalize_path(p)));

        let mut chosen: Option<IFolderView2> = None;
        for i in 0..win_count {
            let Ok(disp) = (unsafe { shell_windows.Item(&VARIANT::from(i)) }) else {
                continue;
            };
            let Ok(sp) = disp.cast::<IServiceProvider>() else {
                continue;
            };
            let Ok(sb) = (unsafe { sp.QueryService::<IShellBrowser>(&SID_STopLevelBrowser) }) else {
                continue;
            };
            let Ok(sv) = (unsafe { sb.QueryActiveShellView() }) else {
                continue;
            };
            let Ok(fv) = sv.cast::<IFolderView2>() else {
                continue;
            };
            let Ok(pf) = (unsafe { fv.GetFolder::<IPersistFolder2>() }) else {
                continue;
            };
            let Ok(pidl) = (unsafe { pf.GetCurFolder() }) else {
                continue;
            };
            let folder_path = unsafe { SHGetNameFromIDList(pidl, SIGDN_FILESYSPATH) }
                .ok()
                .and_then(pwstr_to_string_and_free);
            unsafe { ILFree(Some(pidl as *const _)) };

            let Some(fp) = folder_path else {
                continue;
            };
            if crate::db::normalize_path_key(&fp) != target_dir_key {
                continue;
            }

            if let Some(ref file_key) = target_file_key {
                if let Ok(sel) = unsafe { fv.Items::<IShellItemArray>(SVGIO_SELECTION) } {
                    if shell_item_array_paths(&sel)
                        .into_iter()
                        .any(|p| crate::db::normalize_path_key(&p) == *file_key)
                    {
                        chosen = Some(fv);
                        break;
                    }
                }
            }
            if chosen.is_none() {
                chosen = Some(fv);
            }
        }

        let fv = chosen?;
        let count = unsafe { fv.ItemCount(SVGIO_ALLVIEW) }.unwrap_or(0);
        if count > 0 && count <= MAX_EXACT_VIEW_ITEMS {
            let flags = _SVGIO(SVGIO_ALLVIEW.0 | SVGIO_FLAG_VIEWORDER.0);
            if let Ok(items) = unsafe { fv.Items::<IShellItemArray>(flags) } {
                let paths = shell_item_array_paths(&items);
                if !paths.is_empty() {
                    return Some(ExplorerFolderOrder::ExactPaths(paths));
                }
            }
        }

        let col_count = unsafe { fv.GetSortColumnCount() }.unwrap_or(0);
        if col_count >= 1 {
            let len = (col_count as usize).min(4);
            let mut cols = vec![
                SORTCOLUMN {
                    propkey: PROPERTYKEY::default(),
                    direction: SORTDIRECTION(0),
                };
                len
            ];
            if unsafe { fv.GetSortColumns(&mut cols) }.is_ok() {
                return Some(ExplorerFolderOrder::SortColumn {
                    key: map_explorer_propkey(&cols[0].propkey),
                    asc: cols[0].direction.0 >= 0,
                });
            }
        }

        None
    }

    #[cfg(test)]
    pub(super) fn verify_fast_drag_data_object_5000_paths() {
        let _com = init_com_sta();
        let paths: Vec<String> = (0..5000)
            .map(|i| format!(r"C:\NonExistentGalleryPcTest\img_{i}.jpg"))
            .collect();

        let data_obj = build_file_drag_data_object(&paths).unwrap();
        let fmt = FORMATETC {
            cfFormat: CF_HDROP_FORMAT as u16,
            ptd: null_mut(),
            dwAspect: DVASPECT_CONTENT.0,
            lindex: -1,
            tymed: TYMED_HGLOBAL.0 as u32,
        };
        let mut med = unsafe { data_obj.GetData(&fmt) }.expect("CF_HDROP GetData");
        assert_eq!(med.tymed, TYMED_HGLOBAL.0 as u32);
        let hdrop = HDROP(unsafe { med.u.hGlobal.0 });
        let count = unsafe { DragQueryFileW(hdrop, 0xFFFFFFFF, None) };
        assert_eq!(count, 5000);

        let mut buf0 = [0u16; 260];
        let len0 = unsafe { DragQueryFileW(hdrop, 0, Some(&mut buf0)) } as usize;
        assert_eq!(
            String::from_utf16_lossy(&buf0[..len0]),
            r"C:\NonExistentGalleryPcTest\img_0.jpg"
        );
        let mut buf_last = [0u16; 260];
        let len_last = unsafe { DragQueryFileW(hdrop, 4999, Some(&mut buf_last)) } as usize;
        assert_eq!(
            String::from_utf16_lossy(&buf_last[..len_last]),
            r"C:\NonExistentGalleryPcTest\img_4999.jpg"
        );
        unsafe { ReleaseStgMedium(&mut med) };

        if let Some((hbmp, size)) = build_drag_preview_bitmap(&paths) {
            let mut shdi = SHDRAGIMAGE {
                sizeDragImage: size,
                ptOffset: POINT {
                    x: size.cx / 2,
                    y: size.cy / 2,
                },
                hbmpDragImage: hbmp,
                crColorKey: COLORREF(0xFFFFFFFF),
            };
            let res = unsafe {
                CoCreateInstance::<_, IDragSourceHelper>(
                    &CLSID_DragDropHelper,
                    None,
                    CLSCTX_INPROC_SERVER,
                )
                .and_then(|helper| helper.InitializeFromBitmap(&mut shdi, &data_obj))
            };
            if res.is_err() {
                unsafe {
                    let _ = DeleteObject(HGDIOBJ(hbmp.0));
                }
            }
            assert!(res.is_ok(), "IDragSourceHelper failed: {res:?}");
        }
    }
    #[cfg(test)]
    pub(super) fn verify_resolve_drag_drop_effect_and_performed_drop_effect() {
        assert_eq!(
            resolve_drag_drop_effect(true, 0, Some(DROPEFFECT_MOVE), None),
            "move"
        );
        assert_eq!(
            resolve_drag_drop_effect(true, 0, None, Some(DROPEFFECT_MOVE)),
            "move"
        );
        assert_eq!(
            resolve_drag_drop_effect(true, DROPEFFECT_COPY, None, None),
            "copy"
        );
        assert_eq!(
            resolve_drag_drop_effect(false, DROPEFFECT_MOVE, Some(DROPEFFECT_MOVE), None),
            "none"
        );

        let _com = init_com_sta();
        let paths = vec![r"C:\NonExistentGalleryPcTest\img_0.jpg".to_string()];
        let data_obj = build_file_drag_data_object(&paths).unwrap();
        let wide_name = to_wide_null(OsStr::new("Performed DropEffect"));
        let cf = unsafe { RegisterClipboardFormatW(PCWSTR(wide_name.as_ptr())) };
        assert_ne!(cf, 0);

        let effect_mem: HGLOBAL =
            unsafe { GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, size_of::<u32>()) }.unwrap();
        let effect_ptr = unsafe { GlobalLock(effect_mem) } as *mut u32;
        assert!(!effect_ptr.is_null());
        unsafe {
            *effect_ptr = DROPEFFECT_MOVE;
            let _ = GlobalUnlock(effect_mem);
        }
        let fmt = FORMATETC {
            cfFormat: cf as u16,
            ptd: null_mut(),
            dwAspect: DVASPECT_CONTENT.0,
            lindex: -1,
            tymed: TYMED_HGLOBAL.0 as u32,
        };
        let med = STGMEDIUM {
            tymed: TYMED_HGLOBAL.0 as u32,
            u: STGMEDIUM_0 { hGlobal: effect_mem },
            pUnkForRelease: ManuallyDrop::new(None),
        };
        if let Err(e) = unsafe { data_obj.SetData(&fmt, &med, true) } {
            unsafe {
                let _ = GlobalFree(effect_mem);
            }
            panic!("SetData Performed DropEffect failed: {e}");
        }
        assert_eq!(
            unsafe { read_data_object_dword(&data_obj, "Performed DropEffect") },
            Some(DROPEFFECT_MOVE)
        );
    }
}

#[cfg(not(windows))]
mod imp {
    use super::ShellMediaProps;
    use std::path::Path;

    pub struct ComStaGuard;
    pub fn init_com_sta() -> ComStaGuard {
        ComStaGuard
    }
    pub fn read_shell_properties(_path: &Path) -> ShellMediaProps {
        ShellMediaProps::default()
    }
    pub fn generate_shell_thumbnail_jpeg(
        _path: &Path,
        _max_size: i32,
        _jpeg_quality: u8,
    ) -> Result<Vec<u8>, String> {
        Err("Windows Shell thumbnails unavailable on non-Windows".to_string())
    }
    pub fn clipboard_set_files(_paths: &[String], _is_cut: bool) -> Result<(), String> {
        Err("Windows clipboard unavailable on non-Windows".to_string())
    }
    pub fn clipboard_has_files() -> bool {
        false
    }
    pub fn clipboard_get_files() -> Result<(Vec<String>, bool), String> {
        Err("Windows clipboard unavailable on non-Windows".to_string())
    }
    pub fn reveal_in_explorer(_path: &str) -> Result<(), String> {
        Err("Explorer unavailable on non-Windows".to_string())
    }
    pub fn open_file_properties(_path: &str) -> Result<(), String> {
        Err("Properties unavailable on non-Windows".to_string())
    }
    pub fn open_with_default_app(_path: &str) -> Result<(), String> {
        Err("ShellExecuteW unavailable on non-Windows".to_string())
    }
    pub fn set_desktop_wallpaper(_path: &str) -> Result<(), String> {
        Err("Wallpaper unavailable on non-Windows".to_string())
    }
    pub fn start_file_drag(_paths: &[String]) -> Result<super::DragDropOutcome, String> {
        Err("Native OLE drag unavailable on non-Windows".to_string())
    }
    pub fn print_file(_path: &str) -> Result<(), String> {
        Err("Print unavailable on non-Windows".to_string())
    }
    pub fn is_default_app_registered() -> bool {
        false
    }
    pub fn register_default_app_and_open_settings() -> Result<(), String> {
        Err("Default app registration unavailable on non-Windows".to_string())
    }
    pub fn get_explorer_folder_order(
        _folder_dir: &Path,
        _selected_file: Option<&Path>,
    ) -> Option<super::ExplorerFolderOrder> {
        None
    }
}

pub use imp::*;

#[cfg(all(test, windows))]
mod tests {
    #[test]
    fn test_build_file_drag_data_object_5000_paths_and_drag_helper() {
        super::imp::verify_fast_drag_data_object_5000_paths();
    }

    #[test]
    fn test_resolve_drag_drop_effect_and_performed_drop_effect() {
        super::imp::verify_resolve_drag_drop_effect_and_performed_drop_effect();
    }
}
