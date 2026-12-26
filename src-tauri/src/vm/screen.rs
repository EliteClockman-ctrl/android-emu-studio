use crate::vm::checker::apply_no_window;
use crate::vm::process::{active_adb_and_serial, emit_log, SharedVmRuntime};
use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use jpeg_encoder::{ColorType, Encoder};
use serde::Serialize;
use std::env;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU8, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use tokio::sync::Notify;

const PNG_SIGNATURE: [u8; 8] = [137, 80, 78, 71, 13, 10, 26, 10];
const DEFAULT_FPS: u8 = 8;
const MIN_FPS: u8 = 1;
const MAX_FPS: u8 = 15;
const DEFAULT_MAX_WIDTH: u32 = 540;
const MIN_MAX_WIDTH: u32 = 320;
const MAX_MAX_WIDTH: u32 = 1080;
const DEFAULT_QUALITY: u8 = 72;
const MIN_QUALITY: u8 = 40;
const MAX_QUALITY: u8 = 95;

struct PersistentShell {
    serial: String,
    child: Child,
    stdin: Option<ChildStdin>,
}

impl PersistentShell {
    fn shutdown(mut self) {
        drop(self.stdin.take());
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

pub struct ScreenStreamState {
    pub running: AtomicBool,
    pub fps: AtomicU8,
    pub max_width: AtomicU32,
    pub quality: AtomicU8,
    pub reset_hash: AtomicBool,
    pub wake_notify: Arc<Notify>,
    shell: StdMutex<Option<PersistentShell>>,
}

impl Default for ScreenStreamState {
    fn default() -> Self {
        Self {
            running: AtomicBool::new(false),
            fps: AtomicU8::new(DEFAULT_FPS),
            max_width: AtomicU32::new(DEFAULT_MAX_WIDTH),
            quality: AtomicU8::new(DEFAULT_QUALITY),
            reset_hash: AtomicBool::new(true),
            wake_notify: Arc::new(Notify::new()),
            shell: StdMutex::new(None),
        }
    }
}

impl ScreenStreamState {
    pub fn close_persistent_shell(&self) {
        if let Ok(mut guard) = self.shell.lock() {
            if let Some(ps) = guard.take() {
                ps.shutdown();
            }
        }
    }

    fn write_persistent_shell(
        &self,
        adb_exe: &Path,
        serial: &str,
        command_line: &str,
    ) -> Result<(), String> {
        let mut guard = self
            .shell
            .lock()
            .map_err(|_| "Lỗi khóa kết nối shell ADB.".to_string())?;

        // Try reusing existing shell if serial matches
        let need_respawn = match guard.as_mut() {
            Some(ps) if ps.serial == serial => {
                if let Some(stdin) = ps.stdin.as_mut() {
                    match writeln!(stdin, "{}", command_line).and_then(|_| stdin.flush()) {
                        Ok(()) => return Ok(()),
                        Err(_) => true,
                    }
                } else {
                    true
                }
            }
            Some(_) => true,
            None => true,
        };

        if need_respawn {
            if let Some(old) = guard.take() {
                old.shutdown();
            }

            let mut cmd = Command::new(adb_exe);
            cmd.args(["-s", serial, "shell"])
                .stdin(Stdio::piped())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            apply_no_window(&mut cmd);

            let mut child = cmd
                .spawn()
                .map_err(|e| format!("Không mở được adb shell: {}", e))?;

            let mut stdin = child
                .stdin
                .take()
                .ok_or_else(|| "Không mở được stdin cho adb shell.".to_string())?;

            if let Err(e) = writeln!(stdin, "{}", command_line).and_then(|_| stdin.flush()) {
                drop(stdin);
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("Không gửi được lệnh tới adb shell: {}", e));
            }

            *guard = Some(PersistentShell {
                serial: serial.to_string(),
                child,
                stdin: Some(stdin),
            });
        }

        Ok(())
    }
}

pub type SharedScreenState = Arc<ScreenStreamState>;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenFramePayload {
    pub data_url: String,
    pub width: u32,
    pub height: u32,
    pub frame_ms: u64,
    pub timestamp: u64,
    pub size_kb: u32,
}

enum CapturedFrame {
    Jpeg {
        real_width: u32,
        real_height: u32,
        encoded_width: u32,
        encoded_height: u32,
        rgb: Vec<u8>,
        hash: u64,
    },
    Png {
        real_width: u32,
        real_height: u32,
        bytes: Vec<u8>,
        hash: u64,
    },
}

fn fnv1a_64(data: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf29ce484222325;
    for &b in data {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

fn parse_png_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() < 24 || bytes[0..8] != PNG_SIGNATURE {
        return None;
    }
    let width = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
    let height = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
    if width == 0 || height == 0 {
        return None;
    }
    Some((width, height))
}

fn capture_raw_downscaled(
    adb_exe: &Path,
    serial: &str,
    max_width: u32,
) -> Result<(u32, u32, u32, u32, Vec<u8>), String> {
    let mut cmd = Command::new(adb_exe);
    cmd.args(["-s", serial, "exec-out", "screencap"]);
    apply_no_window(&mut cmd);

    let output = cmd
        .output()
        .map_err(|e| format!("Không chạy được adb exec-out screencap: {}", e))?;

    if !output.status.success() {
        return Err("screencap raw thất bại.".to_string());
    }

    let bytes = &output.stdout;
    if bytes.len() < 12 {
        return Err("Dữ liệu screencap raw quá ngắn.".to_string());
    }

    let w = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
    let h = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]);
    let format = u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]]);

    if w == 0 || h == 0 || w > 8192 || h > 8192 {
        return Err("Kích thước framebuffer raw không hợp lệ.".to_string());
    }

    let pixels_len = (w as usize)
        .checked_mul(h as usize)
        .and_then(|v| v.checked_mul(4))
        .ok_or_else(|| "Tràn kích thước framebuffer.".to_string())?;

    let header_len = if bytes.len() == 16 + pixels_len {
        16
    } else if bytes.len() == 12 + pixels_len {
        12
    } else {
        return Err("Header framebuffer raw không khớp độ dài dữ liệu.".to_string());
    };

    let swap_rb = match format {
        1 | 2 => false, // RGBA / RGBX
        5 => true,      // BGRA
        _ => return Err(format!("Định dạng pixel raw không hỗ trợ: {}", format)),
    };

    let target_w = w.min(max_width).max(1);
    let target_h = (((h as u64) * (target_w as u64) + (w as u64 / 2)) / (w as u64)).max(1) as u32;

    let src = &bytes[header_len..];
    let src_stride = (w as usize) * 4;
    let mut rgb = Vec::with_capacity((target_w as usize) * (target_h as usize) * 3);

    // Precompute source X offsets for fast nearest-neighbor downscaling
    let x_offsets: Vec<usize> = (0..target_w as usize)
        .map(|tx| ((tx as u64 * w as u64) / target_w as u64) as usize * 4)
        .collect();

    for ty in 0..target_h as usize {
        let sy = ((ty as u64 * h as u64) / target_h as u64) as usize;
        let row_start = sy * src_stride;
        for &ox in &x_offsets {
            let idx = row_start + ox;
            if swap_rb {
                rgb.push(src[idx + 2]);
                rgb.push(src[idx + 1]);
                rgb.push(src[idx]);
            } else {
                rgb.push(src[idx]);
                rgb.push(src[idx + 1]);
                rgb.push(src[idx + 2]);
            }
        }
    }

    Ok((w, h, target_w, target_h, rgb))
}

