use crate::vm::checker::{
    adb_binary, apply_no_window, emulator_binary, resolve_adb_binary, resolve_sdk_path,
};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command as AsyncCommand;
use tokio::sync::Mutex;

#[cfg(target_os = "windows")]
use crate::vm::checker::CREATE_NO_WINDOW;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum VmStatus {
    Stopped,
    Checking,
    Starting,
    WaitingAdb,
    BootingAndroid,
    Online,
    Stopping,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceTelemetry {
    pub serial: String,
    pub model: String,
    pub android_version: String,
    pub api_level: String,
    pub abi: String,
    pub resolution: String,
    pub free_storage: String,
    pub boot_seconds: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VmStatePayload {
    pub mode: String,
    pub status: VmStatus,
    pub avd_name: Option<String>,
    pub port: u16,
    pub pid: Option<u32>,
    pub detail: String,
    pub telemetry: Option<DeviceTelemetry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VmLogPayload {
    pub stream: String,
    pub line: String,
}

pub struct VmRuntime {
    pub mode: String,
    pub status: VmStatus,
    pub avd_name: Option<String>,
    pub port: u16,
    pub pid: Option<u32>,
    pub sdk_path: Option<PathBuf>,
    pub adb_path: Option<PathBuf>,
    pub remote_target: Option<String>,
    pub detail: String,
    pub telemetry: Option<DeviceTelemetry>,
    pub cancel_requested: bool,
}

impl Default for VmRuntime {
    fn default() -> Self {
        Self {
            mode: "local".to_string(),
            status: VmStatus::Stopped,
            avd_name: None,
            port: 5554,
            pid: None,
            sdk_path: None,
            adb_path: None,
            remote_target: None,
            detail: "Chưa khởi chạy máy ảo".to_string(),
            telemetry: None,
            cancel_requested: false,
        }
    }
}

impl VmRuntime {
    pub fn to_payload(&self) -> VmStatePayload {
        VmStatePayload {
            mode: self.mode.clone(),
            status: self.status.clone(),
            avd_name: self.avd_name.clone(),
            port: self.port,
            pid: self.pid,
            detail: self.detail.clone(),
            telemetry: self.telemetry.clone(),
        }
    }
}

pub type SharedVmRuntime = Arc<Mutex<VmRuntime>>;

pub fn active_adb_and_serial(rt: &VmRuntime) -> Result<(PathBuf, String), String> {
    if rt.status != VmStatus::Online {
        return Err("Thiết bị chưa sẵn sàng (VM/ADB chưa Online).".to_string());
    }
    if rt.mode == "remote" {
        let adb = rt
            .adb_path
            .clone()
            .or_else(|| resolve_adb_binary(None))
            .ok_or_else(|| "Không tìm thấy adb.exe cho kết nối Remote ADB.".to_string())?;
        let serial = rt
            .remote_target
            .clone()
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| "Thiếu địa chỉ Remote ADB.".to_string())?;
        Ok((adb, serial))
    } else {
        let adb = rt
            .adb_path
            .clone()
            .or_else(|| rt.sdk_path.as_deref().and_then(adb_binary))
            .or_else(|| resolve_adb_binary(None))
            .ok_or_else(|| "Không tìm thấy adb.exe trong Android SDK.".to_string())?;
        let serial = format!("emulator-{}", rt.port);
        Ok((adb, serial))
    }
}

fn emit_state(app: &AppHandle, payload: &VmStatePayload) {
    let _ = app.emit("vm-state", payload);
}

pub fn emit_log(app: &AppHandle, stream: &str, line: impl Into<String>) {
    let _ = app.emit(
        "vm-log",
        VmLogPayload {
            stream: stream.to_string(),
            line: line.into(),
        },
    );
}

fn run_adb_blocking(adb_exe: &PathBuf, args: &[&str]) -> Option<String> {
    let mut cmd = Command::new(adb_exe);
    cmd.args(args);
    apply_no_window(&mut cmd);
    let out = cmd.output().ok()?;
    if out.status.success() {
        Some(String::from_utf8_lossy(&out.stdout).trim().to_string())
    } else {
        None
    }
}

fn collect_telemetry(adb_exe: &PathBuf, serial: &str, boot_seconds: f32) -> DeviceTelemetry {
    let getprop = |prop: &str| -> String {
        run_adb_blocking(adb_exe, &["-s", serial, "shell", "getprop", prop])
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "N/A".to_string())
    };

    let resolution = run_adb_blocking(adb_exe, &["-s", serial, "shell", "wm", "size"])
        .and_then(|s| s.split(':').nth(1).map(|v| v.trim().to_string()))
        .unwrap_or_else(|| "N/A".to_string());

    let free_storage = run_adb_blocking(adb_exe, &["-s", serial, "shell", "df", "-h", "/data"])
        .and_then(|s| {
            s.lines()
                .nth(1)
                .and_then(|line| line.split_whitespace().nth(3).map(|v| v.to_string()))
        })
        .unwrap_or_else(|| "N/A".to_string());

    DeviceTelemetry {
        serial: serial.to_string(),
        model: getprop("ro.product.model"),
        android_version: getprop("ro.build.version.release"),
        api_level: getprop("ro.build.version.sdk"),
        abi: getprop("ro.product.cpu.abi"),
        resolution,
        free_storage,
        boot_seconds,
    }
}

pub async fn start_vm_headless(
    app: AppHandle,
    runtime: SharedVmRuntime,
    avd_name: String,
    custom_sdk: Option<String>,
    gpu_mode: String,
    cold_boot: bool,
    port: u16,
    headless: Option<bool>,
    disable_audio: Option<bool>,
    boost_animations: Option<bool>,
) -> Result<VmStatePayload, String> {
    let use_headless = headless.unwrap_or(true);
    let use_disable_audio = disable_audio.unwrap_or(true);
    let use_boost_animations = boost_animations.unwrap_or(true);

    let effective_gpu_mode =
        if cfg!(target_os = "windows") && use_headless && gpu_mode == "auto" {
            "angle_indirect".to_string()
        } else {
            gpu_mode
        };

    {
        let rt = runtime.lock().await;
        if !matches!(rt.status, VmStatus::Stopped | VmStatus::Error) {
            return Err("Máy ảo đang chạy hoặc đang trong quá trình khởi động.".to_string());
        }
    }

    let sdk_dir = resolve_sdk_path(custom_sdk.as_deref())
        .ok_or_else(|| "Không tìm thấy Android SDK. Hãy chạy scripts/setup-android-sdk.ps1 trước.".to_string())?;

    let emulator_exe = emulator_binary(&sdk_dir)
        .ok_or_else(|| "Không tìm thấy emulator.exe trong Android SDK.".to_string())?;
    let adb_exe = adb_binary(&sdk_dir)
        .ok_or_else(|| "Không tìm thấy adb.exe trong Android SDK.".to_string())?;

    let serial = format!("emulator-{}", port);

    {
        let mut rt = runtime.lock().await;
        rt.mode = "local".to_string();
        rt.remote_target = None;
        rt.adb_path = Some(adb_exe.clone());
        rt.status = VmStatus::Starting;
        rt.avd_name = Some(avd_name.clone());
        rt.port = port;
        rt.sdk_path = Some(sdk_dir.clone());
        rt.telemetry = None;
        rt.cancel_requested = false;
        rt.detail = if use_headless {
            format!(
                "Đang khởi chạy {} ở chế độ headless (port {}, gpu {})...",
                avd_name, port, effective_gpu_mode
            )
        } else {
            format!(
                "Đang khởi chạy {} ở chế độ cửa sổ GPU gốc (port {}, gpu {})...",
                avd_name, port, effective_gpu_mode
            )
        };
        emit_state(&app, &rt.to_payload());
    }

    emit_log(
        &app,
        "system",
        format!(
            "Spawning QEMU2: {} -avd {}{} -gpu {} -port {}{}",
            emulator_exe.display(),
            avd_name,
            if use_headless { " -no-window" } else { " (native window)" },
            effective_gpu_mode,
            port,
            if use_disable_audio { " -no-audio" } else { "" }
        ),
    );

    let mut cmd = AsyncCommand::new(&emulator_exe);
    cmd.args([
        "-avd",
        &avd_name,
        "-port",
        &port.to_string(),
        "-no-boot-anim",
        "-accel",
        "on",
        "-gpu",
        &effective_gpu_mode,
        "-no-metrics",
        "-camera-back",
        "none",
        "-camera-front",
        "none",
        "-dns-server",
        "1.1.1.1,8.8.8.8",
    ]);
    if use_headless {
        cmd.arg("-no-window");
    }
    if use_disable_audio {
        cmd.arg("-no-audio");
    }
    if cold_boot {
        cmd.arg("-no-snapshot-load");
    }

    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());

    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Không khởi chạy được emulator.exe: {}", e))?;

    let pid = child.id();

    {
        let mut rt = runtime.lock().await;
        rt.pid = pid;
        rt.status = VmStatus::WaitingAdb;
        rt.detail = format!("Đang chờ kết nối ADB tới {}...", serial);
        emit_state(&app, &rt.to_payload());
    }

    // Stream stdout
    if let Some(stdout) = child.stdout.take() {
        let app_clone = app.clone();
        tokio::spawn(async move {
            let mut reader = BufReader::new(stdout).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                if !line.trim().is_empty()
                    && !line.contains("queryConfigs: Host EGL config")
                    && !line.contains("was not added")
                {
                    emit_log(&app_clone, "stdout", line);
                }
            }
        });
    }

    // Stream stderr
    if let Some(stderr) = child.stderr.take() {
        let app_clone = app.clone();
        tokio::spawn(async move {
            let mut reader = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                if !line.trim().is_empty()
                    && !line.contains("queryConfigs: Host EGL config")
                    && !line.contains("was not added")
                {
                    emit_log(&app_clone, "stderr", line);
                }
            }
        });
    }

    // Watch child process exit
    let app_exit = app.clone();
    let rt_exit = runtime.clone();
    tokio::spawn(async move {
        let exit_status = child.wait().await;
        let mut rt = rt_exit.lock().await;
        let was_stopping = rt.cancel_requested || rt.status == VmStatus::Stopping;
        rt.pid = None;
        rt.telemetry = None;
        if was_stopping {
            rt.status = VmStatus::Stopped;
            rt.detail = "Máy ảo đã tắt an toàn.".to_string();
        } else {
            rt.status = VmStatus::Error;
            rt.detail = format!(
                "Tiến trình máy ảo thoát đột ngột ({:?}). Hãy kiểm tra log GPU/WHPX.",
                exit_status.ok().and_then(|s| s.code())
            );
        }
        emit_state(&app_exit, &rt.to_payload());
        emit_log(&app_exit, "system", rt.detail.clone());
    });

    // Poll ADB + sys.boot_completed asynchronously
    let app_poll = app.clone();
    let rt_poll = runtime.clone();
    let adb_poll = adb_exe.clone();
    let serial_poll = serial.clone();
    tokio::spawn(async move {
        let start_time = Instant::now();
        let timeout = Duration::from_secs(180);
        let mut adb_online = false;

        loop {
            tokio::time::sleep(Duration::from_millis(1200)).await;

            {
                let rt = rt_poll.lock().await;
                if rt.cancel_requested
                    || matches!(rt.status, VmStatus::Stopped | VmStatus::Stopping | VmStatus::Error)
                {
                    return;
                }
            }

            if start_time.elapsed() > timeout {
                let mut rt = rt_poll.lock().await;
                rt.status = VmStatus::Error;
                rt.detail = "Hết thời gian chờ boot (180s). Thử đổi GPU sang swiftshader_indirect hoặc bật Cold Boot.".to_string();
                emit_state(&app_poll, &rt.to_payload());
                emit_log(&app_poll, "stderr", rt.detail.clone());
                return;
            }

            let adb_bin = adb_poll.clone();
            let ser = serial_poll.clone();
            let state_out = tokio::task::spawn_blocking(move || {
                run_adb_blocking(&adb_bin, &["-s", &ser, "get-state"])
            })
            .await
            .ok()
            .flatten();

            if !adb_online && state_out.as_deref() == Some("device") {
                adb_online = true;
                let mut rt = rt_poll.lock().await;
                if rt.status == VmStatus::WaitingAdb {
                    rt.status = VmStatus::BootingAndroid;
                    rt.detail = "ADB đã nhận thiết bị — đang chờ hệ điều hành Android khởi động xong...".to_string();
                    emit_state(&app_poll, &rt.to_payload());
                    emit_log(&app_poll, "system", format!("ADB {} -> device", serial_poll));
                }
            }

            if adb_online {
                let adb_bin2 = adb_poll.clone();
                let ser2 = serial_poll.clone();
                let boot_done = tokio::task::spawn_blocking(move || {
                    run_adb_blocking(&adb_bin2, &["-s", &ser2, "shell", "getprop", "sys.boot_completed"])
                })
                .await
                .ok()
                .flatten();

                if boot_done.as_deref() == Some("1") {
                    if use_boost_animations {
                        let adb_bin_anim = adb_poll.clone();
                        let ser_anim = serial_poll.clone();
                        let _ = tokio::task::spawn_blocking(move || {
                            run_adb_blocking(
                                &adb_bin_anim,
                                &[
                                    "-s",
                                    &ser_anim,
                                    "shell",
                                    "settings put global window_animation_scale 0.5; settings put global transition_animation_scale 0.5; settings put global animator_duration_scale 0.5",
                                ],
                            )
                        })
                        .await;
                        emit_log(&app_poll, "system", "Đã áp dụng tăng tốc hiệu ứng Android (0.5x).");
                    }

                    let elapsed = (start_time.elapsed().as_secs_f32() * 10.0).round() / 10.0;
                    let adb_bin3 = adb_poll.clone();
                    let ser3 = serial_poll.clone();
                    let telemetry = tokio::task::spawn_blocking(move || {
                        collect_telemetry(&adb_bin3, &ser3, elapsed)
                    })
                    .await
                    .ok();

                    let mut rt = rt_poll.lock().await;
                    if !rt.cancel_requested {
                        rt.status = VmStatus::Online;
                        rt.detail = if use_headless {
                            format!("Android đã sẵn sàng sau {}s (Headless + ADB Online)", elapsed)
                        } else {
                            format!("Android đã sẵn sàng sau {}s (Native GPU Window + ADB Online)", elapsed)
                        };
                        rt.telemetry = telemetry;
                        emit_state(&app_poll, &rt.to_payload());
                        emit_log(&app_poll, "system", rt.detail.clone());
                    }
                    return;
                }
            }
        }
    });

    let snapshot = runtime.lock().await.to_payload();
    Ok(snapshot)
}

