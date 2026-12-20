# Changelog

Mọi thay đổi đáng chú ý của **GalleryPC** được ghi nhận tại đây theo định dạng [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [1.9.0] - 2026-12-20

### Added
- **Hoàn tác / Làm lại (`Ctrl+Z` / `Ctrl+Y`) chuẩn Windows File Explorer** ([undo.rs](src-tauri/src/file_ops/undo.rs), [file_ops/mod.rs](src-tauri/src/file_ops/mod.rs), [commands/mod.rs](src-tauri/src/commands/mod.rs), [lib.rs](src-tauri/src/lib.rs), [galleryStore.ts](src/stores/galleryStore.ts), [App.tsx](src/App.tsx), [LightboxModal.tsx](src/features/lightbox/LightboxModal.tsx), [ContextMenu.tsx](src/features/gallery/ContextMenu.tsx)):
  - Hỗ trợ `Ctrl+Z` (Hoàn tác) và `Ctrl+Y` / `Ctrl+Shift+Z` (Làm lại) tối đa `30` bước trong phiên chạy cho *Xóa vào Thùng rác*, *Đổi tên (đơn & hàng loạt)*, *Di chuyển (Cut/Paste, Move to, kéo thả)*, *Sao chép (đưa bản sao vào Thùng rác an toàn)* và *Tạo thư mục mới*. Hoạt động cả ngoài lưới lẫn trong Lightbox, kèm mục Hoàn tác/Làm lại trên menu chuột phải vùng trống và bảo vệ tuyệt đối không ghi đè đích trùng tên.
- **Đổi tên hàng loạt (Batch Rename) chuẩn Windows File Explorer** ([file_ops/mod.rs](src-tauri/src/file_ops/mod.rs), [ActionModals.tsx](src/features/dialogs/ActionModals.tsx), [pathSelection.ts](src/lib/pathSelection.ts)):
  - Chọn `≥ 2` mục (Ảnh/Video/Zip/Thư mục con) rồi bấm `F2` hoặc chuột phải → *Đổi tên (F2)* để nhập tên gốc chung; tự giữ đuôi gốc, đánh số `Tên (1).ext, Tên (2).ext...` (bỏ qua số trùng ngoài lô), đổi tên 2 pha an toàn khi trùng vòng nhau, xem trước trực tiếp trong hộp thoại và hoàn tác cả lô chỉ bằng 1 lần `Ctrl+Z`.

### Fixed & Improved
- **Giữ nguyên vị trí đang xem & hết giật khung hình khi xóa nhiều ảnh** ([viewportAnchor.ts](src/lib/viewportAnchor.ts), [GalleryView.tsx](src/features/gallery/GalleryView.tsx), [galleryStore.ts](src/stores/galleryStore.ts), [App.tsx](src/App.tsx)):
  - Loại ngay các mục đã xóa bằng 1 lượt cập nhật lạc quan (optimistic prune) + làm mới nền im lặng (`silent: true`) không chớp `loading`, đồng thời neo vị trí cuộn đồng bộ trước khi paint vào ảnh kế tiếp còn lại tại mép trên khung hình giống Windows File Explorer.
- **Hỏi xử lý ảnh/tệp trùng tên khi *Giải nén tại đây*** ([file_ops/mod.rs](src-tauri/src/file_ops/mod.rs), [commands/mod.rs](src-tauri/src/commands/mod.rs), [lib.rs](src-tauri/src/lib.rs), [tauri.ts](src/lib/tauri.ts), [galleryStore.ts](src/stores/galleryStore.ts), [FileConflictModal.tsx](src/features/dialogs/FileConflictModal.tsx)):
  - Mọi công cụ giải nén (`UnRAR`/`WinRAR`/`7z`/`tar.exe`) khi chạy *Giải nén tại đây* đều tách qua thư mục staging tạm cùng ổ `.__gallerypc_extract_*`, tự gộp thư mục con trùng tên và mở hộp thoại so sánh 2 bên `FileConflictModal` (*Replace / Skip / Keep both* + *Apply to all*) cho từng tệp bị trùng (hiển thị cả ảnh & video); tự dọn sạch staging khi hủy/`Esc`. Chế độ *Giải nén vào thư mục con* giữ nguyên tạo tên mới (`Tên (2)`).
- **Khóa cứng thanh chọn nhiều 1 dòng cố định chiều cao & thu nhỏ 4 nút mật độ cột** ([Toolbar.tsx](src/features/toolbar/Toolbar.tsx), [index.css](src/index.css)):
  - Cố định dòng 2 (`h-10`) không nhảy dòng hay đẩy lưới khi chọn nhiều ảnh, giữ nguyên chữ đầy đủ cả 5 nút thao tác với font/padding gọn hơn (tự cuộn ngang ẩn scrollbar khi cửa sổ siêu hẹp) và thu nhỏ cụm 4 nút cột bên phải (`h-7 w-7`, icon `15px`).

## [1.8.0] - 2026-12-17

### Added
- **Chế độ xem hàng ngang giữ nguyên tỷ lệ (Justified Rows kiểu Google Photos) ở nấc ngay sau 4 cột cho `Contents`** ([justifiedLayout.ts](src/lib/justifiedLayout.ts), [buildVirtualRows.ts](src/features/gallery/buildVirtualRows.ts), [GalleryView.tsx](src/features/gallery/GalleryView.tsx), [ThumbImage.tsx](src/components/ThumbImage.tsx), [Toolbar.tsx](src/features/toolbar/Toolbar.tsx), [typeAhead.ts](src/lib/typeAhead.ts)):
  - Lưới vuông chạy tối thiểu từ `12 → 4` cột; khi bấm nút `Justified (4)` hoặc giữ `Ctrl` + lăn chuột xuống qua nấc `4` (lăn lên tăng cột tới `12`, lăn xuống giảm cột về `4` rồi `Justified (4)`), phần `Contents` xếp thành hàng ngang bằng chiều cao (~`210–300px`) giữ nguyên tỷ lệ gốc không crop và đúng thứ tự trái → phải, `Zips` và `Subfolders` giữ nguyên thẻ vuông `4` cột, đồng thời tự nâng nét ảnh hiển thị lên độ phân giải gốc (`thumb://` → `asset://`).

### Fixed
- **Tổng kiểm tra & gia cố toàn diện độ an toàn dữ liệu, hiệu năng thư viện lớn và dọn code thừa** ([file_ops/mod.rs](src-tauri/src/file_ops/mod.rs), [scanner/mod.rs](src-tauri/src/scanner/mod.rs), [db/mod.rs](src-tauri/src/db/mod.rs), [win32/drop_target.rs](src-tauri/src/win32/drop_target.rs), [lib.rs](src-tauri/src/lib.rs), [LightboxModal.tsx](src/features/lightbox/LightboxModal.tsx), [ContextMenu.tsx](src/features/gallery/ContextMenu.tsx), [GalleryView.tsx](src/features/gallery/GalleryView.tsx), [ActionModals.tsx](src/features/dialogs/ActionModals.tsx), [galleryStore.ts](src/stores/galleryStore.ts), [App.tsx](src/App.tsx), [Toolbar.tsx](src/features/toolbar/Toolbar.tsx)):
  - **An toàn dữ liệu:** Không xóa ngược bản copy ở thư mục đích nếu xóa thư mục nguồn khi Move khác ổ gặp lỗi giữa chừng; giữ nguyên chỉ mục SQLite nếu ổ rời hoặc `G:\My Drive` tạm offline khi quét; chế độ giải nén tại chỗ (*Extract here*) tự đổi tên khi trùng thay vì ghi đè âm thầm; bổ sung giới hạn `100 MB`, kiểm tra magic bytes media và chặn tên thiết bị cấm Windows (`CON`/`NUL`/`COM1`...) cho thả tệp từ trình duyệt (`save_bytes_to_folder`).
  - **Hiệu năng & Hành vi UI:** Ảo hóa cửa sổ trượt ±40 ảnh cho dải Filmstrip (`F`) tránh treo WebView2 trên thư mục lớn; sửa kiểm tra Yêu thích menu chuột phải từ `O(N²)` sang `Set O(1)`; gom đo DOM chọn Marquee bằng `requestAnimationFrame`; sửa toast sai khi chọn thư mục dán/di chuyển bị dừng ở bước xử lý trùng tên; chặn nút Back/Forward chuột phía sau toàn bộ hộp thoại; dọn đăng ký `IDropTarget` khi đóng cửa sổ `main`, dọn `tabSelections` khi đóng Tab, rút gọn kiểm tra `has_children` bằng SQLite, đồng bộ nhãn tiếng Việt trên thanh chọn nhiều và xóa ~195 dòng code chết/trùng.
- **Chế độ `Justified (4)` hoạt động đầy đủ trên Thư mục tạm (Temporary Folder) & `Flat recursive view`** ([ThumbImage.tsx](src/components/ThumbImage.tsx), [GalleryView.tsx](src/features/gallery/GalleryView.tsx)):
  - Tự động đọc `naturalWidth` / `naturalHeight` trực tiếp khi `ThumbImage` nạp ảnh cho các mục chưa có kích thước trong SQLite (như thư mục tạm hoặc thư mục mới thêm chưa quét xong metadata), giúp hàng ảnh Justified tự chỉnh đúng tỷ lệ gốc thay vì giữ hình vuông `1:1`.
- **Mở ảnh từ Explorer tạo cửa sổ xem ảnh mới thay vì ghi đè cửa sổ cũ** ([lib.rs](src-tauri/src/lib.rs), [commands/mod.rs](src-tauri/src/commands/mod.rs), [ViewerApp.tsx](src/features/viewer/ViewerApp.tsx), [default.json](src-tauri/capabilities/default.json)):
  - Cấp mã cửa sổ động `"viewer-1"`, `"viewer-2"`, ... và quyền capability `"viewer*"` để mỗi lần mở ảnh mới từ Windows File Explorer đều mở cửa sổ riêng lệch vị trí `+32px` (có tên tệp trên thanh tiêu đề) và giữ nguyên cửa sổ đang xem; vẫn gộp chung 1 cửa sổ nếu chọn nhiều ảnh mở cùng lúc (`250ms`), và tự focus lại cửa sổ cũ nếu mở lại đúng ảnh đơn đang xem sẵn.
- **Tự động cập nhật lưới ngay khi kéo tệp/thư mục ra ngoài để di chuyển (Cut / Move) sang Windows Explorer hoặc ứng dụng khác** ([win32/mod.rs](src-tauri/src/win32/mod.rs), [db/mod.rs](src-tauri/src/db/mod.rs), [commands/mod.rs](src-tauri/src/commands/mod.rs)):
  - Đọc thêm `CFSTR_PERFORMEDDROPEFFECT` (`"Performed DropEffect"`) và `CFSTR_LOGICALPERFORMEDDROPEFFECT` từ `IDataObject` sau `DoDragDrop` để bắt đúng Optimized Move từ Explorer (khi `out_effect` trả `DROPEFFECT_NONE`), đồng thời kiểm tra bất đồng bộ các đường dẫn vừa kéo trong nền (lên đến 3s) để xóa ngay mục đã rời khỏi thư mục khỏi SQLite và phát `library-updated` (áp dụng cho cả thư mục thường, ổ ảo `G:\My Drive` và thư mục tạm).

## [1.7.2] - 2026-12-17

### Improved
- **Hoàn thiện phản hồi kéo thả ảnh/tệp vào mục `Pin` ở Sidebar** ([Sidebar.tsx](src/features/sidebar/Sidebar.tsx), [GalleryView.tsx](src/features/gallery/GalleryView.tsx), [galleryStore.ts](src/stores/galleryStore.ts), [useExternalDragDrop.ts](src/hooks/useExternalDragDrop.ts)):
  - Hiển thị viền xanh highlight (`bg-blue-500/20 ring-1 ring-blue-500`) tách biệt theo từng vùng đang trỏ tới (chỉ sáng mục `Pin` khi rê lên `Pin`, không sáng trùng bên `Albums / This PC` hay lưới), tự động bung mục `Pin` sau `350ms` nếu đang gập đóng khi kéo ngang qua tiêu đề `Pin`, và không làm sáng nhầm khung `Pin` khi chỉ kéo ảnh/tệp lẻ.

## [1.7.1] - 2026-12-16

### Optimized
- **Loại bỏ hoàn toàn độ trễ khi bắt đầu kéo thả hàng trăm/ngàn ảnh (`O(N) → O(1)`)** ([win32/mod.rs](src-tauri/src/win32/mod.rs)):
  - Thay vòng lặp `ILCreateFromPathW` + `SHCreateShellItemArrayFromIDLists` trên luồng giao diện chính bằng `SHCreateDataObject(None, None, None)` nạp 1 khối `CF_HDROP` trực tiếp trong RAM, và chỉ lấy thumbnail có sẵn trong Windows cache (`SIIGBF_INCACHEONLY`) cho thẻ xem trước khi kéo.

## [1.7.0] - 2026-12-16

### Added & Fixed
- **Hỗ trợ giải nén tệp nén đặt mật khẩu & tên Unicode (`???`) cho `.rar` / `.zip` / `.7z`** ([file_ops/mod.rs](src-tauri/src/file_ops/mod.rs), [commands/mod.rs](src-tauri/src/commands/mod.rs), [tauri.ts](src/lib/tauri.ts), [galleryStore.ts](src/stores/galleryStore.ts), [ActionModals.tsx](src/features/dialogs/ActionModals.tsx), [ContextMenu.tsx](src/features/gallery/ContextMenu.tsx), [vi.ts](src/i18n/vi.ts), [en.ts](src/i18n/en.ts)):
  - Tự động ưu tiên `UnRAR.exe` / `7z.exe` / `NanaZipC.exe` / `WinRAR.exe` (và đọc qua stdin cho `tar.exe` fallback) để xử lý đúng tên tệp Unicode tiếng Trung/Nhật/Hàn/Việt và không bị lỗi `???`.
  - Khi tệp nén đặt mật khẩu, bật hộp thoại nhập mật khẩu ngay trong GalleryPC (`Extract` / hiện ẩn mật khẩu / báo nhập lại ngay khi sai mật khẩu).

### Docs
- Bổ sung bộ 4 ảnh chụp màn hình HiDPI (`2048 × 1600` px, định dạng `.webp`) vào `docs/screenshots/` và hiển thị dạng lưới 2×2 ngay đầu [README.md](README.md).
- Bổ sung nút badge và liên kết tải trực tiếp [GalleryPC trên Microsoft Store](https://apps.microsoft.com/detail/9MWL82VKLXT4) vào đầu [README.md](README.md), đưa phần **English** lên trước **Tiếng Việt**.

## [1.6.4] - 2026-12-15

### Fixed
- **Đồng bộ thứ tự duyệt Ảnh/Video theo đúng sắp xếp của Windows File Explorer khi mở qua Default App / Open With** ([win32/mod.rs](src-tauri/src/win32/mod.rs), [scanner/mod.rs](src-tauri/src/scanner/mod.rs)):
  - Khi mở 1 hoặc nhiều ảnh/video từ File Explorer, app đọc trực tiếp thứ tự hiển thị từ tab Explorer đang mở (`IShellWindows` → `IFolderView2`) cho thư mục `≤ 1.500` mục, hoặc đọc cột sắp xếp chính (`GetSortColumns`: Name / Date modified / Date created / Size / Type) cho thư mục lớn; tự động fallback về Tên A → Z (Natural Sort) nếu không có cửa sổ Explorer tương ứng.

## [1.6.3] - 2026-12-15

### Improved
- **Phóng vừa khít & chế độ rạp phim khi xem Video Fullscreen** ([LightboxModal.tsx](src/features/lightbox/LightboxModal.tsx), [LightboxVideoControls.tsx](src/features/lightbox/LightboxVideoControls.tsx)):
  - Video độ phân giải nhỏ hơn màn hình tự phóng vừa khít khung giữ nguyên tỷ lệ (`object-contain`) ở cả cửa sổ thường lẫn Fullscreen.
  - Khi bật Fullscreen lúc xem video, giao diện chuyển sang nền đen thuần, video sát mép 100%, thanh tiêu đề và thanh tua nổi overlay tự ẩn kèm con trỏ sau 2.5s không di chuột (hiện lại khi di chuột hoặc tạm dừng).
  - Phím `Esc` khi đang Fullscreen thoát Fullscreen trước khi đóng Lightbox, và **Double-click** vào video bật/tắt Fullscreen nhanh.

## [1.6.2] - 2026-12-14

### Fixed
- **Hỏi xử lý trùng tên khi kéo thả ảnh/media từ trình duyệt web** ([file_ops/mod.rs](src-tauri/src/file_ops/mod.rs), [commands/mod.rs](src-tauri/src/commands/mod.rs), [lib.rs](src-tauri/src/lib.rs), [tauri.ts](src/lib/tauri.ts), [galleryStore.ts](src/stores/galleryStore.ts), [FileConflictModal.tsx](src/features/dialogs/FileConflictModal.tsx), [useExternalDragDrop.ts](src/hooks/useExternalDragDrop.ts)):
  - Khi kéo ảnh từ trình duyệt về thư mục đã có file trùng tên, `save_bytes_to_folder` và `download_url_to_folder` tạm giữ file mới trong `%TEMP%\gallerypc_web_stage_*` (`WebSaveResult::Conflict`) thay vì âm thầm đổi thành `tên (2).ext`, hiển thị hộp thoại `FileConflictModal` (so sánh ảnh xem trước hai bên, chọn **Replace** / **Skip** / **Keep both**), và tự động dọn thư mục tạm qua `file_cleanup_staged` khi hoàn tất hoặc hủy/bỏ qua.

### Documentation
- **Cập nhật hướng dẫn chạy & tự đóng gói trong `README.md` (song ngữ VI/EN):** Đổi toàn bộ lệnh sang `npm.cmd` / `npx.cmd` tương thích Windows PowerShell, trình bày từng bước (Bước 1–4), tách riêng khung Copy cho `npx.cmd tauri build` vs `npx.cmd tauri dev`, và thêm lệnh mở thẳng thư mục xuất file `.exe` / bộ cài (`explorer.exe .\src-tauri\target\release`).

## [1.6.1] - 2026-12-13

### Fixed & Improved
- **Sửa trọn bộ 8 mục kiểm toán toàn repo (`/ponytail-audit`)** ([drop_target.rs](src-tauri/src/win32/drop_target.rs), [thumbnails/mod.rs](src-tauri/src/thumbnails/mod.rs), [watcher/mod.rs](src-tauri/src/watcher/mod.rs), [db/mod.rs](src-tauri/src/db/mod.rs), [lib.rs](src-tauri/src/lib.rs), [tauri.conf.json](src-tauri/tauri.conf.json), [Cargo.toml](src-tauri/Cargo.toml), [default.json](src-tauri/capabilities/default.json), [package.json](package.json), [useExternalDragDrop.ts](src/hooks/useExternalDragDrop.ts), [LightboxVideoControls.tsx](src/features/lightbox/LightboxVideoControls.tsx), [App.tsx](src/App.tsx), [LightboxModal.tsx](src/features/lightbox/LightboxModal.tsx)):
  - **Chống panic khi kéo HTML thẻ `<img` lỗi (`drop_target.rs`):** Dừng vòng lặp khi `tag_end >= html.len()` trước khi dịch chỉ số cắt chuỗi; bổ sung unit test chống panic.
  - **Giới hạn cache thumbnail trên đĩa & khóa chống poison (`thumbnails/mod.rs`):** Tự dọn nền khi `thumb_cache` vượt `1 GB` hoặc `20.000` file (xóa file cũ nhất trước, giữ `.cache_version`) và chuyển `.lock()`/`cvar.wait()` sang `.unwrap_or_else(|e| e.into_inner())`; bổ sung unit test `prune_disk_cache_if_needed`.
  - **Chống đói flush khi ghi lô ảnh lớn (`watcher/mod.rs`):** Ép quét cập nhật tối đa mỗi `2 giây` hoặc mỗi `2.000` sự kiện khi thư mục có luồng ghi liên tục.
  - **Tối ưu truy vấn thư mục Yêu thích (`db/mod.rs`):** Thay quét toàn bảng `media_items` trong `list_favorite_folder_nodes` bằng B-tree range scan dùng `idx_media_parent_dir_key`.
  - **Siết bảo mật & dọn 4 dependency thừa:** Gỡ bỏ `tauri-plugin-fs` và `tauri-plugin-opener` (0 chỗ gọi), bật CSP chặt trong `tauri.conf.json`, bỏ `Access-Control-Allow-Origin: *` và kiểm tra đuôi ảnh/video zero-stat trên `thumb://`.
  - **Tách gọn module UI:** Tách `useExternalDragDrop` khỏi `App.tsx` và `LightboxVideoControls` khỏi `LightboxModal.tsx`.
- **Sửa trọn bộ 6 mục từ đợt rà soát chất lượng (`/ponytail-review`)** ([file_ops/mod.rs](src-tauri/src/file_ops/mod.rs), [commands/mod.rs](src-tauri/src/commands/mod.rs), [lib.rs](src-tauri/src/lib.rs), [tauri.ts](src/lib/tauri.ts), [pathSelection.ts](src/lib/pathSelection.ts), [appStore.ts](src/stores/appStore.ts), [galleryStore.ts](src/stores/galleryStore.ts), [App.tsx](src/App.tsx), [ViewerApp.tsx](src/features/viewer/ViewerApp.tsx), [LightboxModal.tsx](src/features/lightbox/LightboxModal.tsx), [LightboxOverlays.tsx](src/features/lightbox/LightboxOverlays.tsx), [coreLogic.test.ts](tests/coreLogic.test.ts)):
  - **Giữ nguyên dấu Yêu thích (❤️) & metadata khi di chuyển file/thư mục:** Bổ sung `copy_or_move_items_with_pairs` và tự gọi `db::update_path_after_rename` trong `clipboard_paste` (`Cut`) và `file_move_or_copy` (`Move`) trước khi quét lại.
  - **Siết an toàn tải ảnh kéo-thả URL từ trình duyệt (`download_url_to_folder`):** Thêm giới hạn `--max-filesize 100 MB` và `--` trước URL cho `curl.exe`, kiểm tra magic bytes (thêm `.webm`/`.mov`), và từ chối lưu khi server trả về trang HTML/JSON lỗi thay vì tự đổi đuôi `.jpg`.
  - **Dọn code thừa & chống tăng dần `navScrollPositions`:** Gỡ lệnh/state không còn dùng (`take_launch_file`/`takeLaunchFile`, `expandedFolders`, `selectRange`, `actions.deletePermanent`, nhánh chết `quickLookIndex`), gộp `onSelectStart`/`onContextMenu` một lần ở root `App()`, và tự dọn `navScrollPositions` khi đóng tab hoặc cắt lịch sử điều hướng.
  - **Bổ sung bộ unit test frontend (`npm.cmd test` via `node --test`)** phủ `typeAhead.ts` và `pathSelection.ts` (không thêm dependency), đồng thời tách `ViewerApp` và `LightboxOverlays` để giảm kích thước `App.tsx` và `LightboxModal.tsx`.
- **Sửa lỗi ghi đè `MinVersion` trong đóng gói MSIX Microsoft Store** ([build-msix.ps1](packaging/msix/build-msix.ps1), [Package.appxmanifest](packaging/msix/Package.appxmanifest)): Khôi phục `MinVersion="10.0.19041.0"` và thêm biên khoảng trắng `(?<=\s)` vào regex đồng bộ `Version` để không đụng vào `MinVersion`.

## [1.6.0] - 2026-12-13

### Added
- **Menu chuột phải `Mở rộng tất cả` / `Thu gọn tất cả` (1 cấp con trực tiếp) & `Mở trong tab mới` trên mục `This PC` ở `Sidebar`** ([appStore.ts](src/stores/appStore.ts), [galleryStore.ts](src/stores/galleryStore.ts), [Sidebar.tsx](src/features/sidebar/Sidebar.tsx), [ContextMenu.tsx](src/features/gallery/ContextMenu.tsx), [vi.ts](src/i18n/vi.ts), [en.ts](src/i18n/en.ts)).

### Fixed & Optimized
- **Gia cố toàn diện 8 điểm an toàn dữ liệu & hiệu năng Backend/Frontend** ([file_ops/mod.rs](src-tauri/src/file_ops/mod.rs), [video_trim.rs](src-tauri/src/file_ops/video_trim.rs), [commands/mod.rs](src-tauri/src/commands/mod.rs), [win32/mod.rs](src-tauri/src/win32/mod.rs), [watcher/mod.rs](src-tauri/src/watcher/mod.rs), [appStore.ts](src/stores/appStore.ts), [galleryStore.ts](src/stores/galleryStore.ts), [VideoTrimModal.tsx](src/features/lightbox/VideoTrimModal.tsx)):
  - **Thay thế an toàn khi trùng tên (`ConflictResolution::Replace`):** Chuyển bản cũ sang bản sao lưu tạm trước khi chép/di chuyển, lỗi giữa chừng tự hoàn nguyên bản cũ thay vì mất trắng.
  - **An toàn `Save As` trùng nguồn trong Video Trim:** Tự định tuyến qua file tạm + nhả handle WebView2 + tráo tệp an toàn như `Overwrite`.
  - **Chống treo luồng IPC & lỗi Clipboard Windows:** Đưa `clipboard_paste` và quét sau `file_extract_archives` vào `spawn_blocking`; thêm retry `10 × 15ms` cho `OpenClipboard`.
  - **Chặn tên không hợp lệ chuẩn Windows & dọn rác giải nén:** Chặn tên kết thúc bằng dấu chấm (`.`) hoặc tên thiết bị cấm (`CON`, `NUL`, `AUX`, `PRN`, `COM1–9`, `LPT1–9`); tự xóa thư mục rỗng nếu `tar.exe` giải nén thất bại; đổi 2 khóa mutex trong `FolderWatcher` sang chống poison.
  - **Đồng bộ đường dẫn sau khi đổi tên thư mục (`updatePathAfterRename` & SQLite `update_path_after_rename`):** Tự cập nhật tên & đường dẫn trong `Pin`, các `Tab` đang mở, lịch sử điều hướng `navHistory`, cây `sidebarExpandedFolders`, và giữ nguyên toàn bộ dấu Yêu thích (`❤️` trong `favorites`) lẫn metadata EXIF/video của mọi tệp lồng bên trong thư mục con vừa đổi tên.
- **Tối ưu lại hoàn toàn tìm kiếm nhanh bằng bàn phím (Type-Ahead Search chuẩn Windows 11 File Explorer)** ([typeAhead.ts](src/lib/typeAhead.ts), [GalleryView.tsx](src/features/gallery/GalleryView.tsx)):
  - **Hỗ trợ nhấn giữ phím (`e.repeat`):** Giữ một chữ cái sẽ lướt liên tục đều tay qua mọi ảnh/thư mục bắt đầu bằng chữ đó (với cuộn mượt `align: "auto"`) thay vì đứng im hay ghép thành `"aa"`/`"aaa"`.
  - **Chống kẹt vòng lặp `aa ↔ ab` & theo sát Explorer `1000ms`:** Theo dõi chế độ `cycling` để bấm lặp cùng 1 chữ cái trên danh sách có `aa_01`, `ab_01`, `ac_01` luôn đi thẳng tiếp hết danh sách không quay ngược, tăng thời gian giữ bộ đệm lên `1000ms`, chặn `Space` lúc đang gõ tên nhiều từ không bật nhầm Quickpeek, và tự xóa bộ đệm khi click chuột.
- **Bổ sung hộp thoại xác nhận cho mọi thao tác xóa & sửa các phím điều hướng/chặn phím trình duyệt** ([galleryStore.ts](src/stores/galleryStore.ts), [ActionModals.tsx](src/features/dialogs/ActionModals.tsx), [App.tsx](src/App.tsx), [GalleryView.tsx](src/features/gallery/GalleryView.tsx), [Toolbar.tsx](src/features/toolbar/Toolbar.tsx), [ContextMenu.tsx](src/features/gallery/ContextMenu.tsx), [LightboxModal.tsx](src/features/lightbox/LightboxModal.tsx), [QuickLookModal.tsx](src/features/lightbox/QuickLookModal.tsx), [vi.ts](src/i18n/vi.ts), [en.ts](src/i18n/en.ts)):
  - **Cảnh báo xác nhận trước mọi thao tác Xóa & bảo vệ `This PC`:** Thống nhất hộp thoại `confirmDelete` (`z-[60]`, hỗ trợ `Enter` xác nhận cho Thùng rác/Gỡ thư mục, khóa `Enter` khi `Shift+Delete` Xóa vĩnh viễn) cho mọi đường xóa (`Delete`, `Shift+Delete`, Toolbar Delete, Context Menu, Lightbox, Quickpeek); nêu rõ tác động lên File Explorer thật, hiện đường dẫn vị trí trên máy, cảnh báo riêng khi xóa thư mục con, bỏ nút Xóa vĩnh viễn khỏi menu chuột phải (giữ `Shift+Delete` / `Shift+Click` như Windows Explorer), và tại `This PC` luôn hỏi **Gỡ khỏi GalleryPC** an toàn thay vì xóa thư mục trên ổ đĩa.
  - **Sửa lỗi nhấn `Enter` mở Thư mục con:** Truyền đủ 3 tham số vào `setActiveView("folder", matchingRoot?.id ?? null, sub.path)` để mở đúng thư mục đang chọn.
  - **Chặn triệt để phím tắt trình duyệt WebView2:** Mở rộng chặn `Ctrl+R`, `Ctrl+P`, `Ctrl+S`, `Ctrl+U`, `Ctrl+J`, `Ctrl+H`, `Ctrl +/-/0` (và `F5` ở vùng ngoài lưới chính) cùng `Ctrl+F`/`Ctrl+G`/`F3` trên cả 2 cửa sổ.
  - **Khóa phím/chuột Lightbox khi đang đổi tên (`F2`), sửa tên trực tiếp (`editingName`) hoặc mở hộp thoại Xóa (`confirmDelete`), và tự đóng bảng `F2` / Xóa / sửa tên inline / `VideoTrimModal` khi bấm nút hông Back hoặc `Alt + ←` mà không thoát Lightbox/lùi thư mục phía sau; chống kẹt chuột kéo ảnh zoom khi thả ngoài mép cửa sổ.**
  - **Giữ nguyên mục đang xem trong Lightbox/Quickpeek & vệt chọn trên lưới sau khi đổi tên file (`renamePath`), hỏi xác nhận khi bấm nút `X` gỡ thư mục gốc ở `Sidebar`, và tự tạm thu gọn thư mục con trong `This PC` khi kéo sắp xếp/thả ở Sidebar rồi tự mở lại khi thả tay.**
  - **Thêm `Home` / `End` (kèm `Shift`) trên lưới & `Alt + ↑` lên thư mục cha** chuẩn Windows 11 Explorer.
- **Sửa trọn bộ 3 lỗi tương tác bàn phím & menu chuột phải chuẩn Windows Explorer** ([galleryStore.ts](src/stores/galleryStore.ts), [GalleryView.tsx](src/features/gallery/GalleryView.tsx), [App.tsx](src/App.tsx), [ContextMenu.tsx](src/features/gallery/ContextMenu.tsx), [LightboxModal.tsx](src/features/lightbox/LightboxModal.tsx)):
  - **Chọn dải `Shift + Mũi tên` (`← → ↑ ↓`) mượt như Explorer:** Tách riêng `focusPath` khỏi `anchorPath` để điểm gốc (`anchorPath`) giữ cố định còn con trỏ chọn (`focusPath`) tiến/lùi liên tục nhiều ô hoặc nhiều hàng, tự thu hẹp/đảo chiều bỏ chọn sạch phần dư khi quay ngược mũi tên, và tự bỏ qua khối đang thu gọn (`visibleOrder`).
  - **Chặn triệt để thanh tìm kiếm `Ctrl+F` mặc định của WebView2:** Đăng ký chặn ở pha `capture` dùng chung cho cả cửa sổ chính (`main`) lẫn cửa sổ xem ảnh (`viewer`), vô hiệu hóa `Ctrl+F` / `Ctrl+G` / `F3` ở mọi màn hình/modal/Lightbox/Quickpeek, đồng thời vẫn cho `Ctrl+F` / `Ctrl+E` nhảy vào ô `Search` khi đang ở lưới thư viện chính.
  - **Sửa kẹt Context Menu khi bấm thư mục khác hoặc bấm Back:** Chuyển lắng nghe đóng menu sang pha `capture` (`pointerdown`/`mousedown`, `Esc`, `scroll`, `blur`), tự đóng menu ngay khi đổi Tab/thư mục/bấm Back (`button === 3` hoặc `Alt+←`), tự tô chọn thẻ thư mục con khi chuột phải, và áp dụng cơ chế tương tự cho menu Lightbox.
- **Đồng bộ trọn bộ 9 cải tiến hành vi chuẩn Windows 11 Explorer** ([appStore.ts](src/stores/appStore.ts), [galleryStore.ts](src/stores/galleryStore.ts), [typeAhead.ts](src/lib/typeAhead.ts), [GalleryView.tsx](src/features/gallery/GalleryView.tsx), [App.tsx](src/App.tsx), [Toolbar.tsx](src/features/toolbar/Toolbar.tsx), [ActionModals.tsx](src/features/dialogs/ActionModals.tsx), [SettingsModal.tsx](src/features/settings/SettingsModal.tsx), [QuickLookModal.tsx](src/features/lightbox/QuickLookModal.tsx)):
  - **Vị trí cuộn (`scrollTop`) riêng từng Tab & Back/Forward:** Tự cuộn về đầu khi mở thư mục mới và khôi phục đúng vị trí cũ khi chuyển Tab hoặc bấm Back/Forward.
  - **Điều hướng 4 phím mũi tên (`← → ↑ ↓` & `Shift + Mũi tên`):** Di chuyển & chọn dải mượt trên lưới qua cả 3 khối `Zips → Subfolders → Contents`, kèm tự cuộn lưới theo khi lướt trong Quickpeek.
  - **`F2`, `Esc`, `Ctrl+F`/`Ctrl+E`, `Ctrl+A`, Quickpeek & Modal Guards:** `F2` đổi tên được cả thư mục con và tự bôi đen phần tên trước dấu chấm; `Esc` đóng được toàn bộ modal (`ActionModals`, `Settings`); `Ctrl+F`/`Ctrl+E` nhảy vào ô `Search` và `Esc` xóa chữ + thoát focus ngay; chặn phím tắt xuyên xuống lưới và chặn nút hông chuột Back khi đang mở Quickpeek; tách riêng vùng chọn `selectedPaths` theo từng Tab và `Ctrl+A` chọn đủ cả `Subfolders` trong thư mục thường.
- **Tách riêng ô Tìm kiếm (`searchQuery`) & Bộ lọc (Ngày / Định dạng / Dung lượng / Yêu thích) độc lập theo từng Tab** ([appStore.ts](src/stores/appStore.ts), [App.tsx](src/App.tsx)):
  - Mỗi Tab giờ lưu riêng trạng thái tìm kiếm & bộ lọc chuẩn Windows 11 Explorer (mở Tab mới sạch trắng, chuyển lại Tab cũ giữ nguyên kết quả đang tìm, `Duplicate tab` sao chép bản độc lập).
  - Tự xóa trắng ô `Search` khi điều hướng sang thư mục/mục khác hoặc Back/Forward trong cùng Tab (giữ nguyên các bộ lọc đang bật), và đồng bộ `debouncedSearch` tức thì (`0ms`) khi đổi Tab/thư mục để không bắn truy vấn thừa.
- **Đơn giản hóa pipeline thumbnail theo đúng chuẩn Windows File Explorer (`v6`: Nhanh, Mát CPU, Nét, Không Răng Cưa)** ([Cargo.toml](src-tauri/Cargo.toml), [win32/mod.rs](src-tauri/src/win32/mod.rs), [thumbnails/mod.rs](src-tauri/src/thumbnails/mod.rs), [ThumbImage.tsx](src/components/ThumbImage.tsx)):
  - Dùng thẳng Windows Shell `IShellItemImageFactory` với cờ `SIIGBF_THUMBNAILONLY | SIIGBF_RESIZETOFIT` ở cỡ `512px` (bỏ `SIIGBF_INCACHEONLY` & `SIIGBF_CROPTOSQUARE`), tận dụng bộ giải mã WIC C++/SIMD gốc của Windows và bỏ bước resize phần mềm trong Rust.
  - Giảm pool worker từ `4–8` xuống `2–4` luồng COM STA, bật `[profile.dev.package.image]` + `zune-jpeg` `opt-level = 3` để chạy `tauri dev` mát và nhanh như bản Release, nâng `v6` (q88, tự xóa sạch cache cũ).

### Changed
- **Mặc định chiều Giảm dần (lớn nhất xếp trước) khi chuyển sang sắp xếp theo `Size`** ([appStore.ts](src/stores/appStore.ts)).

## [1.5.0] - 2026-12-13

### Fixed
- **Chống mở nhiều cửa sổ GalleryPC khi chọn mở nhiều ảnh cùng lúc từ Windows Explorer (Single-Instance + 1 cửa sổ `viewer` riêng)** ([Cargo.toml](src-tauri/Cargo.toml), [tauri.conf.json](src-tauri/tauri.conf.json), [default.json](src-tauri/capabilities/default.json), [lib.rs](src-tauri/src/lib.rs), [scanner/mod.rs](src-tauri/src/scanner/mod.rs), [commands/mod.rs](src-tauri/src/commands/mod.rs), [tauri.ts](src/lib/tauri.ts), [galleryStore.ts](src/stores/galleryStore.ts), [App.tsx](src/App.tsx)):
  - Tích hợp `tauri-plugin-single-instance` để giữ 1 tiến trình duy nhất, tách biệt cửa sổ thư viện chính (`main`) với tối đa **1 cửa sổ xem ảnh riêng (`viewer`)** không đè lên `main` nếu `main` đang mở.
  - Bổ sung bộ gom đợt `250ms`: chọn ≥ 2 ảnh cùng lúc trong Explorer chỉ duyệt đúng nhóm ảnh vừa chọn trong 1 cửa sổ `viewer`; mở 1 ảnh lẻ vẫn duyệt toàn bộ ảnh cùng thư mục; mở ảnh mới sau đó tự thay thế và đưa `viewer` lên trên cùng; đóng `viewer` không làm tắt cửa sổ `main`.

### Added
- **Tìm nhanh bằng bàn phím (Type-Ahead Search chuẩn Windows Explorer) trên lưới ảnh/thư mục** ([typeAhead.ts](src/lib/typeAhead.ts), [GalleryView.tsx](src/features/gallery/GalleryView.tsx), [App.tsx](src/App.tsx)):
  - Gõ trực tiếp `a, b, c...` hoặc nhiều ký tự (`img`, `da lat`, bộ đệm `650ms`, hỗ trợ `Backspace`) để nhảy chọn và cuộn mượt giữa khung nhìn tới đúng mục khớp theo thứ tự các khối đang mở (`Zips → Subfolders → Contents`, bỏ qua khối đang thu gọn).
  - Hỗ trợ chuẩn hóa bỏ dấu tiếng Việt (`Ảnh` → `anh`, `Đà Lạt` → `da lat`), bấm lặp cùng 1 chữ cái để quay vòng không bị kẹt kể cả sau khi dừng, tự chuyển ngay khi đổi chữ cái không khớp chuỗi cũ, im lặng chuẩn Explorer và hỗ trợ nhấn `Enter` mở thẳng ảnh/thư mục con/tệp nén vừa nhảy tới.
- **Tính năng Cắt Video đơn giản (`VideoTrimModal`) kiểu Windows 11 Photos ngay trong Lightbox & đồng bộ tua `±0.1s` (`Shift ±1s`)** ([Cargo.toml](src-tauri/Cargo.toml), [video_trim.rs](src-tauri/src/file_ops/video_trim.rs), [commands/mod.rs](src-tauri/src/commands/mod.rs), [lib.rs](src-tauri/src/lib.rs), [tauri.ts](src/lib/tauri.ts), [VideoTrimModal.tsx](src/features/lightbox/VideoTrimModal.tsx), [LightboxModal.tsx](src/features/lightbox/LightboxModal.tsx), [vi.ts](src/i18n/vi.ts), [en.ts](src/i18n/en.ts)):
  - Dùng Windows 11 Native Media Engine (`WinRT MediaComposition`, `MediaTrimmingPreference::Precise`, 0 MB cài thêm) kèm tự fallback `ffmpeg` nếu có trong `PATH` cho `.mkv`/`.webm`, phát tiến độ `%` theo thời gian thực.
  - Nút cái kéo (`✂`) trên thanh trên Lightbox (chỉ hiện với video) và mục `Trim` trong menu `⋮`; hỗ trợ 3 chế độ lưu **Lưu thành bản sao (`_trim.mp4`)**, **Lưu thành... (Save As)** và **Ghi đè video gốc (an toàn qua file tạm)**, lưu xong mở ngay video vừa cắt.
  - Đồng bộ bước tua phím mũi tên `←`/`→` sang **`±0.1s`** (giữ `Shift` = `±1s`) cho cả Lightbox lẫn chế độ Trim.
- **Cấu hình đóng gói Microsoft Store MSIX & Chính sách quyền riêng tư** ([Package.appxmanifest](packaging/msix/Package.appxmanifest), [build-msix.ps1](packaging/msix/build-msix.ps1), [PRIVACY.md](PRIVACY.md), [.gitignore](.gitignore)): Bổ sung manifest chuẩn Store (`TrueSight13.GalleryPC`, `runFullTrust`, khai báo `FileTypeAssociation` cho ảnh/video), bộ 56 icon Store tự sinh bằng `winapp`, và script tự động đóng gói file `.msix` không ký (`--no-sign`) cho Microsoft Partner Center.
- **Bổ sung & tinh gọn tài liệu dự án (`README.md` song ngữ Việt/Anh tập trung 6 nhóm tính năng cốt lõi), giấy phép MIT (`LICENSE`) và hoàn thiện cấu hình dự án.**

### Changed
- **Đồng bộ tên gọi tính năng xem nhanh bằng phím `Space` sang `Quickpeek`** ([README.md](README.md), [CONTEXT.md](CONTEXT.md), [vi.ts](src/i18n/vi.ts), [en.ts](src/i18n/en.ts)).
- **Cập nhật bộ icon/logo nền trong suốt mới từ `Logo/GalleryPC_icon_transparent.png`** (`src-tauri/icons/*`).

## [1.4.0] - 2026-12-12

### Added
- **Tự động nhảy Tab (Spring-loaded Tab) khi kéo thả tài liệu rê lên tab khác & hỗ trợ thả trực tiếp sang tab đích** ([App.tsx](src/App.tsx), [TabBar.tsx](src/features/toolbar/TabBar.tsx), [galleryStore.ts](src/stores/galleryStore.ts)):
  - Khi đang kéo ảnh/video/zip/thư mục (từ trong app hoặc từ File Explorer) rê lên tab khác, tab đích sáng viền xanh và sau **350ms** GalleryView tự động chuyển sang tab đó để thả thẳng vào lưới hoặc thư mục con bên trong (cũng hỗ trợ thả trực tiếp lên chính thẻ tab).
- **Công tắc toàn cục "Nhóm theo ngày (`Group by date`)" trong menu `⋮`** ([appStore.ts](src/stores/appStore.ts), [Toolbar.tsx](src/features/toolbar/Toolbar.tsx), [GalleryView.tsx](src/features/gallery/GalleryView.tsx)):
  - Đặt ngay dưới `Show filenames under thumbnails`, mặc định bật; tắt 1 lần áp dụng chung cho toàn bộ thư mục/tab (xem lưới liền mạch không tiêu đề ngày và tự ẩn cụm `Day | Month | Year`), không bị tự bật lại khi chuyển thư mục hay đổi kiểu sắp xếp.
- **Thanh Tab kiểu Windows 11 Explorer (`Open in new tab`), Menu chuột phải trên Tab & `Copy as path` (`Ctrl+Shift+C`)** ([TabBar.tsx](src/features/toolbar/TabBar.tsx), [appStore.ts](src/stores/appStore.ts), [ContextMenu.tsx](src/features/gallery/ContextMenu.tsx), [Sidebar.tsx](src/features/sidebar/Sidebar.tsx), [GalleryView.tsx](src/features/gallery/GalleryView.tsx), [App.tsx](src/App.tsx)):
  - Chuột phải hoặc **nhấn chuột giữa (middle-click)** lên bất kỳ thư mục nào (lưới / Sidebar / Pin) để mở trong tab mới; hỗ trợ `Ctrl+T` (tab mới), `Ctrl+W` / chuột giữa tab (đóng tab), `Ctrl+Tab` / `Ctrl+Shift+Tab` (chuyển tab), mỗi tab có lịch sử Back/Forward và trạng thái thư mục tạm riêng biệt.
  - Chuột phải trên từng tab mở menu chuẩn Windows 11 Explorer gồm **Close tab (`Ctrl+W`)**, **Close other tabs**, **Close tabs to the right** và **Duplicate tab** (nhân đôi ngay bên phải tab gốc, không tự tắt app khi đóng tab cuối).
  - Thêm **Sao chép đường dẫn (`Copy as path` / `Ctrl+Shift+C`)** vào menu chuột phải cho ảnh/video, tệp nén, thư mục con, Sidebar và Breadcrumb.
- **Hộp thoại hỏi lựa chọn khi kéo thả thư mục từ Explorer vào App (`FolderDropChoiceModal`)** ([FolderDropChoiceModal.tsx](src/features/dialogs/FolderDropChoiceModal.tsx), [AddFolderModal.tsx](src/features/dialogs/AddFolderModal.tsx), [App.tsx](src/App.tsx)):
  - Khi kéo thả thư mục từ File Explorer vào app, hiển thị hộp thoại cho chọn: **Thêm vào nơi đang đứng** (`This PC` hoặc di chuyển/sao chép vào thư mục con) hoặc **Mở thư mục tạm thời (Tab mới)** không lưu vào SQLite.
- **Hộp thoại xử lý trùng tên file khi Copy / Move / Paste / Kéo thả (`FileConflictModal`)** ([file_ops/mod.rs](src-tauri/src/file_ops/mod.rs), [commands/mod.rs](src-tauri/src/commands/mod.rs), [FileConflictModal.tsx](src/features/dialogs/FileConflictModal.tsx), [galleryStore.ts](src/stores/galleryStore.ts)):
  - So sánh trực quan từng file trùng kèm ảnh thu nhỏ, dung lượng & ngày sửa 2 bên (Nguồn vs Đích) với 3 nút **Ghi đè (`Replace`)**, **Bỏ qua (`Skip`)**, **Giữ cả hai (`tên (2).ext`)** và checkbox **Áp dụng cho tất cả**.
- **Hiệu ứng thẻ ảnh xếp chồng nổi & badge số lượng khi kéo thả kiểu Windows Explorer** ([win32/mod.rs](src-tauri/src/win32/mod.rs), [win32/drop_target.rs](src-tauri/src/win32/drop_target.rs)):
  - Gắn `IDragSourceHelper::InitializeFromBitmap` tạo thẻ bo góc xếp chồng tối đa 3 thumbnail + badge xanh `#0072DE` đếm số lượng (ví dụ `3`), đồng thời chuyển tiếp `IDropTargetHelper` trong `UnifiedDropTarget` để thẻ nổi hiện xuyên suốt cả trong GalleryPC lẫn khi kéo ra/vào Explorer.
- **Quick Look xem nhanh trong app bằng phím `Space`** ([QuickLookModal.tsx](src/features/lightbox/QuickLookModal.tsx), [galleryStore.ts](src/stores/galleryStore.ts), [App.tsx](src/App.tsx)):
  - Cửa sổ nổi gọn giữa màn hình hỗ trợ ảnh/video, lướt nhanh bằng `←`/`→` (đồng bộ vùng chọn trên lưới), `Enter` chuyển sang Lightbox đầy đủ, `Delete` xóa vào Thùng rác, `Space`/`Esc`/click nền để đóng.
- **Tăng / giảm âm lượng cho trình phát video trong Lightbox** ([LightboxModal.tsx](src/features/lightbox/LightboxModal.tsx), [appStore.ts](src/stores/appStore.ts)):
  - Thêm thanh kéo âm lượng cạnh nút loa (`VolumeX`/`Volume1`/`Volume2`), lưu bền vững `videoVolume`/`videoMuted`, hỗ trợ phím `↑`/`↓` (`±5%`), `M` (tắt/bật tiếng) và lăn chuột trên video kèm pill `%` tự ẩn.

### Fixed & Optimized
- **Sửa triệt để kéo thả Move/Copy từ GalleryPC ra Windows Explorer cho đủ Ảnh, Video, Tệp nén (`.zip`) và Thư mục con** ([nativeFileDrag.ts](src/lib/nativeFileDrag.ts), [GalleryView.tsx](src/features/gallery/GalleryView.tsx), [App.tsx](src/App.tsx), [Sidebar.tsx](src/features/sidebar/Sidebar.tsx), [galleryStore.ts](src/stores/galleryStore.ts)): Chuyển từ HTML5 `onDragStart` (bị WebView2 chặn khi bật `user-select: none` / `-webkit-user-drag: none`) sang **Pointer Events (`≥ 6px`) → Win32 `DoDragDrop`** cho mọi mục trên lưới (ảnh, video, `.zip`, thư mục con) kèm nhận diện thả thư mục vào vùng `Pin` trên Sidebar.
- **Tay cầm kéo 2 gạch (`=`) & đổi vị trí trực tiếp (Live-swap 60fps, bỏ đường kẻ xanh) cho `This PC` & `Pin` trên Sidebar** ([Sidebar.tsx](src/features/sidebar/Sidebar.tsx), [galleryStore.ts](src/stores/galleryStore.ts), [appStore.ts](src/stores/appStore.ts), [folderDrag.ts](src/lib/folderDrag.ts)): Thêm tay cầm `=` hiện khi hover ở mép trái cố định của từng thư mục trong `This PC` và `Pin`, kéo lên/xuống để tráo chỗ trực tiếp mượt 60fps (chỉ ghi SQLite 1 lần khi thả chuột) và bỏ hẳn vạch kẻ xanh.
- **Tắt menu chuột phải mặc định của trình duyệt WebView2 (`Back / Refresh / Save as / Print / Inspect`) trên toàn app** ([App.tsx](src/App.tsx)): Chặn `contextmenu` mặc định ngoài các ô nhập chữ (`input`, `textarea`, `contenteditable`), giữ nguyên toàn bộ menu chuột phải riêng của app và Copy/Paste trong ô tìm kiếm/đổi tên.
- **Sửa triệt để lỗi mất vùng chọn khi bấm kéo thanh cuộn (scrollbar) để `Shift`-select & hỗ trợ cộng dồn vùng chọn `Ctrl + Shift + Click` / `Ctrl + Marquee`** ([GalleryView.tsx](src/features/gallery/GalleryView.tsx), [galleryStore.ts](src/stores/galleryStore.ts)): Loại trừ vùng thanh cuộn dọc/ngang (`clientWidth` / `clientHeight`) và các nút tiêu đề nhóm khỏi `onMouseDown` marquee để kéo thanh cuộn không bao giờ xóa lựa chọn đầu hay mốc `anchorPath`, đồng thời giữ/cộng dồn vùng chọn khi dùng `Ctrl + Shift + Click` hoặc kéo quét kèm `Ctrl`/`Shift`.
- **Nâng cấp độ nét Thumbnail Preview lên chuẩn `v3` (`480×480` Crop-to-Square, JPEG `85`, chống Windows trả bản cache mờ)** ([win32/mod.rs](src-tauri/src/win32/mod.rs), [thumbnails/mod.rs](src-tauri/src/thumbnails/mod.rs)):
  - Nâng kích thước thumbnail từ `280px` lên **`480×480`** (JPEG quality `85`, RAM LRU `64 MB`) và cắt vuông thông minh (`SIIGBF_CROPTOSQUARE` + `FilterType::CatmullRom`) để ảnh dọc `9:16` / panorama và chế độ 3–4 cột luôn sắc nét.
  - Từ chối bitmap cache quá nhỏ (`< 360px`) từ Windows Shell (`SIIGBF_INCACHEONLY`) để tự render lại đúng cỡ nét, đồng thời thu gọn ảnh vượt trần từ `SIIGBF_BIGGERSIZEOK`.
  - Tự động dọn sạch cache `v2` cũ một lần khi nâng lên `v3` qua tệp đánh dấu `.cache_version`.
- **Mặc định bật "Show filenames under thumbnails", mở rộng giới hạn `Ctrl + lăn chuột` lên `3..12` cột & đổi 4 nút mật độ nhanh sang `12 / 8 / 4 / 3`** ([appStore.ts](src/stores/appStore.ts), [GalleryView.tsx](src/features/gallery/GalleryView.tsx), [Toolbar.tsx](src/features/toolbar/Toolbar.tsx)): Đặt `showFilenames: true` làm mặc định (store `v8`, vẫn bật/tắt tự do trong menu `⋮`), nâng giới hạn thu phóng cột bằng `Ctrl + lăn chuột` từ `3..8` lên `3..12` cột và cập nhật 4 nút bấm nhanh trên Toolbar sang `12 / 8 / 4 / 3` cột.
- **Kéo thả đổi thứ tự Tab trực tiếp (Live-reorder) trên `TabBar`, chia đều chiều rộng tab (`max 180px`, tự co đều xuống `min 64px` chuẩn Chrome/Explorer), luôn hiện nút `×` trên mọi tab, đồng bộ giao diện thẻ lựa chọn cho nút `(+)` & `Folder+` (`AddFolderModal`) và gỡ nút thừa "Group by date" trong menu `⋮`** ([TabBar.tsx](src/features/toolbar/TabBar.tsx), [AddFolderModal.tsx](src/features/dialogs/AddFolderModal.tsx), [GalleryView.tsx](src/features/gallery/GalleryView.tsx), [appStore.ts](src/stores/appStore.ts), [Toolbar.tsx](src/features/toolbar/Toolbar.tsx)).

## [1.3.0] - 2026-12-10

### Added
- **Popup Thêm thư mục (`AddFolderModal`) với 2 chế độ: Thêm vào `This PC` theo danh sách chờ & Kéo thả Xem thư mục tạm thời** ([AddFolderModal.tsx](src/features/dialogs/AddFolderModal.tsx), [db/mod.rs](src-tauri/src/db/mod.rs), [lib.rs](src-tauri/src/lib.rs), [commands/mod.rs](src-tauri/src/commands/mod.rs), [tauri.ts](src/lib/tauri.ts), [galleryStore.ts](src/stores/galleryStore.ts), [App.tsx](src/App.tsx), [Toolbar.tsx](src/features/toolbar/Toolbar.tsx), [GalleryView.tsx](src/features/gallery/GalleryView.tsx)):
  - **Tab `Thêm vào This PC`:** Cho phép bấm chọn thư mục nhiều lần (hoặc kéo thả từ Explorer) vào danh sách chờ (`stagedAddFolders`), gỡ từng mục bằng nút `×`, chỉ thêm vào `This PC` sau khi bấm **Xác nhận thêm**.
  - **Tab `Thư mục tạm thời`:** Kéo thả trực tiếp thư mục từ File Explorer vào popup để mở xem nhanh ảnh/video, thư mục con kèm cover và tệp nén qua `query_temp_folder` mà **không thêm vào `watched_folders` hay ghi SQLite** (Toolbar hiện nhãn `Tạm thời` cùng nút `+ Thêm vào This PC`).

### Fixed & Optimized
- **Chặn bôi đen chữ (Text Selection) kiểu trang web trên toàn giao diện app** ([index.css](src/index.css), [App.tsx](src/App.tsx), [LightboxModal.tsx](src/features/lightbox/LightboxModal.tsx), [SettingsModal.tsx](src/features/settings/SettingsModal.tsx)): Áp dụng `user-select: none` toàn cục, `-webkit-user-drag: none` cho ảnh, và chặn `selectstart` ngoài `input`/`textarea`/`.select-text`, giữ nguyên khả năng bôi đen sao chép ở ô `Search`, đổi tên và vùng đường dẫn `.select-text`.

## [1.2.0] - 2026-12-10

### Added
- **Mục `Pin` (Ghim truy cập nhanh kiểu Explorer) ngay dưới `Albums` & sắp xếp lại Sidebar `Pictures → Videos → Albums → Pin → Favorites`** ([Sidebar.tsx](src/features/sidebar/Sidebar.tsx), [appStore.ts](src/stores/appStore.ts), [GalleryView.tsx](src/features/gallery/GalleryView.tsx), [ContextMenu.tsx](src/features/gallery/ContextMenu.tsx)): Cho phép kéo thả bất kỳ thư mục nào (từ lưới hoặc cây Sidebar) vào vùng `Pin`, kéo thả sắp xếp lại trong `Pin`, bỏ ghim nhanh bằng nút `×` hoặc chuột phải.
- **Menu chuột phải `Gỡ khỏi danh sách` cho thư mục gốc trên lưới `This PC` & `Mở rộng / Thu gọn` cho thư mục mẹ trên Sidebar** ([Sidebar.tsx](src/features/sidebar/Sidebar.tsx), [ContextMenu.tsx](src/features/gallery/ContextMenu.tsx)).
- **Kéo thả ảnh trực tiếp từ trình duyệt (Chrome/Edge) & kéo từ Explorer chuẩn Windows qua Win32 OLE `IDropTarget` hợp nhất** ([drop_target.rs](src-tauri/src/win32/drop_target.rs), [lib.rs](src-tauri/src/lib.rs), [tauri.conf.json](src-tauri/tauri.conf.json), [file_ops/mod.rs](src-tauri/src/file_ops/mod.rs), [commands/mod.rs](src-tauri/src/commands/mod.rs), [App.tsx](src/App.tsx)): Thay `FileDropController` mặc định của Tauri (chỉ nhận `CF_HDROP` và chặn drop từ trình duyệt) bằng `UnifiedDropTarget` thuần Win32 hỗ trợ đồng thời cả file/thư mục Explorer (`CF_HDROP` + đọc trực tiếp `MK_CONTROL`/`MK_SHIFT` từ OLE: cùng ổ = Move, khác ổ = Copy) lẫn ảnh kéo từ trình duyệt (`HTML Format` `<img src>`, `UniformResourceLocatorW`, `CF_UNICODETEXT`, `data:image/...base64`).
- **Sắp xếp tự do (`Freeform`) bằng kéo thả cho các thư mục nguồn trong `This PC` & đồng bộ ngay với thanh bên (Sidebar)** ([db/mod.rs](src-tauri/src/db/mod.rs), [commands/mod.rs](src-tauri/src/commands/mod.rs), [lib.rs](src-tauri/src/lib.rs), [tauri.ts](src/lib/tauri.ts), [appStore.ts](src/stores/appStore.ts), [galleryStore.ts](src/stores/galleryStore.ts), [Toolbar.tsx](src/features/toolbar/Toolbar.tsx), [GalleryView.tsx](src/features/gallery/GalleryView.tsx), [Sidebar.tsx](src/features/sidebar/Sidebar.tsx), [vi.ts](src/i18n/vi.ts), [en.ts](src/i18n/en.ts)):
  - Schema v4 bổ sung cột `sort_order` trên `watched_folders` + lệnh `reorder_watched_folders` lưu thứ tự vĩnh viễn trong SQLite.
  - Cho phép kéo thả đổi vị trí các thư mục nguồn ở **cả lưới `This PC` lẫn thanh bên `Sidebar`** (tự động chuyển kiểu sắp xếp của `This PC` sang `Freeform` và đồng bộ tức thì hai bên).

### Removed
- **Gỡ bỏ tính năng "Hide from list / Ẩn khỏi danh sách" (`excluded_folders`) cho thư mục con** ([Sidebar.tsx](src/features/sidebar/Sidebar.tsx), [ContextMenu.tsx](src/features/gallery/ContextMenu.tsx), [SettingsModal.tsx](src/features/settings/SettingsModal.tsx), [galleryStore.ts](src/stores/galleryStore.ts), [tauri.ts](src/lib/tauri.ts), [commands/mod.rs](src-tauri/src/commands/mod.rs), [db/mod.rs](src-tauri/src/db/mod.rs), [scanner/mod.rs](src-tauri/src/scanner/mod.rs)): Xóa nút `×` trên thư mục con ở Sidebar (giữ hiển thị số lượng mục khi rê chuột), xóa mục *Hide from list* trong menu chuột phải, xóa mục *Hidden Subfolders* trong Cài đặt, và gỡ các lệnh/bộ lọc `excluded_folders` ở backend (vẫn giữ nguyên nút `Remove from list` cho các thư mục gốc trong `This PC`).

### Fixed & Optimized
- **Lưu toàn bộ cấu hình thanh bên (Sidebar) qua các lần mở lại app** ([appStore.ts](src/stores/appStore.ts), [galleryStore.ts](src/stores/galleryStore.ts), [Sidebar.tsx](src/features/sidebar/Sidebar.tsx)): Persist trạng thái đóng/mở của `Albums`, `This PC`, `Pin` và từng nhánh thư mục đã mở rộng (`sidebarExpandedFolders`, store `v7`), tự động nạp lại cây con khi khởi động.
- **Mặc định chiều Tăng dần (`Ascending` / A → Z) khi chuyển sang sắp xếp theo Tên (`Name`)** ([appStore.ts](src/stores/appStore.ts)).
- **Sửa triệt để kéo thả sắp xếp thư mục (`This PC` trên Sidebar) & kéo thư mục vào/sắp xếp trong `Pin` trên Tauri v2 WebView2** ([folderDrag.ts](src/lib/folderDrag.ts), [galleryStore.ts](src/stores/galleryStore.ts), [appStore.ts](src/stores/appStore.ts), [GalleryView.tsx](src/features/gallery/GalleryView.tsx), [Sidebar.tsx](src/features/sidebar/Sidebar.tsx), [App.tsx](src/App.tsx)): Thay thế HTML5 `draggable` (bị native Win32 `IDropTarget` của Tauri v2 nuốt sự kiện `dragover`/`drop` trong WebView2) bằng bộ điều khiển **Pointer Events** (`pointerdown`/`pointermove`/`pointerup` + `document.elementsFromPoint`) kèm nhãn nổi (`<FolderDragGhost />`) theo con trỏ chuột và vạch kẻ ngang căn giữa (`2/3` chiều rộng, không dấu chấm) chỉ vị trí chèn ở Sidebar (`This PC` & `Pin`); tắt kéo sắp xếp trên lưới chính `This PC` (chỉ kéo ở Sidebar và tự đồng bộ sang lưới chính).
- **Mở app mặc định ở `This PC`, click vùng trống để bỏ chọn, Backward (`Alt+←` / nút chuột Back) đóng Lightbox & đồng bộ động số version cạnh `Settings`** ([appStore.ts](src/stores/appStore.ts), [GalleryView.tsx](src/features/gallery/GalleryView.tsx), [LightboxModal.tsx](src/features/lightbox/LightboxModal.tsx), [Sidebar.tsx](src/features/sidebar/Sidebar.tsx)).
- **Sửa lỗi giật / ghosting hàng thư mục con (Subfolders) ở chế độ 4 cột** ([GalleryView.tsx](src/features/gallery/GalleryView.tsx)): Sửa lỗi trừ 2 lần padding ngang (`px-5` 40px) với `ResizeObserver.contentRect.width`, dùng `Math.ceil` cho chiều cao hàng ảo, và đổi `overflow-y-auto` sang `overflow-y-scroll` (rãnh 6px trong suốt) để triệt tiêu vòng lặp bật/tắt thanh cuộn làm co giãn ô lưới liên tục.
- **Tối ưu mở & tương tác thư mục lớn (bỏ 50k–100k+ syscall NTFS & dùng đúng SQLite index)** ([db/mod.rs](src-tauri/src/db/mod.rs), [App.tsx](src/App.tsx), [Toolbar.tsx](src/features/toolbar/Toolbar.tsx), [Sidebar.tsx](src/features/sidebar/Sidebar.tsx), [format.ts](src/lib/format.ts)):
  - Gộp `list_folder_children` + `list_folder_archives` thành **1 lượt `read_dir` duy nhất** qua `entry.file_type()` & `entry.metadata()` (0 syscall `GetFileAttributesW` thừa trên hàng chục nghìn file ảnh), suy ra `has_children` trực tiếp từ `agg_map` nếu có thư mục cháu.
  - Đổi truy vấn con `WHERE parent_dir_key LIKE ?1` sang B-tree range scan `WHERE parent_dir_key >= ?1 AND parent_dir_key < ?2` để SQLite dùng đúng index `idx_media_parent_dir_key`.
  - Gỡ subscribe `items`/`archives`/`selectedPaths` khỏi root `<App />`, tách `<ScanProgressPill />` ra khỏi `Toolbar` + short-circuit `anyUnfavorited`, bọc `React.memo(FolderTreeNode)` cho cây Sidebar, và cache khóa ngày theo giờ trong `getDateGroupKey`.
- **Tăng tốc quét metadata nền (Pha 2) lên 10–50x cho video MP4/MOV/WebM/MKV & ảnh JPEG/PNG/WebP/HEIC** ([scanner/mod.rs](src-tauri/src/scanner/mod.rs)):
  - Viết bộ đọc header thuần Rust cho `.mp4/.mov/.m4v/.3gp` (`moov/mvhd/tkhd` + xoay 90°/270°), `.webm/.mkv` (EBML `Info/Tracks`), và `.heic/.heif` (ISOBMFF `ispe` + `irot`), bỏ qua Windows COM `IPropertyStore` chậm chạp.
  - Giảm kích thước đọc đĩa xuống 1 cluster `4 KB` cho PNG/WebP/GIF/BMP và `16 KB` cho JPEG/TIFF trong 1 lần mở file; ưu tiên xử lý video trước để badge thời lượng hiện lên ngay.
  - Mở rộng pool Phase 2 lên tối đa `8` worker và tăng lô ghi SQLite từ `200` lên `500` file/lần.
- **Tối ưu hiệu năng toàn diện cho mốc 25.000+ ảnh/video, hết đơ (Freeze) và "Not Responding"** ([commands/mod.rs](src-tauri/src/commands/mod.rs), [db/mod.rs](src-tauri/src/db/mod.rs), [scanner/mod.rs](src-tauri/src/scanner/mod.rs), [watcher/mod.rs](src-tauri/src/watcher/mod.rs), [format.ts](src/lib/format.ts), [buildVirtualRows.ts](src/features/gallery/buildVirtualRows.ts), [galleryStore.ts](src/stores/galleryStore.ts), [GalleryView.tsx](src/features/gallery/GalleryView.tsx), [App.tsx](src/App.tsx), [ThumbImage.tsx](src/components/ThumbImage.tsx)):
  - Chuyển toàn bộ các lệnh DB/FS nặng (`query_media`, `list_folder_children`, `list_watched_folders`, `toggle_favorite`, `file_*`) sang `async` + `spawn_blocking` để không bao giờ khóa Main UI Thread.
  - Ngừng phát bão sự kiện `"library-updated"` mỗi `300ms` khi quét metadata nền (chuyển sang tối đa mỗi `8s` + khi xong, giữ `"scan-progress"` mỗi `350ms`); watcher chỉ phát sự kiện khi thực sự có file thay đổi (`upserted > 0 || removed > 0`).
  - Viết lại `list_folder_children` từ `O(S × N)` thành `O(N)` 1 vòng duyệt bằng `HashMap`, tối ưu `list_favorite_folder_nodes`, tính sẵn `DateBounds` 1 lần/truy vấn, bỏ `PRAGMA journal_mode = WAL` lặp trên mỗi lượt đọc (thêm `busy_timeout = 5000`, `cache_size = -32000`, `temp_store = MEMORY`), dùng `sort_unstable_by`.
  - Cache `Intl.DateTimeFormat` ở cấp module, bỏ nhân bản mảng `itemPaths` 25k phần tử trên `contentHeader`/`groupHeader`, short-circuit `O(1)` kiểm tra Check-All khi chưa chọn gì, thêm `querySeq` hủy truy vấn cũ, gộp chống chồng chéo reload trong `App.tsx`, và chuyển `ThumbImage` sang `decoding="async"`.

## [1.1.0] - 2026-12-09

### Added
- **Nút "Đặt làm ứng dụng mặc định (Windows)" cho Ảnh & Video ngay trong Cài đặt** ([win32/mod.rs](src-tauri/src/win32/mod.rs), [commands/mod.rs](src-tauri/src/commands/mod.rs), [lib.rs](src-tauri/src/lib.rs), [tauri.conf.json](src-tauri/tauri.conf.json), [SettingsModal.tsx](src/features/settings/SettingsModal.tsx), [tauri.ts](src/lib/tauri.ts), [vi.ts](src/i18n/vi.ts), [en.ts](src/i18n/en.ts)): Tự động đăng ký `GalleryPC` vào `HKCU\Software\RegisteredApplications` (không cần quyền Admin) cho toàn bộ định dạng ảnh/video hỗ trợ, gọi `SHChangeNotify`, và mở thẳng trang *Windows Settings → Default apps → GalleryPC* kèm khai báo `bundle.fileAssociations` cho bộ cài `.exe`.

## [1.0.1] - 2026-12-09

### Added
- **Tương tác đầy đủ & Giải nén trực tiếp cho Tệp nén (`Zips`)** ([file_ops/mod.rs](src-tauri/src/file_ops/mod.rs), [db/mod.rs](src-tauri/src/db/mod.rs), [commands/mod.rs](src-tauri/src/commands/mod.rs), [GalleryView.tsx](src/features/gallery/GalleryView.tsx), [ContextMenu.tsx](src/features/gallery/ContextMenu.tsx)):
  - Hỗ trợ chọn 1 / chọn nhiều (`Ctrl+click`, marquee quét vùng, ô Check All sau `Tệp nén (Zips)`), kéo thả 2 chiều file thật, phím tắt `Ctrl+C`/`Ctrl+X`/`F2`/`Delete`, và gắn sao **Yêu thích (`♥`)** (mục `Favorites` chia đủ 3 khối `Zips → Subfolders → Contents`).
  - Hỗ trợ **Giải nén tại đây** và **Giải nén vào thư mục riêng** ngay trong app qua `tar.exe` tích hợp của Windows 11 (giữ nguyên file nén gốc, tự quét hiện ảnh/video ngay sau khi giải nén).
- **Thêm nút Home (`⌂`) về `This PC` ngay bên phải 2 nút Back / Forward (`← →`)** ([Toolbar.tsx](src/features/toolbar/Toolbar.tsx)).
- **Menu chuột phải `Mở trong File Explorer` trên các chặng thư mục của thanh địa chỉ (Breadcrumb)** ([Toolbar.tsx](src/features/toolbar/Toolbar.tsx)).
- **Gỡ tạm System-Wide QuickLook & bỏ thanh kéo ngày tháng `DateScrubber`** bên mép phải lưới ảnh để giao diện thoáng và ứng dụng gọn nhẹ tối đa.
- **Tên file có thể bấm sửa/copy trực tiếp trên thanh trên Lightbox** ([LightboxModal.tsx](src/features/lightbox/LightboxModal.tsx)): Hiển thị bố cục `(Date, Time) | (tên_file.ext - resolution - size)`, tự rút gọn `...` khi dài, bấm vào tên file để sao chép hoặc đổi tên file thật tại chỗ.
- **Đồng bộ Light / Dark mode cho thanh tiêu đề Windows 11 (Title Bar)** ([App.tsx](src/App.tsx), [default.json](src-tauri/capabilities/default.json)): Tự động gọi `getCurrentWindow().setTheme(theme)` mỗi khi đổi chủ đề.
- **Hỗ trợ mở ảnh/video lẻ qua `Open With` / tham số CLI (thử nghiệm làm ứng dụng xem mặc định)** ([lib.rs](src-tauri/src/lib.rs), [scanner/mod.rs](src-tauri/src/scanner/mod.rs), [commands/mod.rs](src-tauri/src/commands/mod.rs), [galleryStore.ts](src/stores/galleryStore.ts), [App.tsx](src/App.tsx)): Mở thẳng Lightbox vào file được chọn kèm duyệt ảnh/video cùng thư mục mà không thêm vào `watched_folders`.
- **Nâng cấp tua video mượt 60fps, hết tiếng rè & tua `±0.25s` bằng phím mũi tên khi focus video** ([LightboxModal.tsx](src/features/lightbox/LightboxModal.tsx)): Tạm dừng & tắt tiếng khi kéo thanh thời gian (`step="any"` + hàng đợi seek chống nghẽn decoder + `fastSeek`), bấm vào video/thanh điều khiển để dùng `← / →` tua `±0.25s` (bấm ra nền ngoài tự quay lại chuyển ảnh/video trước-sau).
- **Hiển thị độ phân giải & dung lượng cạnh ngày giờ + nút Toàn màn hình (Full screen) trong Lightbox** ([LightboxModal.tsx](src/features/lightbox/LightboxModal.tsx), [default.json](src-tauri/capabilities/default.json)): Hiện rõ định dạng, độ phân giải (`W × H`), dung lượng ngay cạnh ngày giờ ở thanh trên Lightbox; thêm nút Toàn màn hình (`F11`) nằm giữa nút Xoay (`Rotate`) và nút `⋮` (`More options`).
- **Điều hướng Back / Forward kiểu Windows Explorer** ([appStore.ts](src/stores/appStore.ts), [Toolbar.tsx](src/features/toolbar/Toolbar.tsx), [App.tsx](src/App.tsx)): Thêm cặp nút `← / →` cạnh thanh địa chỉ, phím tắt `Alt+←` / `Alt+→`, và hỗ trợ 2 nút hông chuột (Mouse Back/Forward), tự khôi phục cấu hình sort riêng của từng thư mục.
- **Nút tròn nổi `(+)` mờ ở góc dưới phải** ([GalleryView.tsx](src/features/gallery/GalleryView.tsx)): Mặc định mờ dịu (`opacity-35`) khi không tương tác và rõ 100% khi rê chuột; hỗ trợ thêm file trực tiếp vào thư mục đang mở, tạo thư mục con mới, hoặc thêm thư mục nguồn.
- **Phân loại `Zips` & Dropdown thu gọn/mở rộng cho `Zips → Subfolders → Contents`** ([db/mod.rs](src-tauri/src/db/mod.rs), [buildVirtualRows.ts](src/features/gallery/buildVirtualRows.ts), [GalleryView.tsx](src/features/gallery/GalleryView.tsx), [ContextMenu.tsx](src/features/gallery/ContextMenu.tsx)): Tự động phân loại các file nén (`.zip`, `.rar`, `.7z`, `.tar`, `.gz`, ...) đặt trên cùng theo thứ tự `Zips → Subfolders → Contents`, có nút mũi tên thu gọn/mở rộng từng khối, double-click mở app mặc định và đầy đủ menu chuột phải.
- **Menu chuột phải cho Album / Thư mục ở Sidebar (`Mở trong File Explorer`)** ([galleryStore.ts](src/stores/galleryStore.ts), [Sidebar.tsx](src/features/sidebar/Sidebar.tsx), [ContextMenu.tsx](src/features/gallery/ContextMenu.tsx)): Chuột phải vào thư mục nguồn hoặc thư mục con trên thanh bên để mở thẳng thư mục trong Windows File Explorer, dán file, tạo thư mục con, xem Properties hoặc gỡ khỏi danh sách.
- **Tiêu đề mục `Contents (N)` / `Nội dung (N)` kèm ô Check All** ([buildVirtualRows.ts](src/features/gallery/buildVirtualRows.ts), [GalleryView.tsx](src/features/gallery/GalleryView.tsx), [en.ts](src/i18n/en.ts), [vi.ts](src/i18n/vi.ts)): Tách bạch rõ phần nội dung ảnh/video bên dưới `Subfolders (N)` kèm checkbox chọn/bỏ chọn toàn bộ mục.
- **Yêu thích (Favorite) cho thư mục & chia `Subfolders` / `Contents` trong Favorites** ([db/mod.rs](src-tauri/src/db/mod.rs), [GalleryView.tsx](src/features/gallery/GalleryView.tsx), [ContextMenu.tsx](src/features/gallery/ContextMenu.tsx), [galleryStore.ts](src/stores/galleryStore.ts)): Cho phép gắn sao trái tim trực tiếp trên thẻ thư mục hoặc từ menu chuột phải; mục `Favorites` tự động hiển thị khối `Subfolders (X)` ở trên và `Contents (Y)` ở dưới.
- **Lưu riêng cách sort & nhóm theo ngày cho từng thư mục/view** ([appStore.ts](src/stores/appStore.ts)): Persist `folderSortPrefs` (v4) vào `localStorage` để mỗi thư mục và mỗi mục xem (`This PC`, `Pictures`, `Video`, `Favorites`) nhớ riêng kiểu sắp xếp, chiều tăng/giảm và mức nhóm Ngày/Tháng/Năm.
- **Kéo thả file thật 2 chiều chuẩn Windows (Drag-Move & Drag-Copy)** ([win32/mod.rs](src-tauri/src/win32/mod.rs), [commands/mod.rs](src-tauri/src/commands/mod.rs), [GalleryView.tsx](src/features/gallery/GalleryView.tsx), [Sidebar.tsx](src/features/sidebar/Sidebar.tsx), [App.tsx](src/App.tsx)):
  - Bổ sung Win32 Native OLE `win_start_file_drag` (`SHCreateShellItemArrayFromIDLists` + `IShellItemArray::BindToHandler(BHID_DataObject)` + `DoDragDrop`) cho phép kéo 1 hoặc nhiều ảnh/video từ app ra trực tiếp File Explorer / Desktop / thư mục bất kỳ ngoài PC (Move cùng ổ, Copy khác ổ, hoặc giữ `Ctrl`/`Shift`).
  - Hỗ trợ kéo thả ảnh trực tiếp vào thẻ Subfolder ngay trong lưới ảnh cũng như thư mục ở Sidebar (Move mặc định, giữ `Ctrl` để Copy file thật trên đĩa).
  - Hỗ trợ kéo file ảnh/video từ File Explorer thả vào thư mục đang mở hoặc thẻ thư mục trên app để Copy (`Shift` = Move) trực tiếp vào ổ đĩa PC.

- **Ô Check All cạnh tiêu đề nhóm thời gian** ([buildVirtualRows.ts](src/features/gallery/buildVirtualRows.ts), [galleryStore.ts](src/stores/galleryStore.ts), [GalleryView.tsx](src/features/gallery/GalleryView.tsx)): Cho phép chọn/bỏ chọn nhanh toàn bộ ảnh/video trong cụm Ngày/Tháng/Năm (hiển thị 3 trạng thái: trống, một phần, tất cả).
- **Bộ lọc `Yêu thích` (`favoritesOnly`)** ngay cạnh cụm `Ngày / Định dạng / Dung lượng` trong [Toolbar.tsx](src/features/toolbar/Toolbar.tsx) và [db/mod.rs](src-tauri/src/db/mod.rs).
- **Chế độ xem `Máy tính này` (`this_pc`)** ([Sidebar.tsx](src/features/sidebar/Sidebar.tsx), [db/mod.rs](src-tauri/src/db/mod.rs)): Bấm vào `Máy tính này` để xem toàn bộ thư mục nguồn dạng lưới thẻ bìa album, hỗ trợ đầy đủ lọc & sắp xếp.
- Bổ sung quy trình dọn tiến trình chạy ngầm (`gallery-pc` / cổng `1420`) cho môi trường phát triển Windows.
- Bổ sung Win32 native `win_set_wallpaper` (`SystemParametersInfoW`) và `win_print_file` (`ShellExecuteW`) trong [win32/mod.rs](src-tauri/src/win32/mod.rs) và [commands/mod.rs](src-tauri/src/commands/mod.rs).
- Hỗ trợ chế độ xem nhanh **Video** (`view: "videos"`) trong [db/mod.rs](src-tauri/src/db/mod.rs) và Sidebar.

### Changed
- **Tối ưu tốc độ & độ mượt `Ctrl + lăn chuột` ngang chuẩn Windows File Explorer** ([ThumbImage.tsx](src/components/ThumbImage.tsx), [GalleryView.tsx](src/features/gallery/GalleryView.tsx)): Bọc `React.memo` + chuyển sang `loading="eager"` & `decoding="sync"` (hết nháy xám khi hàng ảnh tái bố cục), bỏ cooldown cứng thay bằng `requestAnimationFrame`, đo trước khi vẽ qua `useLayoutEffect`, và giữ neo vị trí cuộn.
- **Đổi hộp chọn Sort sang dropdown tùy chỉnh căn giữa (`align middle`) ngay dưới nút `[Sort]`** ([Toolbar.tsx](src/features/toolbar/Toolbar.tsx)) và bổ sung lệnh Rust `exit_app` (`app.exit(0)`) đảm bảo thoát hẳn cửa sổ khi bấm `Esc`/đóng ảnh ở chế độ `Open With` ([commands/mod.rs](src-tauri/src/commands/mod.rs), [lib.rs](src-tauri/src/lib.rs), [galleryStore.ts](src/stores/galleryStore.ts)).
- **Giữ thanh Bộ lọc & Sắp xếp luôn trên 1 hàng (`flex-nowrap`), đóng thẳng cửa sổ khi thoát chế độ `Open With` (`getCurrentWindow().close()`), và bỏ dấu `-` giữa tên file/độ phân giải/dung lượng trên Lightbox** ([Toolbar.tsx](src/features/toolbar/Toolbar.tsx), [vi.ts](src/i18n/vi.ts), [galleryStore.ts](src/stores/galleryStore.ts), [LightboxModal.tsx](src/features/lightbox/LightboxModal.tsx), [default.json](src-tauri/capabilities/default.json)).
- **Đồng bộ chiều cao thanh Bộ lọc ngang bằng thanh Chọn nhiều + giữ nguyên vùng chọn khi bấm ra vùng trống** ([Toolbar.tsx](src/features/toolbar/Toolbar.tsx), [GalleryView.tsx](src/features/gallery/GalleryView.tsx)): Chỉ bỏ chọn khi bấm nút `× Clear` hoặc phím `Esc`.
- **Gộp gọn thanh chọn nhiều (Multi-Select) lên cùng hàng với cụm icon chọn số cột** ([Toolbar.tsx](src/features/toolbar/Toolbar.tsx)): Bỏ nút `Move to folder...` và `Clear selection`, chỉ giữ cụm gọn `Selected • Copy • Cut • Favorite • Delete` nằm ngang hàng với 4 icon cột để không đẩy lưới ảnh xuống khi chọn.
- **Double-click trong Lightbox để thoát về lưới ảnh** ([LightboxModal.tsx](src/features/lightbox/LightboxModal.tsx)): Nhấp đúp lên ảnh hoặc vùng nền trong Lightbox sẽ đóng Lightbox (vẫn bỏ qua nút điều khiển/video và giữ nguyên zoom bằng con lăn chuột).
- **Lưu riêng trạng thái thu gọn/mở rộng dropdown (`Zips / Subfolders / Contents`) cho từng thư mục & view** ([appStore.ts](src/stores/appStore.ts), [GalleryView.tsx](src/features/gallery/GalleryView.tsx)) qua `folderCollapsedSections` (persisted trong `localStorage`).
- **Chuyển ô checkbox chọn tất cả (Check All) ra phía sau tiêu đề `Contents (N)` và tiêu đề cụm thời gian** ([GalleryView.tsx](src/features/gallery/GalleryView.tsx)) để các mũi tên dropdown `Zips / Subfolders / Contents` thẳng hàng mép trái.
- **Đặt `Ngày sửa (Date Modified)` làm tiêu chí sắp xếp mặc định** ([appStore.ts](src/stores/appStore.ts), persist `version: 5`).
- **Tối ưu `Ctrl + lăn chuột` tăng/giảm từng nấc cột chính xác (`8, 7, 6, 5, 4, 3`)** ([GalleryView.tsx](src/features/gallery/GalleryView.tsx)): Chống nhảy cóc bằng step throttle `90ms`, gắn listener ổn định và hiển thị nhãn số cột thoáng qua khi zoom.
- **Bật nét chữ đậm (Bold/Semibold)** toàn giao diện ([index.css](src/index.css)): đặt `font-weight: 600` mặc định cho toàn bộ chữ/nút/input và `700` cho tiêu đề để hiển thị sắc nét, dễ đọc hơn trên cả Light & Dark Mode.
- **Nâng tone Dark Mode sang bảng màu Windows 11 Mica Charcoal (`#202020` / `#272727` / `#2D2D2D` / `#383838` / `#3D3D3D`)** trên toàn bộ giao diện (Sidebar, Toolbar, Gallery, Lightbox, ContextMenu, Modals) cho dịu mắt và trung tính màu ảnh hơn.
- **Tinh gọn thanh tiêu đề cửa sổ chỉ còn `GalleryPC`** ([tauri.conf.json](src-tauri/tauri.conf.json), [index.html](index.html)); giữ hiển thị `v1.0.1` cạnh nút Settings ở Sidebar và bên trong Settings.
- **Thanh địa chỉ (Breadcrumb) bắt đầu từ `This PC` / `Máy tính này`** ([Toolbar.tsx](src/features/toolbar/Toolbar.tsx)): Ví dụ `This PC > Photos > ...`, click `This PC` quay thẳng về danh sách thư mục nguồn.
- **Ẩn nút mũi tên dropdown ở Sidebar** ([db/mod.rs](src-tauri/src/db/mod.rs), [Sidebar.tsx](src/features/sidebar/Sidebar.tsx)): Bổ sung `WatchedFolder.has_children` để ẩn hoàn toàn nút mũi tên mở rộng trên các thư mục nguồn/con không có thư mục con (và `This PC` khi chưa thêm thư mục).
- **Thư mục con & thư mục nguồn đồng bộ số cột `8 / 6 / 4 / 3`** ([GalleryView.tsx](src/features/gallery/GalleryView.tsx), [db/mod.rs](src-tauri/src/db/mod.rs)): Giữ ghim ở đầu lưới, đổi sang thẻ bìa album vuông co giãn theo số cột đang chọn và lọc/sắp xếp cùng tiêu chí với ảnh/video.
- Đặt thanh **Bộ lọc (`filterBarOpen`) mặc định mở sẵn** khi khởi động app ([appStore.ts](src/stores/appStore.ts)).
- **Tối ưu toàn diện kiến trúc quét thư mục, đọc metadata & tải ảnh (Instant-First Engine):**
  - Chuyển bộ quét [scanner/mod.rs](src-tauri/src/scanner/mod.rs) sang **2 pha**: Pha 1 (`fast_index_folder`) lập chỉ mục NTFS và hiện lưới ảnh ngay lập tức (<200ms); Pha 2 chạy nền đa luồng (`2–6` threads) đọc header kích thước/EXIF cho ảnh phổ thông (không còn gọi `IPropertyStore` cho `.png/.webp/.gif/.jpg`) và chạy `IPropertyStore` song song cho video/HEIC/RAW.
  - Nâng cấp SQLite lên **Schema v3** ([db/mod.rs](src-tauri/src/db/mod.rs)) với `parent_dir_key`, `metadata_scanned` và index cho truy vấn phạm vi thư mục/video/favorites trực tiếp trong SQL.
  - Nâng cấp [thumbnails/mod.rs](src-tauri/src/thumbnails/mod.rs) & [win32/mod.rs](src-tauri/src/win32/mod.rs): thêm **RAM LRU Cache 32 MB**, khóa zero-stat qua `?m=&s=`, chống trùng request in-flight, ưu tiên Windows cache `SIIGBF_INCACHEONLY` và `GPS_FASTPROPERTIESONLY`, tối ưu thumbnail `280px` quality `78`.
  - Tối ưu frontend ([App.tsx](src/App.tsx), [Toolbar.tsx](src/features/toolbar/Toolbar.tsx), [LightboxModal.tsx](src/features/lightbox/LightboxModal.tsx)): debounce tìm kiếm `150ms`, throttle `library-updated`, hiển thị tiến độ quét nền `"scan-progress"`, preload ảnh kế cận và dùng thumbnail làm nền tức thì trong Lightbox.
- **Nâng cấp giao diện tối giản hiện đại cho Windows 11:**
  - Chuyển hệ màu tinh gọn (Light Mode mặc định `#F3F3F3` / `#FFFFFF` + Dark Mode `#1C1C1E` / `#121212`), bỏ các đường viền thô.
  - Thiết kế lại [Sidebar.tsx](src/features/sidebar/Sidebar.tsx) theo đúng cấu trúc `Pictures`, `Albums → This PC (tổng số) → danh sách thư mục`, `Video`, `Favorites`, `Settings`, nút Hamburger `≡` trên cùng và highlight xám trung tính.
  - Tinh gọn [Toolbar.tsx](src/features/toolbar/Toolbar.tsx) thành thanh trên tối giản (`Refresh`, thanh `Search` bo tròn dạng pill, nút `Bộ lọc` mở thanh lọc/sort chuẩn Explorer, nút `⋮`) + dải 4 icon chọn mật độ lưới (`8 / 6 / 4 / 3` cột).
  - Tinh chỉnh [GalleryView.tsx](src/features/gallery/GalleryView.tsx): khoảng cách lưới khít `4px`, bo góc nhẹ `4px`, badge thời lượng video ở **góc dưới bên trái** (`00:19`), mặc định 4 cột.
  - Thiết kế lại [LightboxModal.tsx](src/features/lightbox/LightboxModal.tsx): nền đồng bộ Light (`#F7F7F8`) / Dark (`#121212`), thanh trên gọn (`< Ngày giờ` + 5 icon) ẩn/hiện khi 1 click xem tràn viền, zoom bằng con trỏ chuột (`100%–800%`) kèm pill `% • Khớp màn hình` khi đang zoom, menu chuột phải trực tiếp trên ảnh, và mặc định ẩn Filmstrip (bật bằng phím `F` hoặc menu `⋮`).

### Fixed
- **Đồng bộ cách chọn thẻ thư mục con y hệt `Contents` & `Zips`** ([GalleryView.tsx](src/features/gallery/GalleryView.tsx), [buildVirtualRows.ts](src/features/gallery/buildVirtualRows.ts), [Toolbar.tsx](src/features/toolbar/Toolbar.tsx)): 1-click để chọn, `Ctrl+click` chọn nhiều, **Double-click** để mở vào thư mục, kèm quét chuột marquee và ô tròn Check All ngay sau `Subfolders (N)`.
- **Sửa lỗi chế độ `Open With` bị nhảy về ảnh trong thư mục đã thêm** ([galleryStore.ts](src/stores/galleryStore.ts), [App.tsx](src/App.tsx)): Chặn `refreshQuery()` ghi đè danh sách Lightbox khi đang ở `looseFileMode` (kể cả khi sự kiện nền `"library-updated"` phát về lúc khởi động) và ưu tiên mở `takeLaunchFile()` trước khi nạp thư viện.
- **Sửa lỗi một số ảnh không hiện thumbnail** ([thumbnails/mod.rs](src-tauri/src/thumbnails/mod.rs), [win32/mod.rs](src-tauri/src/win32/mod.rs), [lib.rs](src-tauri/src/lib.rs), [ThumbImage.tsx](src/components/ThumbImage.tsx)):
  - Dùng `ImageReader::with_guessed_format()` đọc **magic bytes** đầu file để giải mã đúng kể cả ảnh bị sai phần mở rộng (ví dụ PNG/WebP lưu đuôi `.jpg`).
  - Thêm cờ `SIIGBF_THUMBNAILONLY` để Windows Shell không trả nhầm icon hệ thống vào cache, nâng khóa cache lên `v2|...`, tăng `MAX_QUEUE_LEN = 512`, trả `503` kèm `Cache-Control: no-store` khi lỗi tạm thời, và fallback sang `asset://` ở frontend nếu cần.
- **Sửa lỗi `Mở trong File Explorer` không đi tới đúng file** ([win32/mod.rs](src-tauri/src/win32/mod.rs)): Chuyển sang Win32 native `SHOpenFolderAndSelectItems` (`ILCreateFromPathW` + `ILFree`) kèm fallback `raw_arg` để bôi đen chính xác file/thư mục kể cả khi đường dẫn có dấu cách hoặc ký tự đặc biệt.

---

## [1.0.0] - 2026-12-09

### Added
- **Môi trường & Khung dự án (Giai đoạn 0 & 1):**
  - Cài đặt Node.js LTS (`v26.14.0`), Rust (`1.100.1`), Visual Studio 2022 C++ Build Tools và dựng khung Tauri v2 + React + TypeScript + Tailwind v4 + Zustand + bộ icon ứng dụng.
- **Rust Core & Tích hợp Windows (Giai đoạn 2):**
  - SQLite WAL schema v2 (`watched_folders`, `media_items`, `favorites`, `app_settings`) với truy vấn đa bộ lọc và Natural Sort (`natord`).
  - Bộ quét thư mục đệ quy gia tăng (`size + mtime`) đọc EXIF `Date Taken` và Windows `IPropertyStore`.
  - Pool 4 thread COM STA sinh thumbnail qua Windows Shell `IShellItemImageFactory` (fallback `image`), cache đĩa `.jpg` và phục vụ qua custom protocol `thumb://`.
  - Theo dõi thư mục realtime qua `notify` (debounce `350ms`) tự đồng bộ khi file thay đổi bên ngoài.
  - Unit tests cho SQLite WAL, Natural Sort/Filter và thao tác file an toàn.
- **Giao diện Gallery hiện đại & Bộ lọc Explorer (Giai đoạn 3):**
  - Sidebar thu gọn được với `Tất cả Media`, `Yêu thích`, cây thư mục con, kéo thả item vào thư mục trên Sidebar để di chuyển (`Ctrl` để copy), tự nhớ tab/thư mục lần cuối.
  - Thanh công cụ lọc chuẩn Explorer (tìm tên tức thì, dropdown Date/Type/Size, Sort + Natural Sort, Nhóm theo Ngày/Tháng/Năm, Xem gộp tất cả, Hiện tên file dưới ảnh, 3–8 cột).
  - Lưới ảo hóa 60fps (`@tanstack/react-virtual`), Date Scrubber dọc mép phải, chọn nhiều kiểu PC (1-click chọn, `Ctrl+Click`, `Shift+Click`, Marquee kéo vùng, `Ctrl+A`), kéo thả thư mục từ Explorer để thêm nhanh.
- **Lightbox & Thao tác File chuẩn Windows (Giai đoạn 4):**
  - Lightbox xem ảnh/video toàn cửa sổ: Zoom/Pan, xoay 90°, trình phát video tùy chỉnh (seek, tốc độ, lặp, `Space`), dải Filmstrip (`F`), panel thông tin (`I`), nút mở bằng app mặc định cho định dạng/codec lạ.
  - Clipboard 2 chiều với Explorer (`CF_HDROP` + `Preferred DropEffect`), xóa vào Recycle Bin (`Delete`), xóa vĩnh viễn có xác nhận (`Shift+Delete`), đổi tên (`F2`), tạo thư mục con (`Ctrl+Shift+N`), popup chọn thư mục đích khi `Ctrl+V` ở view tổng hợp, Context Menu đầy đủ, song ngữ Việt/Anh, Dark/Light Mode, và nút dọn cache thumbnail.

### Changed
- Sử dụng định dạng `.jpg` (quality 82) cho thumbnail cache cục bộ để tối ưu tốc độ mã hóa và dung lượng đĩa.
- Đặt phiên bản phát triển là `1.0.0` (chạy chế độ Dev, chưa đóng gói `.exe`).
