#![cfg(windows)]

use std::cell::Cell;
use std::collections::HashSet;
use std::ffi::OsString;
use std::os::windows::ffi::OsStringExt;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter};
use windows::Win32::Foundation::{BOOL, HWND, LPARAM, POINT, POINTL};
use windows::Win32::Graphics::Gdi::ScreenToClient;
use windows::Win32::System::Com::{
    CoCreateInstance, IDataObject, CLSCTX_INPROC_SERVER, DVASPECT_CONTENT, FORMATETC, TYMED_HGLOBAL,
};
use windows::Win32::System::DataExchange::RegisterClipboardFormatW;
use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};
use windows::Win32::System::Ole::{
    IDropTarget, IDropTarget_Impl, RegisterDragDrop, ReleaseStgMedium, RevokeDragDrop,
    CF_HDROP, CF_UNICODETEXT, DROPEFFECT, DROPEFFECT_COPY, DROPEFFECT_MOVE, DROPEFFECT_NONE,
};
use windows::Win32::System::SystemServices::{MK_CONTROL, MK_SHIFT, MODIFIERKEYS_FLAGS};
use windows::Win32::UI::Shell::{
    CLSID_DragDropHelper, DragQueryFileW, IDropTargetHelper, HDROP,
};
use windows::Win32::UI::WindowsAndMessaging::{EnumChildWindows, GetClassNameW};
use windows_core::{implement, HSTRING, PCWSTR};

static REGISTERED_HWNDS: Mutex<Option<HashSet<isize>>> = Mutex::new(None);

#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum OleDragEvent {
    Over {
        source: &'static str,
        x: i32,
        y: i32,
    },
    Leave,
    DropFiles {
        paths: Vec<String>,
        x: i32,
        y: i32,
        ctrl: bool,
        shift: bool,
    },
    DropBrowser {
        url: String,
        x: i32,
        y: i32,
    },
}

fn cf_html() -> u16 {
    unsafe { RegisterClipboardFormatW(PCWSTR(HSTRING::from("HTML Format").as_ptr())) as u16 }
}

fn cf_url_w() -> u16 {
    unsafe {
        RegisterClipboardFormatW(PCWSTR(HSTRING::from("UniformResourceLocatorW").as_ptr())) as u16
    }
}

fn make_formatetc(cf: u16) -> FORMATETC {
    FORMATETC {
        cfFormat: cf,
        ptd: std::ptr::null_mut(),
        dwAspect: DVASPECT_CONTENT.0,
        lindex: -1,
        tymed: TYMED_HGLOBAL.0 as u32,
    }
}

unsafe fn has_format(data: &IDataObject, cf: u16) -> bool {
    if cf == 0 {
        return false;
    }
    let fmt = make_formatetc(cf);
    data.QueryGetData(&fmt).is_ok()
}

unsafe fn read_hglobal_bytes(data: &IDataObject, cf: u16) -> Option<Vec<u8>> {
    if cf == 0 {
        return None;
    }
    let fmt = make_formatetc(cf);
    let mut medium = data.GetData(&fmt).ok()?;
    let hglobal = medium.u.hGlobal;
    let ptr = GlobalLock(hglobal);
    let result = if !ptr.is_null() {
        let size = GlobalSize(hglobal);
        if size > 0 {
            let slice = std::slice::from_raw_parts(ptr as *const u8, size);
            Some(slice.to_vec())
        } else {
            None
        }
    } else {
        None
    };
    let _ = GlobalUnlock(hglobal);
    ReleaseStgMedium(&mut medium);
    result
}

fn decode_utf16_nul(bytes: &[u8]) -> String {
    let mut u16s = Vec::with_capacity(bytes.len() / 2);
    for chunk in bytes.chunks_exact(2) {
        let v = u16::from_le_bytes([chunk[0], chunk[1]]);
        if v == 0 {
            break;
        }
        u16s.push(v);
    }
    String::from_utf16_lossy(&u16s).trim().to_string()
}