pub fn force_kill_tree_blocking(sdk_path: Option<PathBuf>, port: u16, pid: Option<u32>) {
    // 1. Graceful shutdown via ADB so userdata-qemu.img & Quick Boot snapshot flush cleanly
    if let Some(sdk) = sdk_path {
        if let Some(adb) = adb_binary(&sdk) {
            let serial = format!("emulator-{}", port);
            let _ = run_adb_blocking(&adb, &["-s", &serial, "emu", "kill"]);
        }
    }

    // 2. Poll up to 8s for graceful exit before force-killing process tree
    if let Some(target_pid) = pid {
        #[cfg(target_os = "windows")]
        {
            let pid_str = target_pid.to_string();
            let filter = format!("PID eq {}", pid_str);
            let mut exited = false;
            for _ in 0..32 {
                let mut check_cmd = Command::new("tasklist");
                check_cmd.args(["/FI", &filter, "/NH"]);
                apply_no_window(&mut check_cmd);
                if let Ok(out) = check_cmd.output() {
                    let stdout = String::from_utf8_lossy(&out.stdout);
                    let still_running = stdout.lines().any(|line| {
                        let cols: Vec<&str> = line.split_whitespace().collect();
                        cols.get(1) == Some(&pid_str.as_str())
                    });
                    if !still_running {
                        exited = true;
                        break;
                    }
                } else {
                    break;
                }
                std::thread::sleep(Duration::from_millis(250));
            }
            if !exited {
                let mut kill_cmd = Command::new("taskkill");
                kill_cmd.args(["/PID", &pid_str, "/T", "/F"]);
                apply_no_window(&mut kill_cmd);
                let _ = kill_cmd.output();
            }
        }
        #[cfg(not(target_os = "windows"))]
        {
            let mut kill_cmd = Command::new("kill");
            kill_cmd.args(["-TERM", &target_pid.to_string()]);
            let _ = kill_cmd.output();
        }
    }
}