fn capture_png_blocking(adb_exe: &Path, serial: &str) -> Result<Vec<u8>, String> {
    let mut cmd = Command::new(adb_exe);
    cmd.args(["-s", serial, "exec-out", "screencap", "-p"]);
    apply_no_window(&mut cmd);

    let output = cmd
        .output()
        .map_err(|e| format!("Không chạy được adb exec-out screencap: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "Lệnh screencap thất bại.".to_string()
        } else {
            format!("screencap thất bại: {}", stderr)
        });
    }

    if parse_png_dimensions(&output.stdout).is_none() {
        return Err("Dữ liệu trả về từ screencap không phải ảnh PNG hợp lệ.".to_string());
    }

    Ok(output.stdout)
}

fn capture_frame_blocking(adb_exe: &Path, serial: &str, max_width: u32) -> Result<CapturedFrame, String> {
    if let Ok((real_w, real_h, enc_w, enc_h, rgb)) = capture_raw_downscaled(adb_exe, serial, max_width)
    {
        let hash = fnv1a_64(&rgb);
        return Ok(CapturedFrame::Jpeg {
            real_width: real_w,
            real_height: real_h,
            encoded_width: enc_w,
            encoded_height: enc_h,
            rgb,
            hash,
        });
    }

    let png_bytes = capture_png_blocking(adb_exe, serial)?;
    let (real_w, real_h) = parse_png_dimensions(&png_bytes)
        .ok_or_else(|| "Không đọc được kích thước PNG.".to_string())?;
    let hash = fnv1a_64(&png_bytes);
    Ok(CapturedFrame::Png {
        real_width: real_w,
        real_height: real_h,
        bytes: png_bytes,
        hash,
    })
}