fn extract_img_src_from_html(html: &str) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    let mut search_from = 0;
    while let Some(img_rel) = lower[search_from..].find("<img") {
        let img_start = search_from + img_rel;
        let tag_end = lower[img_start..]
            .find('>')
            .map(|i| img_start + i)
            .unwrap_or(html.len());
        let tag = &html[img_start..tag_end];
        let tag_lower = &lower[img_start..tag_end];

        if let Some(src_pos) = tag_lower.find("src=") {
            let after_eq = &tag[src_pos + 4..].trim_start();
            let raw_url = if let Some(rest) = after_eq.strip_prefix('"') {
                rest.split('"').next()
            } else if let Some(rest) = after_eq.strip_prefix('\'') {
                rest.split('\'').next()
            } else {
                after_eq.split_whitespace().next()
            };
            if let Some(u) = raw_url {
                let decoded = u.trim().replace("&amp;", "&");
                if decoded.starts_with("http://")
                    || decoded.starts_with("https://")
                    || decoded.starts_with("data:image/")
                {
                    return Some(decoded);
                }
            }
        }
        if tag_end >= html.len() {
            break;
        }
        search_from = tag_end + 1;
    }
    None
}

unsafe fn extract_hdrop_paths(data: &IDataObject) -> Vec<String> {
    let fmt = make_formatetc(CF_HDROP.0);
    let Ok(mut medium) = data.GetData(&fmt) else {
        return Vec::new();
    };
    let hdrop = HDROP(medium.u.hGlobal.0);
    let count = DragQueryFileW(hdrop, u32::MAX, None);
    let mut paths = Vec::with_capacity(count as usize);
    for i in 0..count {
        let len = DragQueryFileW(hdrop, i, None);
        if len == 0 {
            continue;
        }
        let mut buf = vec![0u16; (len + 1) as usize];
        let written = DragQueryFileW(hdrop, i, Some(&mut buf));
        if written > 0 {
            let s = OsString::from_wide(&buf[..written as usize])
                .to_string_lossy()
                .into_owned();
            paths.push(s);
        }
    }
    ReleaseStgMedium(&mut medium);
    paths
}

unsafe fn extract_browser_url(data: &IDataObject) -> Option<String> {
    // 1. HTML Format (<img src="...">) — preferred because linked images put the link in UniformResourceLocatorW
    if let Some(html_bytes) = read_hglobal_bytes(data, cf_html()) {
        let nul_end = html_bytes
            .iter()
            .position(|&b| b == 0)
            .unwrap_or(html_bytes.len());
        let html_str = String::from_utf8_lossy(&html_bytes[..nul_end]);
        if let Some(img_url) = extract_img_src_from_html(&html_str) {
            return Some(img_url);
        }
    }

    // 2. UniformResourceLocatorW
    if let Some(url_bytes) = read_hglobal_bytes(data, cf_url_w()) {
        let url = decode_utf16_nul(&url_bytes);
        if url.starts_with("http://")
            || url.starts_with("https://")
            || url.starts_with("data:image/")
        {
            return Some(url);
        }
    }

    // 3. CF_UNICODETEXT
    if let Some(txt_bytes) = read_hglobal_bytes(data, CF_UNICODETEXT.0) {
        let txt = decode_utf16_nul(&txt_bytes);
        if txt.starts_with("http://")
            || txt.starts_with("https://")
            || txt.starts_with("data:image/")
        {
            return Some(txt);
        }
    }

    None
}

unsafe fn detect_drag_kind(data: &IDataObject) -> u8 {
    if has_format(data, CF_HDROP.0) {
        return 1;
    }
    if has_format(data, cf_html())
        || has_format(data, cf_url_w())
        || has_format(data, CF_UNICODETEXT.0)
    {
        return 2;
    }
    0
}

#[implement(IDropTarget)]
struct UnifiedDropTarget {
    app: AppHandle,
    main_hwnd: HWND,
    drag_kind: Cell<u8>,
    helper: Option<IDropTargetHelper>,
}

impl UnifiedDropTarget {
    fn client_pos(&self, pt: &POINTL) -> (i32, i32) {
        let mut p = POINT { x: pt.x, y: pt.y };
        unsafe {
            let _ = ScreenToClient(self.main_hwnd, &mut p);
        }
        (p.x, p.y)
    }

