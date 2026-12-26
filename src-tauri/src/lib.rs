mod vm;

use std::sync::atomic::Ordering;
use std::sync::Arc;
use tauri::{AppHandle, Manager, RunEvent, State};
use tokio::sync::Mutex;
use vm::avd_config::{create_avd_direct, read_avd_config, write_avd_config, AvdConfig};
use vm::checker::{inspect_adb_client, inspect_environment, AdbClientReport, EnvironmentReport};
use vm::process::{
    connect_remote_adb, disconnect_remote_adb, force_kill_tree_blocking, start_vm_headless,
    stop_vm_clean, SharedVmRuntime, VmRuntime, VmStatePayload,
};
use vm::screen::{
    capture_and_save_screenshot, install_apk_cmd, send_keyevent_cmd, send_swipe_cmd, send_tap_cmd,
    send_text_cmd, set_screen_rotation_cmd, start_stream_loop, stop_stream_loop,
    ScreenStreamState, SharedScreenState,
};
use vm::sdk_installer::{
    inspect_installed_os, start_sdk_install, InstalledOsStatus, InstallerState,
    SharedInstallerState,
};

#[tauri::command]
async fn get_installed_os(
    custom_sdk: Option<String>,
    api_level: Option<String>,
) -> Result<InstalledOsStatus, String> {
    tokio::task::spawn_blocking(move || {
        inspect_installed_os(custom_sdk.as_deref(), api_level.as_deref())
    })
    .await
    .map_err(|e| format!("Lỗi kiểm tra hệ điều hành đã cài: {}", e))
}

#[tauri::command]
async fn install_android_os(
    app: AppHandle,
    installer: State<'_, SharedInstallerState>,
    mode: String,
    api_level: Option<String>,
    custom_sdk: Option<String>,
) -> Result<(), String> {
    start_sdk_install(app, installer.inner().clone(), mode, api_level, custom_sdk).await
}

