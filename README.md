# GalleryPC

> **Ngôn ngữ / Language:** [Tiếng Việt](#tiếng-việt) | [English](#english)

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

### Yêu cầu môi trường (Windows 11)

- [Node.js](https://nodejs.org/) (LTS)
- [Rust & Cargo](https://rustup.rs/) (`stable-x86_64-pc-windows-msvc`)
- [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) (Desktop development with C++)
- WebView2 Runtime (đã tích hợp sẵn trên Windows 11)

### Cài đặt & Chạy từ mã nguồn

```powershell
# Cài đặt thư viện frontend
npm.cmd install

# Chạy ứng dụng ở chế độ phát triển (Vite + Tauri)
npx.cmd tauri dev

# Kiểm tra TypeScript & build frontend
npm.cmd run build

# Kiểm tra & chạy unit test Rust backend
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml

# Đóng gói bộ cài đặt (.exe / .msi)
npx.cmd tauri build
```

### Giấy phép

Dự án được phát hành theo giấy phép [MIT License](LICENSE).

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

### Prerequisites (Windows 11)

- [Node.js](https://nodejs.org/) (LTS)
- [Rust & Cargo](https://rustup.rs/) (`stable-x86_64-pc-windows-msvc`)
- [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) (Desktop development with C++)
- WebView2 Runtime (pre-installed on Windows 11)

### Development

```powershell
# Install frontend dependencies
npm.cmd install

# Run in development mode (Vite + Tauri)
npx.cmd tauri dev

# Type-check and build frontend
npm.cmd run build

# Check and test Rust backend
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml

# Build production installer (.exe / .msi)
npx.cmd tauri build
```

### License

This project is licensed under the [MIT License](LICENSE).