fn run_adb_checked(adb_exe: &Path, args: &[String]) -> Result<String, String> {
    let mut cmd = Command::new(adb_exe);
    cmd.args(args);
    apply_no_window(&mut cmd);

    let output = cmd
        .output()
        .map_err(|e| format!("Không chạy được adb: {}", e))?;

    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    let combined = match (stdout.is_empty(), stderr.is_empty()) {
        (true, true) => String::new(),
        (false, true) => stdout,
        (true, false) => stderr,
        (false, false) => format!("{}\n{}", stdout, stderr),
    };

    if output.status.success() {
        Ok(combined)
    } else {
        Err(if combined.is_empty() {
            format!("Lệnh adb thất bại (exit {:?}).", output.status.code())
        } else {
            combined
        })
    }
}

fn resolve_screenshot_dir() -> Result<PathBuf, String> {
    #[cfg(target_os = "windows")]
    let base_dir = env::var_os("USERPROFILE")
        .map(PathBuf::from)
        .ok_or_else(|| "Không xác định được thư mục người dùng (USERPROFILE).".to_string())?;

    #[cfg(not(target_os = "windows"))]
    let base_dir = env::var_os("HOME")
        .map(PathBuf::from)
        .ok_or_else(|| "Không xác định được thư mục người dùng (HOME).".to_string())?;

    let pictures_dir = base_dir.join("Pictures");
    let target = if pictures_dir.exists() {
        pictures_dir.join("AndroidEmuStudio")
    } else {
        base_dir.join("Desktop").join("AndroidEmuStudio")
    };

    std::fs::create_dir_all(&target)
        .map_err(|e| format!("Không tạo được thư mục lưu ảnh {}: {}", target.display(), e))?;

    Ok(target)
}

fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn escape_adb_input_text(text: &str) -> String {
    let with_spaces = text.replace(' ', "%s");
    let escaped = with_spaces.replace('\'', "'\\''");
    format!("'{}'", escaped)
}