pub async fn connect_remote_adb(
    app: AppHandle,
    runtime: SharedVmRuntime,
    target: String,
    custom_adb: Option<String>,
) -> Result<VmStatePayload, String> {
    let target = target.trim().to_string();
    if target.is_empty() {
        return Err("Vui lòng nhập địa chỉ ADB (vd: 127.0.0.1:5555) hoặc serial thiết bị.".to_string());
    }

    {
        let rt = runtime.lock().await;
        if !matches!(rt.status, VmStatus::Stopped | VmStatus::Error) {
            return Err("Đang có phiên chạy hoặc kết nối. Hãy dừng/ngắt kết nối trước.".to_string());
        }
    }

    let adb_exe = resolve_adb_binary(custom_adb.as_deref()).ok_or_else(|| {
        "Không tìm thấy adb.exe. Hãy tải platform-tools rời (~6 MB) và trỏ đường dẫn ở mục 1."
            .to_string()
    })?;

    {
        let mut rt = runtime.lock().await;
        rt.mode = "remote".to_string();
        rt.status = VmStatus::WaitingAdb;
        rt.avd_name = Some(target.clone());
        rt.remote_target = Some(target.clone());
        rt.pid = None;
        rt.adb_path = Some(adb_exe.clone());
        rt.telemetry = None;
        rt.cancel_requested = false;
        rt.detail = format!("Đang kết nối ADB tới {}...", target);
        emit_state(&app, &rt.to_payload());
    }

    emit_log(
        &app,
        "system",
        format!("Connecting Remote ADB: {} -> {}", adb_exe.display(), target),
    );

    let start_time = Instant::now();
    let adb_for_connect = adb_exe.clone();
    let target_for_connect = target.clone();
    let is_tcp = target.contains(':');

    let (connect_output, state_out) = tokio::task::spawn_blocking(move || {
        let mut c_out = None;
        if is_tcp {
            let mut cmd = Command::new(&adb_for_connect);
            cmd.args(["connect", &target_for_connect]);
            apply_no_window(&mut cmd);
            if let Ok(out) = cmd.output() {
                let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
                let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
                let combined = if stderr.is_empty() {
                    stdout
                } else {
                    format!("{} {}", stdout, stderr)
                };
                if !combined.trim().is_empty() {
                    c_out = Some(combined.trim().to_string());
                }
            }
        }
        let st = run_adb_blocking(&adb_for_connect, &["-s", &target_for_connect, "get-state"]);
        (c_out, st)
    })
    .await
    .map_err(|e| format!("Lỗi tác vụ ADB: {}", e))?;

    if let Some(msg) = connect_output.as_deref() {
        emit_log(&app, "stdout", msg);
    }

    if state_out.as_deref() != Some("device") {
        let detail = match connect_output {
            Some(msg) => format!(
                "Không thể kết nối tới {} ({}). Kiểm tra thiết bị hoặc cổng ADB.",
                target, msg
            ),
            None => format!(
                "Thiết bị {} không ở trạng thái device (state={:?}).",
                target, state_out
            ),
        };
        let mut rt = runtime.lock().await;
        rt.status = VmStatus::Error;
        rt.detail = detail.clone();
        rt.telemetry = None;
        emit_state(&app, &rt.to_payload());
        emit_log(&app, "stderr", detail.clone());
        return Err(detail);
    }

    {
        let mut rt = runtime.lock().await;
        rt.status = VmStatus::BootingAndroid;
        rt.detail = format!("ADB đã nhận {} — đang đọc thông số thiết bị...", target);
        emit_state(&app, &rt.to_payload());
        emit_log(&app, "system", format!("ADB {} -> device", target));
    }

    let adb_for_telemetry = adb_exe.clone();
    let target_for_telemetry = target.clone();
    let elapsed = (start_time.elapsed().as_secs_f32() * 10.0).round() / 10.0;
    let (boot_completed, telemetry) = tokio::task::spawn_blocking(move || {
        let bc = run_adb_blocking(
            &adb_for_telemetry,
            &["-s", &target_for_telemetry, "shell", "getprop", "sys.boot_completed"],
        );
        let tel = collect_telemetry(&adb_for_telemetry, &target_for_telemetry, elapsed);
        (bc, tel)
    })
    .await
    .map_err(|e| format!("Lỗi đọc thông số thiết bị: {}", e))?;

    let mut rt = runtime.lock().await;
    rt.status = VmStatus::Online;
    rt.detail = if boot_completed.as_deref() == Some("1") {
        format!("Remote ADB Online: {} (Android sẵn sàng)", target)
    } else {
        format!("Remote ADB Online: {} (đang boot/kiểm tra)", target)
    };
    rt.telemetry = Some(telemetry);
    let payload = rt.to_payload();
    emit_state(&app, &payload);
    emit_log(&app, "system", payload.detail.clone());
    Ok(payload)
}

