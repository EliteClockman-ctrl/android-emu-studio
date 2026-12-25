# Android Emu Studio — Phase 1 (`v0.1.0`)

Nền tảng máy ảo **Android thật (AOSP x86_64 + QEMU2 Headless + WHPX)** bọc bằng **Tauri v2 (Rust) + React + TypeScript + Tailwind CSS**.

## Yêu cầu trước khi chạy trên Windows 10/11

1. **Bật ảo hóa phần cứng:**
   - BIOS bật **Intel VT-x / AMD-V**.
   - Windows Features bật **Windows Hypervisor Platform (WHPX)** rồi khởi động lại máy.
2. **Công cụ lập trình:**
   - **Node.js 20+**
   - **Rust** (`winget install Rustlang.Rustup`) + **Visual Studio Build Tools** (Desktop development with C++)
   - **JDK 17 hoặc 21** (để chạy `sdkmanager` / `avdmanager`)

## Bước 1 — Tải gọn Android SDK + Android 14 x86_64 (không cần Android Studio)

Mở PowerShell tại thư mục `android-emu-studio`:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup-android-sdk.ps1
```

Script sẽ tự động:
- Tải `commandlinetools` chính chủ từ Google.
- Cài `platform-tools` (ADB), `emulator` (QEMU2), và ảnh hệ thống `Android 14 x86_64 (google_apis)` có sẵn tầng dịch ARM (`libndk_translation`).
- Tạo sẵn máy ảo `AndroidEmu_A14` tối ưu RAM/CPU theo cấu hình laptop.

## Bước 2 — Chạy phần mềm Phase 1

Đóng và mở lại Terminal (để nhận biến môi trường `ANDROID_HOME`), sau đó chạy:

```bash
npm install
npm run tauri dev
```

## Tiêu chí nghiệm thu Phase 1

1. App tự quét thấy **WHPX/AEHD**, **Android SDK**, **ADB**, **Emulator** và danh sách **AVD**.
2. Chỉnh được CPU / RAM / Độ phân giải / GPU mode và lưu thẳng vào `config.ini`.
3. Bấm **Start Android** → máy ảo chạy chế độ không cửa sổ (`-no-window`), log QEMU chảy trực tiếp vào console, ADB tự nhận thiết bị `online` và hiển thị Model / Android Version / ABI / Dung lượng trống `/data`.
4. Bấm **Stop Clean** hoặc đóng cửa sổ app → tắt sạch cả `emulator.exe` lẫn `qemu-system-x86_64.exe` (kiểm tra trong Task Manager không còn tiến trình ngầm).