pub async fn start_stream_loop(
    app: AppHandle,
    runtime: SharedVmRuntime,
    screen_state: SharedScreenState,
    fps: Option<u8>,
    max_width: Option<u32>,
    quality: Option<u8>,
) -> Result<(), String> {
    let target_fps = fps.unwrap_or(DEFAULT_FPS).clamp(MIN_FPS, MAX_FPS);
    let target_max_width = max_width
        .unwrap_or(DEFAULT_MAX_WIDTH)
        .clamp(MIN_MAX_WIDTH, MAX_MAX_WIDTH);
    let target_quality = quality.unwrap_or(DEFAULT_QUALITY).clamp(MIN_QUALITY, MAX_QUALITY);

    screen_state.fps.store(target_fps, Ordering::SeqCst);
    screen_state.max_width.store(target_max_width, Ordering::SeqCst);
    screen_state.quality.store(target_quality, Ordering::SeqCst);
    screen_state.reset_hash.store(true, Ordering::SeqCst);

    // Ensure device is online before starting the stream
    {
        let rt = runtime.lock().await;
        let _ = active_adb_and_serial(&rt)?;
    }

    // If already running, updating settings + waking loop is enough
    if screen_state.running.swap(true, Ordering::SeqCst) {
        screen_state.wake_notify.notify_one();
        return Ok(());
    }

    tokio::spawn(async move {
        let mut last_frame_hash: Option<u64> = None;

        while screen_state.running.load(Ordering::SeqCst) {
            let target = {
                let rt = runtime.lock().await;
                active_adb_and_serial(&rt)
            };

            let Ok((adb_exe, serial)) = target else {
                screen_state.running.store(false, Ordering::SeqCst);
                screen_state.close_persistent_shell();
                break;
            };

            let cur_max_width = screen_state
                .max_width
                .load(Ordering::SeqCst)
                .clamp(MIN_MAX_WIDTH, MAX_MAX_WIDTH);
            let cur_quality = screen_state
                .quality
                .load(Ordering::SeqCst)
                .clamp(MIN_QUALITY, MAX_QUALITY);

            let frame_start = Instant::now();
            let capture_res = tokio::task::spawn_blocking(move || {
                capture_frame_blocking(&adb_exe, &serial, cur_max_width)
            })
            .await;

            if !screen_state.running.load(Ordering::SeqCst) {
                break;
            }

            let force_emit = screen_state.reset_hash.swap(false, Ordering::SeqCst);

            if let Ok(Ok(captured)) = capture_res {
                match captured {
                    CapturedFrame::Jpeg {
                        real_width,
                        real_height,
                        encoded_width,
                        encoded_height,
                        rgb,
                        hash,
                    } => {
                        if force_emit || last_frame_hash != Some(hash) {
                            let mut jpg_buf = Vec::new();
                            let encoder = Encoder::new(&mut jpg_buf, cur_quality);
                            if encoder
                                .encode(&rgb, encoded_width as u16, encoded_height as u16, ColorType::Rgb)
                                .is_ok()
                            {
                                last_frame_hash = Some(hash);
                                let size_kb = (jpg_buf.len() / 1024).max(1) as u32;
                                let b64 = BASE64_STANDARD.encode(&jpg_buf);
                                let payload = ScreenFramePayload {
                                    data_url: format!("data:image/jpeg;base64,{}", b64),
                                    width: real_width,
                                    height: real_height,
                                    frame_ms: frame_start.elapsed().as_millis() as u64,
                                    timestamp: now_unix_ms(),
                                    size_kb,
                                };
                                let _ = app.emit("screen-frame", payload);
                            }
                        }
                    }
                    CapturedFrame::Png {
                        real_width,
                        real_height,
                        bytes,
                        hash,
                    } => {
                        if force_emit || last_frame_hash != Some(hash) {
                            last_frame_hash = Some(hash);
                            let size_kb = (bytes.len() / 1024).max(1) as u32;
                            let b64 = BASE64_STANDARD.encode(&bytes);
                            let payload = ScreenFramePayload {
                                data_url: format!("data:image/png;base64,{}", b64),
                                width: real_width,
                                height: real_height,
                                frame_ms: frame_start.elapsed().as_millis() as u64,
                                timestamp: now_unix_ms(),
                                size_kb,
                            };
                            let _ = app.emit("screen-frame", payload);
                        }
                    }
                }
            }

            let cur_fps = screen_state.fps.load(Ordering::SeqCst).clamp(MIN_FPS, MAX_FPS);
            let interval = Duration::from_millis((1000 / cur_fps as u64).max(1));
            let elapsed = frame_start.elapsed();
            let sleep_dur = if elapsed < interval {
                interval - elapsed
            } else {
                Duration::from_millis(10)
            };

            tokio::select! {
                _ = tokio::time::sleep(sleep_dur) => {},
                _ = screen_state.wake_notify.notified() => {},
            }
        }

        screen_state.running.store(false, Ordering::SeqCst);
    });

    Ok(())
}

pub fn stop_stream_loop(screen_state: &SharedScreenState) {
    screen_state.running.store(false, Ordering::SeqCst);
    screen_state.wake_notify.notify_one();
    screen_state.close_persistent_shell();
}