pub async fn disconnect_remote_adb(
    app: AppHandle,
    runtime: SharedVmRuntime,
) -> Result<VmStatePayload, String> {
    let (adb_path, remote_target) = {
        let mut rt = runtime.lock().await;
        if rt.status == VmStatus::Stopped {
            return Ok(rt.to_payload());
        }
        rt.cancel_requested = true;
        rt.status = VmStatus::Stopping;
        rt.detail = "Đang ngắt kết nối ADB...".to_string();
        emit_state(&app, &rt.to_payload());
        (rt.adb_path.clone(), rt.remote_target.clone())
    };

    if let (Some(adb), Some(target)) = (adb_path, remote_target.clone()) {
        if target.contains(':') {
            emit_log(&app, "system", format!("adb disconnect {}", target));
            let _ = tokio::task::spawn_blocking(move || {
                run_adb_blocking(&adb, &["disconnect", &target])
            })
            .await;
        } else {
            emit_log(&app, "system", format!("Detached from USB/local serial {}", target));
        }
    }

    let mut rt = runtime.lock().await;
    rt.pid = None;
    rt.avd_name = None;
    rt.remote_target = None;
    rt.telemetry = None;
    rt.status = VmStatus::Stopped;
    rt.detail = "Đã ngắt kết nối Remote ADB.".to_string();
    let payload = rt.to_payload();
    emit_state(&app, &payload);
    emit_log(&app, "system", payload.detail.clone());
    Ok(payload)
}

