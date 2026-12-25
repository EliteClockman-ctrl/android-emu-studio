# Prompt nâng cấp hoàn thiện Phase 1 (`v0.1.0-phase1`)

Dán prompt này vào IDE AI Agent (Antigravity / Codex) trong thư mục `android-emu-studio` để hoàn thiện các tính năng nâng cao của Phase 1 trước khi sang Phase 2 (scrcpy + WebCodecs 60fps):

```text
Bạn là Senior Rust + Tauri v2 + Android Virtualization Engineer. Hãy nâng cấp codebase Phase 1 của dự án "android-emu-studio" lên bản hoàn thiện v0.1.0-phase1.

QUY TẮC BẮT BUỘC:
1. Giữ phạm vi đúng Phase 1 (WHPX/SDK Checker, AVD Manager, Headless QEMU2 Lifecycle, ADB Telemetry). KHÔNG làm trước scrcpy video streaming (Phase 2) hay Keymapping (Phase 6).
2. Mọi lệnh con trên Windows (adb, emulator, avdmanager, powershell, taskkill) PHẢI dùng CREATE_NO_WINDOW (0x08000000) để không nhấp nháy cửa sổ CMD.
3. Không bao giờ giữ khóa tokio::sync::Mutex khi đang chờ I/O hoặc sleep.

HÃY NÂNG CẤP 5 HẠNG MỤC SAU:
1. Tạo / Xóa AVD trực tiếp trên giao diện (`src-tauri/src/vm/avd_manager.rs`):
   - Thêm command Tauri `list_installed_system_images`, `create_avd(name, system_image)` (chạy `cmd /C avdmanager.bat` và tự ghi `no
` vào stdin) và `delete_avd(name)`.
   - Khi tạo xong AVD mới, tự ghi `config.ini` tối ưu (RAM 2048MB nếu máy <15GB RAM, 4096MB nếu >=16GB RAM, `hw.keyboard=yes`, `hw.gpu.enabled=yes`).
2. Tự động dọn cổng ADB & chống nhân đôi tiến trình:
   - Trước khi khởi chạy port 5554, kiểm tra `adb devices` xem `emulator-5554` có đang tồn tại không; nếu có zombie từ phiên crash trước, cho phép nút "Dọn tiến trình QEMU/ADB treo" xử lý sạch.
3. Thanh công cụ kiểm tra nhanh ADB (`src-tauri/src/adb/quick_check.rs`):
   - Khi máy ảo ở trạng thái `online`, thêm tab nhỏ "ADB Quick Check" chạy được 3 lệnh kiểm chứng thật:
     a) `adb shell pm list packages -s | wc -l` (đếm số gói hệ thống thật)
     b) `adb shell dumpsys battery` (đọc mức pin thật của máy ảo)
     c) `adb shell screencap -p` (chụp thử 1 ảnh PNG trả về base64 hiển thị preview nhỏ xác nhận Android render GPU thành công trước khi sang Phase 2!)
4. Nút xuất file Log chẩn đoán (`diagnostic-phase1.txt`) để dễ debug lỗi GPU/WHPX trên các máy Windows khác nhau.
5. Kiểm tra sạch lỗi: chạy `npx tsc --noEmit`, `npm run build`, và `cargo check --manifest-path src-tauri/Cargo.toml` xác nhận 0 lỗi.
```