#[tauri::command]
fn cancel_android_os_install(installer: State<'_, SharedInstallerState>) -> Result<(), String> {
    installer.cancel_requested.store(true, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
fn create_avd(
    avd_name: String,
    image_mode: String,
    api_level: Option<String>,
    custom_sdk: Option<String>,
) -> Result<AvdConfig, String> {
    create_avd_direct(
        &avd_name,
        &image_mode,
        api_level.as_deref(),
        custom_sdk.as_deref(),
    )
}

#[tauri::command]
async fn check_adb_client(custom_adb: Option<String>) -> Result<AdbClientReport, String> {
    tokio::task::spawn_blocking(move || inspect_adb_client(custom_adb.as_deref()))
        .await
        .map_err(|e| format!("Lỗi kiểm tra ADB client: {}", e))
}

#[tauri::command]
async fn connect_remote_adb_cmd(
    app: AppHandle,
    runtime: State<'_, SharedVmRuntime>,
    target: String,
    custom_adb: Option<String>,
) -> Result<VmStatePayload, String> {
    connect_remote_adb(app, runtime.inner().clone(), target, custom_adb).await
}

#[tauri::command]
async fn disconnect_remote_adb_cmd(
    app: AppHandle,
    runtime: State<'_, SharedVmRuntime>,
    screen_state: State<'_, SharedScreenState>,
) -> Result<VmStatePayload, String> {
    stop_stream_loop(screen_state.inner());
    disconnect_remote_adb(app, runtime.inner().clone()).await
}

#[tauri::command]
async fn check_environment(custom_sdk: Option<String>) -> Result<EnvironmentReport, String> {
    tokio::task::spawn_blocking(move || inspect_environment(custom_sdk.as_deref()))
        .await
        .map_err(|e| format!("Lỗi kiểm tra môi trường: {}", e))
}

#[tauri::command]
fn get_avd_config(avd_name: String) -> Result<AvdConfig, String> {
    read_avd_config(&avd_name)
}

#[tauri::command]
fn save_avd_config(config: AvdConfig) -> Result<(), String> {
    write_avd_config(&config)
}

#[tauri::command]
async fn get_vm_state(runtime: State<'_, SharedVmRuntime>) -> Result<VmStatePayload, String> {
    Ok(runtime.lock().await.to_payload())
}

#[tauri::command]
async fn start_vm(
    app: AppHandle,
    runtime: State<'_, SharedVmRuntime>,
    avd_name: String,
    custom_sdk: Option<String>,
    gpu_mode: String,
    cold_boot: bool,
    port: u16,
    headless: Option<bool>,
    disable_audio: Option<bool>,
    boost_animations: Option<bool>,
) -> Result<VmStatePayload, String> {
    start_vm_headless(
        app,
        runtime.inner().clone(),
        avd_name,
        custom_sdk,
        gpu_mode,
        cold_boot,
        port,
        headless,
        disable_audio,
        boost_animations,
    )
    .await
}

#[tauri::command]
async fn stop_vm(
    app: AppHandle,
    runtime: State<'_, SharedVmRuntime>,
    screen_state: State<'_, SharedScreenState>,
) -> Result<VmStatePayload, String> {
    stop_stream_loop(screen_state.inner());
    stop_vm_clean(app, runtime.inner().clone()).await
}

#[tauri::command]
async fn start_screen_stream(
    app: AppHandle,
    runtime: State<'_, SharedVmRuntime>,
    screen_state: State<'_, SharedScreenState>,
    fps: Option<u8>,
    max_width: Option<u32>,
    quality: Option<u8>,
) -> Result<(), String> {
    start_stream_loop(
        app,
        runtime.inner().clone(),
        screen_state.inner().clone(),
        fps,
        max_width,
        quality,
    )
    .await
}

#[tauri::command]
fn stop_screen_stream(screen_state: State<'_, SharedScreenState>) -> Result<(), String> {
    stop_stream_loop(screen_state.inner());
    Ok(())
}

#[tauri::command]
async fn capture_screenshot(
    app: AppHandle,
    runtime: State<'_, SharedVmRuntime>,
) -> Result<String, String> {
    capture_and_save_screenshot(app, runtime.inner().clone()).await
}

#[tauri::command]
async fn send_tap(
    runtime: State<'_, SharedVmRuntime>,
    screen_state: State<'_, SharedScreenState>,
    x: i32,
    y: i32,
) -> Result<(), String> {
    send_tap_cmd(runtime.inner().clone(), screen_state.inner().clone(), x, y).await
}

#[tauri::command]
async fn send_swipe(
    runtime: State<'_, SharedVmRuntime>,
    screen_state: State<'_, SharedScreenState>,
    x1: i32,
    y1: i32,
    x2: i32,
    y2: i32,
    duration_ms: u32,
) -> Result<(), String> {
    send_swipe_cmd(
        runtime.inner().clone(),
        screen_state.inner().clone(),
        x1,
        y1,
        x2,
        y2,
        duration_ms,
    )
    .await
}

#[tauri::command]
async fn send_keyevent(
    runtime: State<'_, SharedVmRuntime>,
    screen_state: State<'_, SharedScreenState>,
    keycode: i32,
) -> Result<(), String> {
    send_keyevent_cmd(runtime.inner().clone(), screen_state.inner().clone(), keycode).await
}

#[tauri::command]
async fn send_text(
    runtime: State<'_, SharedVmRuntime>,
    screen_state: State<'_, SharedScreenState>,
    text: String,
) -> Result<(), String> {
    send_text_cmd(runtime.inner().clone(), screen_state.inner().clone(), text).await
}

#[tauri::command]
async fn set_screen_rotation(
    runtime: State<'_, SharedVmRuntime>,
    screen_state: State<'_, SharedScreenState>,
    landscape: bool,
) -> Result<(), String> {
    set_screen_rotation_cmd(runtime.inner().clone(), screen_state.inner().clone(), landscape).await
}

#[tauri::command]
async fn install_apk(
    app: AppHandle,
    runtime: State<'_, SharedVmRuntime>,
    apk_path: String,
) -> Result<String, String> {
    install_apk_cmd(app, runtime.inner().clone(), apk_path).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let runtime: SharedVmRuntime = Arc::new(Mutex::new(VmRuntime::default()));
    let installer: SharedInstallerState = Arc::new(InstallerState::default());
    let screen_state: SharedScreenState = Arc::new(ScreenStreamState::default());

    let app = tauri::Builder::default()
        .manage(runtime)
        .manage(installer)
        .manage(screen_state)
        .invoke_handler(tauri::generate_handler![
            get_installed_os,
            install_android_os,
            cancel_android_os_install,
            create_avd,
            check_adb_client,
            connect_remote_adb_cmd,
            disconnect_remote_adb_cmd,
            check_environment,
            get_avd_config,
            save_avd_config,
            get_vm_state,
            start_vm,
            stop_vm,
            start_screen_stream,
            stop_screen_stream,
            capture_screenshot,
            send_tap,
            send_swipe,
            send_keyevent,
            send_text,
            set_screen_rotation,
            install_apk
        ])
        .build(tauri::generate_context!())
        .expect("error while building Android Emu Studio");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            if let Some(ss) = app_handle.try_state::<SharedScreenState>() {
                stop_stream_loop(ss.inner());
            }
            if let Some(rt_state) = app_handle.try_state::<SharedVmRuntime>() {
                let target = rt_state.try_lock().ok().and_then(|rt| {
                    rt.pid.map(|pid| (rt.sdk_path.clone(), rt.port, Some(pid)))
                });
                if let Some((sdk, port, pid)) = target {
                    force_kill_tree_blocking(sdk, port, pid);
                }
            }
        }
    });
}