    fn compute_effect(&self, kind: u8, key_state: MODIFIERKEYS_FLAGS, allowed: DROPEFFECT) -> DROPEFFECT {
        if kind == 0 {
            return DROPEFFECT_NONE;
        }
        if kind == 2 {
            return if (allowed.0 & DROPEFFECT_COPY.0) != 0 {
                DROPEFFECT_COPY
            } else {
                allowed
            };
        }
        // Explorer files (kind == 1)
        let ctrl = (key_state.0 & MK_CONTROL.0) != 0;
        let shift = (key_state.0 & MK_SHIFT.0) != 0;
        if ctrl && (allowed.0 & DROPEFFECT_COPY.0) != 0 {
            DROPEFFECT_COPY
        } else if shift && (allowed.0 & DROPEFFECT_MOVE.0) != 0 {
            DROPEFFECT_MOVE
        } else if (allowed.0 & DROPEFFECT_COPY.0) != 0 {
            DROPEFFECT_COPY
        } else if (allowed.0 & DROPEFFECT_MOVE.0) != 0 {
            DROPEFFECT_MOVE
        } else {
            DROPEFFECT_NONE
        }
    }
}

impl IDropTarget_Impl for UnifiedDropTarget_Impl {
    fn DragEnter(
        &self,
        pdataobj: Option<&IDataObject>,
        grfkeystate: MODIFIERKEYS_FLAGS,
        pt: &POINTL,
        pdweffect: *mut DROPEFFECT,
    ) -> windows_core::Result<()> {
        let kind = unsafe {
            pdataobj
                .map(|d| detect_drag_kind(d))
                .unwrap_or(0)
        };
        self.drag_kind.set(kind);
        let effect = unsafe {
            let eff = if !pdweffect.is_null() {
                self.compute_effect(kind, grfkeystate, *pdweffect)
            } else {
                DROPEFFECT_NONE
            };
            if !pdweffect.is_null() {
                *pdweffect = eff;
            }
            eff
        };
        if let (Some(helper), Some(data)) = (&self.helper, pdataobj) {
            let p = POINT { x: pt.x, y: pt.y };
            unsafe {
                let _ = helper.DragEnter(self.main_hwnd, data, &p, effect);
            }
        }
        if kind != 0 {
            let (x, y) = self.client_pos(pt);
            let source = if kind == 1 { "files" } else { "browser" };
            let _ = self.app.emit("ole-drag-event", OleDragEvent::Over { source, x, y });
        }
        Ok(())
    }

    fn DragOver(
        &self,
        grfkeystate: MODIFIERKEYS_FLAGS,
        pt: &POINTL,
        pdweffect: *mut DROPEFFECT,
    ) -> windows_core::Result<()> {
        let kind = self.drag_kind.get();
        let effect = unsafe {
            let eff = if !pdweffect.is_null() {
                self.compute_effect(kind, grfkeystate, *pdweffect)
            } else {
                DROPEFFECT_NONE
            };
            if !pdweffect.is_null() {
                *pdweffect = eff;
            }
            eff
        };
        if let Some(helper) = &self.helper {
            let p = POINT { x: pt.x, y: pt.y };
            unsafe {
                let _ = helper.DragOver(&p, effect);
            }
        }
        if kind != 0 {
            let (x, y) = self.client_pos(pt);
            let source = if kind == 1 { "files" } else { "browser" };
            let _ = self.app.emit("ole-drag-event", OleDragEvent::Over { source, x, y });
        }
        Ok(())
    }

    fn DragLeave(&self) -> windows_core::Result<()> {
        if let Some(helper) = &self.helper {
            unsafe {
                let _ = helper.DragLeave();
            }
        }
        if self.drag_kind.replace(0) != 0 {
            let _ = self.app.emit("ole-drag-event", OleDragEvent::Leave);
        }
        Ok(())
    }

