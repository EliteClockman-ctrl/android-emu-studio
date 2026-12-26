use serde::{Deserialize, Serialize};
use std::env;
use std::path::{Path, PathBuf};
use std::process::Command;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
pub const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvironmentReport {
    pub os_name: String,
    pub sdk_path: Option<String>,
    pub adb_path: Option<String>,
    pub emulator_path: Option<String>,
    pub avdmanager_path: Option<String>,
    pub java_available: bool,
    pub virtualization_firmware: Option<bool>,
    pub accel_ready: bool,
    pub accel_detail: String,
    pub total_ram_mb: u64,
    pub free_ram_mb: u64,
    pub avds: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdbClientReport {
    pub adb_ready: bool,
    pub adb_path: Option<String>,
    pub adb_version: Option<String>,
    pub devices: Vec<String>,
}

pub fn apply_no_window(cmd: &mut Command) {
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = cmd;
    }
}

pub fn resolve_sdk_path(custom_path: Option<&str>) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Some(p) = custom_path {
        let trimmed = p.trim();
        if !trimmed.is_empty() {
            candidates.push(PathBuf::from(trimmed));
        }
    }

    if let Ok(p) = env::var("ANDROID_SDK_ROOT") {
        if !p.trim().is_empty() {
            candidates.push(PathBuf::from(p));
        }
    }
    if let Ok(p) = env::var("ANDROID_HOME") {
        if !p.trim().is_empty() {
            candidates.push(PathBuf::from(p));
        }
    }

    #[cfg(target_os = "windows")]
    {
        candidates.push(PathBuf::from(r"D:\Android\Sdk"));
        candidates.push(PathBuf::from(r"C:\Android\Sdk"));
        if let Ok(local_app_data) = env::var("LOCALAPPDATA") {
            candidates.push(PathBuf::from(local_app_data).join("Android").join("Sdk"));
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        if let Ok(home) = env::var("HOME") {
            candidates.push(PathBuf::from(&home).join("Android").join("Sdk"));
            candidates.push(PathBuf::from(&home).join("Library/Android/sdk"));
        }
    }

    for candidate in candidates {
        if candidate.exists()
            && (candidate.join("platform-tools").exists()
                || candidate.join("emulator").exists()
                || candidate.join("cmdline-tools").exists())
        {
            return Some(candidate);
        }
    }

    None
}

pub fn binary_path(sdk_dir: &Path, parts: &[&str]) -> Option<PathBuf> {
    let mut p = sdk_dir.to_path_buf();
    for part in parts {
        p = p.join(part);
    }
    if p.exists() {
        Some(p)
    } else {
        None
    }
}

pub fn adb_binary(sdk_dir: &Path) -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        binary_path(sdk_dir, &["platform-tools", "adb.exe"])
    }
    #[cfg(not(target_os = "windows"))]
    {
        binary_path(sdk_dir, &["platform-tools", "adb"])
    }
}