pub async fn capture_and_save_screenshot(
    app: AppHandle,
    runtime: SharedVmRuntime,
) -> Result<String, String> {
    let (adb_exe, serial) = {
        let rt = runtime.lock().await;
        active_adb_and_serial(&rt)?
    };

    let png_bytes = tokio::task::spawn_blocking(move || capture_png_blocking(&adb_exe, &serial))
        .await
        .map_err(|e| format!("Lỗi tác vụ chụp màn hình: {}", e))??;

    let saved_path = tokio::task::spawn_blocking(move || -> Result<String, String> {
        let dir = resolve_screenshot_dir()?;
        let file_path = dir.join(format!("screenshot-{}.png", now_unix_ms()));
        std::fs::write(&file_path, &png_bytes)
            .map_err(|e| format!("Không ghi được file ảnh {}: {}", file_path.display(), e))?;
        Ok(file_path.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("Lỗi lưu ảnh màn hình: {}", e))??;

    emit_log(
        &app,
        "system",
        format!("Đã lưu ảnh chụp màn hình: {}", saved_path),
    );

    Ok(saved_path)
}

async fn send_shell_input(
    runtime: SharedVmRuntime,
    screen_state: SharedScreenState,
    command_line: String,
    err_label: &str,
) -> Result<(), String> {
    let (adb_exe, serial) = {
        let rt = runtime.lock().await;
        active_adb_and_serial(&rt)?
    };

    let ss_clone = screen_state.clone();
    tokio::task::spawn_blocking(move || ss_clone.write_persistent_shell(&adb_exe, &serial, &command_line))
        .await
        .map_err(|e| format!("{}: {}", err_label, e))??;

    screen_state.reset_hash.store(true, Ordering::SeqCst);
    screen_state.wake_notify.notify_one();
    Ok(())
}

pub async fn send_tap_cmd(
    runtime: SharedVmRuntime,
    screen_state: SharedScreenState,
    x: i32,
    y: i32,
) -> Result<(), String> {
    send_shell_input(
        runtime,
        screen_state,
        format!("input tap {} {}", x, y),
        "Lỗi gửi lệnh tap",
    )
    .await
}

pub async fn send_swipe_cmd(
    runtime: SharedVmRuntime,
    screen_state: SharedScreenState,
    x1: i32,
    y1: i32,
    x2: i32,
    y2: i32,
    duration_ms: u32,
) -> Result<(), String> {
    send_shell_input(
        runtime,
        screen_state,
        format!("input swipe {} {} {} {} {}", x1, y1, x2, y2, duration_ms),
        "Lỗi gửi lệnh swipe",
    )
    .await
}

pub async fn send_keyevent_cmd(
    runtime: SharedVmRuntime,
    screen_state: SharedScreenState,
    keycode: i32,
) -> Result<(), String> {
    send_shell_input(
        runtime,
        screen_state,
        format!("input keyevent {}", keycode),
        "Lỗi gửi keyevent",
    )
    .await
}

pub async fn send_text_cmd(
    runtime: SharedVmRuntime,
    screen_state: SharedScreenState,
    text: String,
) -> Result<(), String> {
    if text.is_empty() {
        return Ok(());
    }

    let escaped = escape_adb_input_text(&text);
    send_shell_input(
        runtime,
        screen_state,
        format!("input text {}", escaped),
        "Lỗi gửi văn bản",
    )
    .await
}

pub async fn set_screen_rotation_cmd(
    runtime: SharedVmRuntime,
    screen_state: SharedScreenState,
    landscape: bool,
) -> Result<(), String> {
    let rot = if landscape { "1" } else { "0" };
    send_shell_input(
        runtime,
        screen_state,
        format!(
            "settings put system accelerometer_rotation 0; settings put system user_rotation {}",
            rot
        ),
        "Lỗi xoay màn hình",
    )
    .await
}

pub async fn install_apk_cmd(
    app: AppHandle,
    runtime: SharedVmRuntime,
    apk_path: String,
) -> Result<String, String> {
    let trimmed = apk_path.trim().to_string();
    if trimmed.is_empty() {
        return Err("Vui lòng chọn file .apk hợp lệ.".to_string());
    }

    let path = Path::new(&trimmed);
    if !path.exists() || !path.is_file() {
        return Err(format!("Không tìm thấy file APK: {}", trimmed));
    }

    let is_apk = path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.eq_ignore_ascii_case("apk"))
        .unwrap_or(false);
    if !is_apk {
        return Err("File được chọn không có phần mở rộng .apk.".to_string());
    }

    let (adb_exe, serial) = {
        let rt = runtime.lock().await;
        active_adb_and_serial(&rt)?
    };

    emit_log(
        &app,
        "system",
        format!("Đang cài đặt APK: {} -> {}", trimmed, serial),
    );

    let args = vec![
        "-s".to_string(),
        serial,
        "install".to_string(),
        "-r".to_string(),
        trimmed.clone(),
    ];

    let output = tokio::task::spawn_blocking(move || run_adb_checked(&adb_exe, &args))
        .await
        .map_err(|e| format!("Lỗi tác vụ cài APK: {}", e))?;

    match output {
        Ok(out) => {
            let summary = if out.is_empty() {
                "Success".to_string()
            } else {
                out
            };
            if summary.contains("Failure") {
                emit_log(&app, "stderr", format!("Cài APK thất bại: {}", summary));
                Err(format!("Cài APK thất bại: {}", summary))
            } else {
                emit_log(&app, "stdout", format!("Cài APK thành công: {}", summary));
                Ok(summary)
            }
        }
        Err(err) => {
            emit_log(&app, "stderr", format!("Cài APK thất bại: {}", err));
            Err(format!("Cài APK thất bại: {}", err))
        }
    }
}