    fn Drop(
        &self,
        pdataobj: Option<&IDataObject>,
        grfkeystate: MODIFIERKEYS_FLAGS,
        pt: &POINTL,
        pdweffect: *mut DROPEFFECT,
    ) -> windows_core::Result<()> {
        let kind = self.drag_kind.replace(0);
        let (x, y) = self.client_pos(pt);
        let ctrl = (grfkeystate.0 & MK_CONTROL.0) != 0;
        let shift = (grfkeystate.0 & MK_SHIFT.0) != 0;
        let screen_pt = POINT { x: pt.x, y: pt.y };

        if let Some(data) = pdataobj {
            unsafe {
                let paths = extract_hdrop_paths(data);
                if !paths.is_empty() {
                    let eff = if !pdweffect.is_null() {
                        let e = self.compute_effect(1, grfkeystate, *pdweffect);
                        *pdweffect = e;
                        e
                    } else {
                        DROPEFFECT_COPY
                    };
                    if let Some(helper) = &self.helper {
                        let _ = helper.Drop(data, &screen_pt, eff);
                    }
                    let _ = self.app.emit(
                        "ole-drag-event",
                        OleDragEvent::DropFiles {
                            paths,
                            x,
                            y,
                            ctrl,
                            shift,
                        },
                    );
                    return Ok(());
                }

                if let Some(url) = extract_browser_url(data) {
                    if !pdweffect.is_null() {
                        *pdweffect = DROPEFFECT_COPY;
                    }
                    if let Some(helper) = &self.helper {
                        let _ = helper.Drop(data, &screen_pt, DROPEFFECT_COPY);
                    }
                    let _ = self
                        .app
                        .emit("ole-drag-event", OleDragEvent::DropBrowser { url, x, y });
                    return Ok(());
                }
            }
        }

        if let Some(helper) = &self.helper {
            unsafe {
                let _ = helper.DragLeave();
            }
        }

        if kind != 0 {
            let _ = self.app.emit("ole-drag-event", OleDragEvent::Leave);
        }
        unsafe {
            if !pdweffect.is_null() {
                *pdweffect = DROPEFFECT_NONE;
            }
        }
        Ok(())
    }
}

unsafe extern "system" fn enum_child_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let list = &mut *(lparam.0 as *mut Vec<HWND>);
    let mut buf = [0u16; 128];
    let len = GetClassNameW(hwnd, &mut buf);
    if len > 0 {
        let class_name = String::from_utf16_lossy(&buf[..len as usize]);
        if class_name == "Chrome_WidgetWin_0"
            || class_name == "Chrome_WidgetWin_1"
            || class_name == "Chrome_RenderWidgetHostHWND"
        {
            list.push(hwnd);
        }
    }
    BOOL(1)
}

pub fn clear_registered_drop_targets() {
    if let Ok(mut guard) = REGISTERED_HWNDS.lock() {
        if let Some(set) = guard.as_mut() {
            set.clear();
        }
    }
}

/// Attaches the unified OLE `IDropTarget` to `main_hwnd` and its WebView2 child HWNDs.
/// Must be called on the Windows UI (main) thread.
pub fn install_unified_drop_target(app: AppHandle, main_hwnd_raw: isize) {
    let main_hwnd = HWND(main_hwnd_raw as *mut std::ffi::c_void);
    let mut targets = vec![main_hwnd];
    unsafe {
        let _ = EnumChildWindows(
            main_hwnd,
            Some(enum_child_proc),
            LPARAM(&mut targets as *mut Vec<HWND> as isize),
        );
    }

    let mut guard = REGISTERED_HWNDS.lock().unwrap_or_else(|e| e.into_inner());
    let registered = guard.get_or_insert_with(HashSet::new);

    for h in targets {
        let key = h.0 as isize;
        if registered.contains(&key) {
            continue;
        }
        let helper = unsafe {
            CoCreateInstance::<_, IDropTargetHelper>(
                &CLSID_DragDropHelper,
                None,
                CLSCTX_INPROC_SERVER,
            )
            .ok()
        };
        let drop_target: IDropTarget = UnifiedDropTarget {
            app: app.clone(),
            main_hwnd,
            drag_kind: Cell::new(0),
            helper,
        }
        .into();
        unsafe {
            let _ = RevokeDragDrop(h);
            if RegisterDragDrop(h, &drop_target).is_ok() {
                registered.insert(key);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extract_img_src_handles_unclosed_tag_without_panicking() {
        assert_eq!(
            extract_img_src_from_html("<img src=\"https://example.com/a.jpg\""),
            Some("https://example.com/a.jpg".to_string())
        );
        // Unclosed <img tag with no valid src must break cleanly instead of slicing out of bounds
        assert_eq!(extract_img_src_from_html("<img alt=\"broken\""), None);
        assert_eq!(extract_img_src_from_html("<img src=\"javascript:alert(1)\""), None);
    }
}