pub fn resolve_adb_binary(custom_path: Option<&str>) -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    let adb_name = "adb.exe";
    #[cfg(not(target_os = "windows"))]
    let adb_name = "adb";

    // 1. Check custom_path as direct file, standalone platform-tools dir, or SDK root
    if let Some(raw) = custom_path {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            let p = PathBuf::from(trimmed);
            if p.is_file() {
                return Some(p);
            }
            if p.is_dir() {
                let direct = p.join(adb_name);
                if direct.is_file() {
                    return Some(direct);
                }
                let nested = p.join("platform-tools").join(adb_name);
                if nested.is_file() {
                    return Some(nested);
                }
            }
        }
    }

    // 2. Fallback to Android SDK path resolution
    if let Some(adb) = resolve_sdk_path(custom_path).and_then(|s| adb_binary(&s)) {
        return Some(adb);
    }

    // 3. Common standalone platform-tools directories
    #[cfg(target_os = "windows")]
    {
        let mut standalones = vec![
            PathBuf::from(r"D:\platform-tools\adb.exe"),
            PathBuf::from(r"C:\platform-tools\adb.exe"),
        ];
        if let Ok(local_app_data) = env::var("LOCALAPPDATA") {
            standalones.push(PathBuf::from(local_app_data).join("platform-tools").join("adb.exe"));
        }
        for candidate in standalones {
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    // 4. Lookup in system PATH
    #[cfg(target_os = "windows")]
    let mut lookup = Command::new("where");
    #[cfg(not(target_os = "windows"))]
    let mut lookup = Command::new("which");
    lookup.arg("adb");
    apply_no_window(&mut lookup);

    if let Ok(out) = lookup.output() {
        if out.status.success() {
            let stdout = String::from_utf8_lossy(&out.stdout);
            for line in stdout.lines() {
                let candidate = PathBuf::from(line.trim());
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }

    None
}

pub fn inspect_adb_client(custom_adb: Option<&str>) -> AdbClientReport {
    let Some(adb_exe) = resolve_adb_binary(custom_adb) else {
        return AdbClientReport {
            adb_ready: false,
            adb_path: None,
            adb_version: None,
            devices: Vec::new(),
        };
    };

    let mut ver_cmd = Command::new(&adb_exe);
    ver_cmd.arg("version");
    apply_no_window(&mut ver_cmd);
    let adb_version = ver_cmd
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| {
            String::from_utf8_lossy(&o.stdout)
                .lines()
                .next()
                .map(|l| l.trim().to_string())
        })
        .filter(|s| !s.is_empty());

    let mut dev_cmd = Command::new(&adb_exe);
    dev_cmd.arg("devices");
    apply_no_window(&mut dev_cmd);
    let devices = dev_cmd
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| {
            String::from_utf8_lossy(&o.stdout)
                .lines()
                .filter_map(|line| {
                    let trimmed = line.trim();
                    if let Some((serial, state)) = trimmed.split_once('\t') {
                        if state.trim() == "device" {
                            return Some(serial.trim().to_string());
                        }
                    }
                    None
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    AdbClientReport {
        adb_ready: true,
        adb_path: Some(adb_exe.to_string_lossy().to_string()),
        adb_version,
        devices,
    }
}

pub fn emulator_binary(sdk_dir: &Path) -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        binary_path(sdk_dir, &["emulator", "emulator.exe"])
    }
    #[cfg(not(target_os = "windows"))]
    {
        binary_path(sdk_dir, &["emulator", "emulator"])
    }
}

pub fn avdmanager_binary(sdk_dir: &Path) -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        binary_path(sdk_dir, &["cmdline-tools", "latest", "bin", "avdmanager.bat"])
    }
    #[cfg(not(target_os = "windows"))]
    {
        binary_path(sdk_dir, &["cmdline-tools", "latest", "bin", "avdmanager"])
    }
}

fn check_java() -> bool {
    let mut cmd = Command::new("java");
    cmd.arg("-version");
    apply_no_window(&mut cmd);
    cmd.output().map(|o| o.status.success()).unwrap_or(false)
}

#[cfg(target_os = "windows")]
fn query_windows_hardware() -> (Option<bool>, u64, u64) {
    let script = r#"
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$cs = Get-CimInstance Win32_ComputerSystem
$os = Get-CimInstance Win32_OperatingSystem
$vtx = if ($cs.HypervisorPresent -eq $true -or $cpu.VirtualizationFirmwareEnabled -eq $true) { "true" } elseif ($cpu.VirtualizationFirmwareEnabled -eq $false) { "false" } else { "unknown" }
$tot = [math]::Round($cs.TotalPhysicalMemory / 1MB)
$free = [math]::Round($os.FreePhysicalMemory / 1024)
Write-Output "$vtx|$tot|$free"
"#;

    let mut cmd = Command::new("powershell");
    cmd.args(["-NoProfile", "-Command", script]);
    apply_no_window(&mut cmd);

    if let Ok(output) = cmd.output() {
        let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let parts: Vec<&str> = text.split('|').collect();
        if parts.len() == 3 {
            let vtx = match parts[0] {
                "true" => Some(true),
                "false" => Some(false),
                _ => None,
            };
            let total = parts[1].parse::<u64>().unwrap_or(0);
            let free = parts[2].parse::<u64>().unwrap_or(0);
            return (vtx, total, free);
        }
    }
    (None, 0, 0)
}

#[cfg(not(target_os = "windows"))]
fn query_windows_hardware() -> (Option<bool>, u64, u64) {
    (None, 0, 0)
}

fn check_emulator_accel(emulator_exe: &Path) -> (bool, String) {
    let mut cmd = Command::new(emulator_exe);
    cmd.arg("-accel-check");
    apply_no_window(&mut cmd);

    match cmd.output() {
        Ok(out) => {
            let stdout = String::from_utf8_lossy(&out.stdout).to_string();
            let stderr = String::from_utf8_lossy(&out.stderr).to_string();
            let combined = format!("{}
{}", stdout, stderr);
            let clean = combined
                .lines()
                .map(|l| l.trim())
                .filter(|l| !l.is_empty() && !l.starts_with("accel:"))
                .collect::<Vec<_>>()
                .join(" | ");

            let lower = combined.to_lowercase();
            let usable = lower.contains("is installed and usable")
                || (out.status.success() && !lower.contains("not installed"));
            (
                usable,
                if clean.is_empty() {
                    "Đã kiểm tra emulator -accel-check".to_string()
                } else {
                    clean
                },
            )
        }
        Err(e) => (false, format!("Không chạy được emulator -accel-check: {}", e)),
    }
}

pub fn list_avds(emulator_exe: &Path) -> Vec<String> {
    let mut cmd = Command::new(emulator_exe);
    cmd.arg("-list-avds");
    apply_no_window(&mut cmd);

    match cmd.output() {
        Ok(out) if out.status.success() => String::from_utf8_lossy(&out.stdout)
            .lines()
            .map(|l| l.trim().to_string())
            .filter(|l| !l.is_empty() && !l.starts_with("INFO"))
            .collect(),
        _ => Vec::new(),
    }
}

pub fn inspect_environment(custom_sdk: Option<&str>) -> EnvironmentReport {
    let sdk = resolve_sdk_path(custom_sdk);
    let adb = sdk
        .as_deref()
        .and_then(adb_binary)
        .or_else(|| resolve_adb_binary(custom_sdk));
    let emulator = sdk.as_deref().and_then(emulator_binary);
    let avdmanager = sdk.as_deref().and_then(avdmanager_binary);
    let (vtx, total_ram_mb, free_ram_mb) = query_windows_hardware();

    let (accel_ready, accel_detail) = match emulator.as_deref() {
        Some(exe) => check_emulator_accel(exe),
        None => (
            false,
            "Chưa tìm thấy emulator.exe — hãy chạy scripts/setup-android-sdk.ps1".to_string(),
        ),
    };

    let avds = match emulator.as_deref() {
        Some(exe) => list_avds(exe),
        None => Vec::new(),
    };

    let virtualization_firmware = if accel_ready { Some(true) } else { vtx };

    EnvironmentReport {
        os_name: env::consts::OS.to_string(),
        sdk_path: sdk.map(|p| p.to_string_lossy().to_string()),
        adb_path: adb.map(|p| p.to_string_lossy().to_string()),
        emulator_path: emulator.map(|p| p.to_string_lossy().to_string()),
        avdmanager_path: avdmanager.map(|p| p.to_string_lossy().to_string()),
        java_available: check_java(),
        virtualization_firmware,
        accel_ready,
        accel_detail,
        total_ram_mb,
        free_ram_mb,
        avds,
    }
}
