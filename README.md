# GalleryPC

<a href="https://apps.microsoft.com/detail/9MWL82VKLXT4">
  <img src="https://get.microsoft.com/images/en-us%20dark.svg" width="200" alt="Get it from Microsoft Store" />
</a>

> **Language / Ngôn ngữ:** [English](#english) | [Tiếng Việt](#tiếng-việt)

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/screenshots/01-temp-folder-dark.webp" alt="GalleryPC Dark Mode — Multi-Tab & Temporary Folder" /><br />
      <sub><b>Dark Mode</b> · Multi-Tab &amp; Temporary Folder</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/screenshots/02-light-mode-vi.webp" alt="GalleryPC Light Mode — Bilingual VI / EN" /><br />
      <sub><b>Light Mode</b> · Bilingual (VI / EN)</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/screenshots/03-explorer-context-menu.webp" alt="GalleryPC Explorer Context Menu & Multi-Select" /><br />
      <sub><b>Explorer Actions</b> · Right-Click Menu &amp; Multi-Select</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/screenshots/04-quick-look.webp" alt="GalleryPC Quick Look Preview with Space" /><br />
      <sub><b>Quick Look (<code>Space</code>)</b> · Instant Floating Preview</sub>
    </td>
  </tr>
</table>

---

## English

A fast, native desktop photo and video folder gallery for **Windows 11**, built with **Tauri v2**, **Rust**, **React 19**, and **Tailwind CSS v4**.

GalleryPC combines a clean, responsive media timeline and immersive lightbox viewer with native Windows File Explorer workflows — multi-tab browsing, two-way OLE drag-and-drop, clipboard integration, natural sorting, and instant metadata indexing.

### Features

- **Hierarchical, Personalized Sidebar — Active Library or Temporary Folders:** Clean folder tree under `This PC` with drag-and-drop `Freeform` reordering, `Pin` quick access, and `Favorites`. Only indexes folders you explicitly add (never auto-scans your whole disk), plus **Open temporary folder** in a dedicated tab without modifying your library or SQLite database.
- **Clear Collapsible Sections & Visual Date Filtering:** Automatically separates `Zips → Subfolders → Contents` with per-folder collapse states. Built-in filter bar with **visual Explorer-style Date presets** (*Today, Yesterday, This week, Last week, This month, Last month, This year...*), combined with Type, Size, and Favorites filters, Natural Sort, and a 60fps virtualized grid (`3–12` columns via `Ctrl + scroll`).
- **Quickpeek Without Opening a New Window:** Press `Space` to preview photos/videos instantly in a floating overlay and step through with `←/→` without leaving the grid; press `Enter` for the full-screen Lightbox (`F11`, `100%–800%` zoom, 60fps video scrubbing, Filmstrip `F`, EXIF Info `I`).
- **Seamless Two-Way Windows Explorer File Workflows:** Multi-tab browsing (`Ctrl+T`, `Ctrl+W`, middle-click, spring-loaded tabs), native two-way Win32 OLE drag-and-drop (with stacked thumbnail preview & count badge) between GalleryPC, File Explorer, and browsers, two-way `CF_HDROP` Clipboard (`Copy/Cut/Paste`), File Conflict Resolution dialog, built-in `.zip`/`.rar`/`.7z` extraction, `Copy as path`, Reveal in Explorer, and Properties.
- **Register as Windows 11 Default App:** One-click registration as the default photo & video viewer directly from Settings (per-user `HKCU`, no admin required), with **Open With** support for standalone files.
- **Light / Dark Themes & Bilingual UI (`en` / `vi`):** Clean Light Mode and Windows 11 Mica Charcoal Dark Mode with synced native title bar, plus instant switching between English and Vietnamese.

### Tech Stack

- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS v4, Zustand, Lucide React, `@tanstack/react-virtual`
- **Backend:** Tauri v2, Rust (`2021`), SQLite (`rusqlite` in WAL mode), `windows` (Win32 COM / OLE / Shell APIs), `notify`, `kamadak-exif`, `image`, `trash`, `natord`

### Download (Recommended)

- **Microsoft Store:** Install directly from the [Microsoft Store](https://apps.microsoft.com/detail/9MWL82VKLXT4) — one-click install with automatic updates, no build tools required.

### Prerequisites (Windows 11)

- [Node.js](https://nodejs.org/) (LTS)
- [Rust & Cargo](https://rustup.rs/) (`stable-x86_64-pc-windows-msvc`)
- [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) (Desktop development with C++)
- WebView2 Runtime (pre-installed on Windows 11)

### Build & Run from Source (Windows PowerShell)

**Step 1 — Download the source code**

- Click **Code → Download ZIP** on GitHub and extract it to a folder (e.g., `D:\GalleryPC`), or run:
  ```powershell
  git clone https://github.com/TrueSight13/GalleryPC.git
  ```

**Step 2 — Install dependencies (first time only)**

- Open the extracted folder → right-click an empty area → choose **Open in Terminal** (Windows PowerShell) and run:
  ```powershell
  npm.cmd install
  ```

**Step 3 — Choose how to build or run**

*Option A — Build production `.exe` and installers (recommended for regular use; first build takes ~2–5 minutes):*
```powershell
npx.cmd tauri build
```

*Option B — Run immediately in development mode (launches the app window):*
```powershell
npx.cmd tauri dev
```

*(Optional — code verification & unit tests):*
```powershell
npm.cmd run build
npm.cmd test
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```

**Step 4 — Open the output folder (after `npx.cmd tauri build`)**

Run this command to open the release folder directly in File Explorer:
```powershell
explorer.exe .\src-tauri\target\release
```

Inside `src-tauri\target\release\`, you will find:

- **Standalone portable executable (`.exe`):** `src-tauri\target\release\gallery-pc.exe`
- **NSIS installer (`.exe`):** `src-tauri\target\release\bundle\nsis\GalleryPC_<version>_x64-setup.exe`
- **Windows Installer (`.msi`):** `src-tauri\target\release\bundle\msi\GalleryPC_<version>_x64_en-US.msi`

### License

This project is licensed under the [MIT License](LICENSE).

---

## Tiếng Việt

Trình quản lý và duyệt ảnh/video hiệu năng cao dành cho **Windows 11**, được xây dựng bằng **Tauri v2**, **Rust**, **React 19** và **Tailwind CSS v4**.

**GalleryPC** kết hợp dòng thời gian duyệt ảnh/video tối giản, mượt mà cùng trình xem toàn màn hình (Lightbox) với toàn bộ thói quen thao tác quen thuộc của **Windows File Explorer** — duyệt đa Tab, kéo thả OLE 2 chiều, Clipboard chuẩn Windows, sắp xếp tự nhiên (Natural Sort) và lập chỉ mục siêu tốc.

### Tính năng nổi bật

- **Sidebar phân cấp & cá nhân hóa — Thư viện chủ động hoặc thư mục tạm thời:** Cây thư mục phân cấp gọn gàng theo `This PC`, kéo thả sắp xếp tự do (`Freeform`), ghim truy cập nhanh (`Pin`) và gắn sao `Favorites`. Chỉ lập chỉ mục đúng những thư mục bạn chủ động thêm (không tự quét tràn lan ổ đĩa), đồng thời hỗ trợ **mở thư mục tạm thời** trong tab riêng mà không lưu vào thư viện hay ghi SQLite.
- **Phân khối rõ ràng & thu gọn — Thanh lọc theo Ngày theo mốc trực quan:** Tự động tách mạch lạc 3 khối `Zips → Subfolders → Contents` với mũi tên thu gọn/mở rộng lưu riêng cho từng thư mục. Thanh lọc tích hợp sẵn **lọc theo Ngày theo mốc trực quan** (*Hôm nay, Hôm qua, Tuần này, Tuần trước, Tháng này, Tháng trước, Năm nay...*) kết hợp lọc Định dạng, Dung lượng, Yêu thích, Natural Sort và lưới ảo hóa 60fps co giãn `3–12` cột (`Ctrl + lăn chuột`).
- **Quickpeek không cần mở cửa sổ:** Nhấn `Space` để bật khung xem nhanh ảnh/video nổi ngay giữa màn hình và lướt `←/→` tức thì mà không cần mở cửa sổ mới; nhấn `Enter` để chuyển sang Lightbox toàn màn hình (`F11`, zoom `100%–800%`, tua video 60fps, Filmstrip `F`, thông tin EXIF `I`).
- **Tương tác File mượt mà 2 chiều với Windows Explorer:** Hỗ trợ đa Tab chuẩn Windows 11 (`Ctrl+T`, `Ctrl+W`, nhấn chuột giữa, kéo thả tự nhảy tab), kéo thả Win32 OLE 2 chiều (kèm thẻ ảnh xếp chồng & badge đếm số lượng) với File Explorer và trình duyệt web, Clipboard `CF_HDROP` 2 chiều (`Copy/Cut/Paste`), hộp thoại so sánh khi trùng tên file, giải nén trực tiếp `.zip`/`.rar`/`.7z`, sao chép đường dẫn (`Ctrl+Shift+C`), mở đúng vị trí trong Explorer và xem Properties.
- **Đăng ký làm ứng dụng mặc định Windows 11:** Tích hợp sẵn nút đăng ký làm trình xem Ảnh & Video mặc định ngay trong Cài đặt (`HKCU`, không cần quyền Admin), hỗ trợ mở ảnh/video lẻ trực tiếp qua **Open With**.
- **Giao diện Sáng / Tối & Song ngữ (`en` / `vi`):** Hỗ trợ đầy đủ chế độ Sáng (Light Mode) và Tối (Windows 11 Mica Charcoal) đồng bộ màu thanh tiêu đề hệ thống, chuyển đổi tức thì giữa Tiếng Việt và Tiếng Anh.

### Công nghệ sử dụng

- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS v4, Zustand, Lucide React, `@tanstack/react-virtual`
- **Backend:** Tauri v2, Rust (`2021`), SQLite (`rusqlite` chế độ WAL), `windows` (Win32 COM / OLE / Shell APIs), `notify`, `kamadak-exif`, `image`, `trash`, `natord`

### Tải về (Khuyên dùng)

- **Microsoft Store:** Tải trực tiếp [GalleryPC trên Microsoft Store](https://apps.microsoft.com/detail/9MWL82VKLXT4) — cài đặt 1 click, tự động cập nhật, không cần cài môi trường lập trình.

### Yêu cầu môi trường (Windows 11)

- [Node.js](https://nodejs.org/) (LTS)
- [Rust & Cargo](https://rustup.rs/) (`stable-x86_64-pc-windows-msvc`)
- [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) (Desktop development with C++)
- WebView2 Runtime (đã tích hợp sẵn trên Windows 11)

### Cài đặt & Chạy từ mã nguồn (Windows PowerShell)

**Bước 1 — Tải mã nguồn**

- Bấm nút **Code → Download ZIP** trên GitHub rồi giải nén ra một thư mục (ví dụ `D:\GalleryPC`), hoặc chạy:
  ```powershell
  git clone https://github.com/TrueSight13/GalleryPC.git
  ```

**Bước 2 — Cài thư viện (chỉ làm 1 lần đầu)**

- Mở thư mục vừa giải nén → chuột phải vào khoảng trống → chọn **Open in Terminal** (Windows PowerShell) và chạy:
  ```powershell
  npm.cmd install
  ```

**Bước 3 — Chọn cách chạy hoặc đóng gói `.exe`**

*Cách A — Tự đóng gói file `.exe` & bộ cài đặt (khuyên dùng để dùng lâu dài, lần đầu mất khoảng 2–5 phút):*
```powershell
npx.cmd tauri build
```

*Cách B — Chạy thử ngay ở chế độ phát triển (tự mở cửa sổ app):*
```powershell
npx.cmd tauri dev
```

*(Tùy chọn — dành cho kiểm tra code & chạy test):*
```powershell
npm.cmd run build
npm.cmd test
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```

**Bước 4 — Mở thư mục chứa file cài đặt sau khi đóng gói (`npx.cmd tauri build`)**

Chạy lệnh sau để mở thẳng thư mục đầu ra trong File Explorer:
```powershell
explorer.exe .\src-tauri\target\release
```

Bên trong thư mục `src-tauri\target\release\` sẽ có:

- **File chạy thẳng (portable, không cần cài):** `src-tauri\target\release\gallery-pc.exe`
- **Bộ cài đặt NSIS (`.exe`):** `src-tauri\target\release\bundle\nsis\GalleryPC_<version>_x64-setup.exe`
- **Bộ cài đặt Windows Installer (`.msi`):** `src-tauri\target\release\bundle\msi\GalleryPC_<version>_x64_en-US.msi`

### Giấy phép

Dự án được phát hành theo giấy phép [MIT License](LICENSE).