pub async fn stop_vm_clean(app: AppHandle, runtime: SharedVmRuntime) -> Result<VmStatePayload, String> {
    let is_remote = { runtime.lock().await.mode == "remote" };
    if is_remote {
        return disconnect_remote_adb(app, runtime).await;
    }

    let (sdk_path, port, pid) = {
        let mut rt = runtime.lock().await;
        if rt.status == VmStatus::Stopped {
            return Ok(rt.to_payload());
        }
        rt.cancel_requested = true;
        rt.status = VmStatus::Stopping;
        rt.detail = "Đang gửi lệnh tắt an toàn (adb emu kill)...".to_string();
        emit_state(&app, &rt.to_payload());
        (rt.sdk_path.clone(), rt.port, rt.pid)
    };

    emit_log(&app, "system", format!("Stopping emulator-{} (PID: {:?})", port, pid));

    tokio::task::spawn_blocking(move || {
        force_kill_tree_blocking(sdk_path, port, pid);
    })
    .await
    .map_err(|e| format!("Lỗi khi dừng máy ảo: {}", e))?;

    let mut rt = runtime.lock().await;
    rt.pid = None;
    rt.telemetry = None;
    rt.status = VmStatus::Stopped;
    rt.detail = "Máy ảo đã dừng sạch (không còn tiến trình QEMU ngầm).".to_string();
    let payload = rt.to_payload();
    emit_state(&app, &payload);
    emit_log(&app, "system", payload.detail.clone());
    Ok(payload)
}
