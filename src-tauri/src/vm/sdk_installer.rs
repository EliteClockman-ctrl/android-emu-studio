use crate::vm::checker::resolve_sdk_path;
use futures_util::StreamExt;
use quick_xml::events::Event;
use quick_xml::Reader;
use reqwest::header::RANGE;
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use std::collections::HashMap;
use std::env;
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use zip::ZipArchive;

pub const REPOSITORY_XML: &str = "https://dl.google.com/android/repository/repository2-3.xml";
pub const PLAYSTORE_SYSIMG_XML: &str =
    "https://dl.google.com/android/repository/sys-img/google_apis_playstore/sys-img2-3.xml";
pub const GOOGLE_APIS_SYSIMG_XML: &str =
    "https://dl.google.com/android/repository/sys-img/google_apis/sys-img2-3.xml";
pub const ANDROID_TV_SYSIMG_XML: &str =
    "https://dl.google.com/android/repository/sys-img/android-tv/sys-img2-3.xml";
pub const GOOGLE_TV_SYSIMG_XML: &str =
    "https://dl.google.com/android/repository/sys-img/google-tv/sys-img2-3.xml";

const USER_AGENT: &str = "AndroidEmuStudio/1.0";

#[cfg(target_os = "windows")]
const EXE_SUFFIX: &str = ".exe";
#[cfg(not(target_os = "windows"))]
const EXE_SUFFIX: &str = "";

#[cfg(target_os = "windows")]
const HOST_OS: &str = "windows";
#[cfg(target_os = "macos")]
const HOST_OS: &str = "macosx";
#[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
const HOST_OS: &str = "linux";

pub fn host_arch() -> &'static str {
    if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        "aarch64"
    } else {
        "x64"
    }
}

pub fn android_abi() -> &'static str {
    if host_arch() == "aarch64" {
        "arm64-v8a"
    } else {
        "x86_64"
    }
}

pub fn tv_abi() -> &'static str {
    if host_arch() == "aarch64" {
        "arm64-v8a"
    } else {
        "x86"
    }
}

pub fn normalize_api_level(api_level: Option<&str>, mode: &str) -> String {
    if mode == "android_tv" || mode == "google_tv" {
        return "34".to_string();
    }
    match api_level.map(|s| s.trim()) {
        Some("34") => "34".to_string(),
        Some("35") => "35".to_string(),
        Some("36") => "36".to_string(),
        Some("37.2") => "37.2".to_string(),
        _ => "37.2".to_string(),
    }
}

pub fn api_marketing_name(api_level: &str) -> &'static str {
    match api_level {
        "37.2" => "Android 17",
        "36" => "Android 16",
        "35" => "Android 15",
        _ => "Android 14",
    }
}

pub fn image_sysdir_rel(image_mode: &str, api_level: &str) -> (String, &'static str) {
    let api = normalize_api_level(Some(api_level), image_mode);
    match image_mode {
        "root" => {
            let abi = android_abi();
            (format!("system-images/android-{}/google_apis/{}", api, abi), abi)
        }
        "android_tv" => {
            let abi = tv_abi();
            (format!("system-images/android-{}/android-tv/{}", api, abi), abi)
        }
        "google_tv" => {
            let abi = tv_abi();
            (format!("system-images/android-{}/google-tv/{}", api, abi), abi)
        }
        _ => {
            let abi = android_abi();
            (
                format!("system-images/android-{}/google_apis_playstore/{}", api, abi),
                abi,
            )
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledOsStatus {
    pub sdk_path: String,
    pub api_level: String,
    pub platform_tools: bool,
    pub emulator: bool,
    pub playstore: bool,
    pub root: bool,
    pub android_tv: bool,
    pub google_tv: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SdkProgressPayload {
    pub status: String,
    pub mode: String,
    pub title: String,
    pub detail: String,
    pub progress: f32,
    pub speed_mbps: Option<f32>,
    pub sdk_path: Option<String>,
}

pub struct InstallerState {
    pub running: AtomicBool,
    pub cancel_requested: AtomicBool,
}

impl Default for InstallerState {
    fn default() -> Self {
        Self {
            running: AtomicBool::new(false),
            cancel_requested: AtomicBool::new(false),
        }
    }
}

pub type SharedInstallerState = Arc<InstallerState>;

#[derive(Debug, Clone)]
struct PackageSpec {
    package_id: String,
    label: String,
    manifest_url: &'static str,
    target_rel: String,
    check_rel: String,
}

#[derive(Debug, Clone)]
struct ResolvedPackage {
    spec: PackageSpec,
    url: String,
    size: u64,
    sha1: String,
}

fn core_platform_tools_spec() -> PackageSpec {
    PackageSpec {
        package_id: "platform-tools".to_string(),
        label: "Platform-Tools (ADB)".to_string(),
        manifest_url: REPOSITORY_XML,
        target_rel: "platform-tools".to_string(),
        check_rel: format!("platform-tools/adb{}", EXE_SUFFIX),
    }
}

fn core_emulator_spec() -> PackageSpec {
    PackageSpec {
        package_id: "emulator".to_string(),
        label: "Android Emulator (QEMU2)".to_string(),
        manifest_url: REPOSITORY_XML,
        target_rel: "emulator".to_string(),
        check_rel: format!("emulator/emulator{}", EXE_SUFFIX),
    }
}

fn system_image_spec(mode: &str, api_level: &str) -> PackageSpec {
    let api = normalize_api_level(Some(api_level), mode);
    let ver_name = api_marketing_name(&api);
    let (sysdir, abi) = image_sysdir_rel(mode, &api);
    match mode {
        "root" => PackageSpec {
            package_id: format!("system-images;android-{};google_apis;{}", api, abi),
            label: format!("{} Root ({})", ver_name, abi),
            manifest_url: GOOGLE_APIS_SYSIMG_XML,
            check_rel: format!("{}/system.img", sysdir),
            target_rel: sysdir,
        },
        "android_tv" => PackageSpec {
            package_id: format!("system-images;android-{};android-tv;{}", api, abi),
            label: format!("Android TV 14 ({})", abi),
            manifest_url: ANDROID_TV_SYSIMG_XML,
            check_rel: format!("{}/system.img", sysdir),
            target_rel: sysdir,
        },
        "google_tv" => PackageSpec {
            package_id: format!("system-images;android-{};google-tv;{}", api, abi),
            label: format!("Google TV 14 ({})", abi),
            manifest_url: GOOGLE_TV_SYSIMG_XML,
            check_rel: format!("{}/system.img", sysdir),
            target_rel: sysdir,
        },
        _ => PackageSpec {
            package_id: format!("system-images;android-{};google_apis_playstore;{}", api, abi),
            label: format!("{} + CH Play ({})", ver_name, abi),
            manifest_url: PLAYSTORE_SYSIMG_XML,
            check_rel: format!("{}/system.img", sysdir),
            target_rel: sysdir,
        },
    }
}

fn packages_for_mode(mode: &str, api_level: &str) -> Vec<PackageSpec> {
    if mode == "platform_tools" {
        vec![core_platform_tools_spec()]
    } else {
        vec![
            core_platform_tools_spec(),
            core_emulator_spec(),
            system_image_spec(mode, api_level),
        ]
    }
}

fn mode_label(mode: &str, api_level: &str) -> String {
    let api = normalize_api_level(Some(api_level), mode);
    let ver_name = api_marketing_name(&api);
    match mode {
        "platform_tools" => "ADB rời (Platform-Tools)".to_string(),
        "root" => format!("{} Root", ver_name),
        "android_tv" => "Android TV 14".to_string(),
        "google_tv" => "Google TV 14".to_string(),
        _ => format!("{} + CH Play", ver_name),
    }
}

pub fn default_sdk_dir(custom: Option<&str>) -> PathBuf {
    if let Some(raw) = custom {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }

    if let Some(existing) = resolve_sdk_path(None) {
        return existing;
    }

    #[cfg(target_os = "windows")]
    {
        if Path::new(r"D:\").exists() {
            return PathBuf::from(r"D:\Android\Sdk");
        }
        if let Ok(local_app_data) = env::var("LOCALAPPDATA") {
            return PathBuf::from(local_app_data).join("Android").join("Sdk");
        }
        PathBuf::from(r"C:\Android\Sdk")
    }

    #[cfg(not(target_os = "windows"))]
    {
        if let Ok(home) = env::var("HOME") {
            return PathBuf::from(home).join("Android").join("Sdk");
        }
        PathBuf::from("Android/Sdk")
    }
}

fn file_exists(root: &Path, rel: &str) -> bool {
    let mut p = root.to_path_buf();
    for seg in rel.split('/') {
        p = p.join(seg);
    }
    p.is_file()
}

pub fn inspect_installed_os(custom_sdk: Option<&str>, api_level: Option<&str>) -> InstalledOsStatus {
    let sdk = default_sdk_dir(custom_sdk);
    let api = normalize_api_level(api_level, "playstore");
    let play_rel = format!("{}/system.img", image_sysdir_rel("playstore", &api).0);
    let root_rel = format!("{}/system.img", image_sysdir_rel("root", &api).0);
    let atv_rel = format!("{}/system.img", image_sysdir_rel("android_tv", "34").0);
    let gtv_rel = format!("{}/system.img", image_sysdir_rel("google_tv", "34").0);

    InstalledOsStatus {
        sdk_path: sdk.to_string_lossy().to_string(),
        api_level: api,
        platform_tools: file_exists(&sdk, &format!("platform-tools/adb{}", EXE_SUFFIX)),
        emulator: file_exists(&sdk, &format!("emulator/emulator{}", EXE_SUFFIX)),
        playstore: file_exists(&sdk, &play_rel),
        root: file_exists(&sdk, &root_rel),
        android_tv: file_exists(&sdk, &atv_rel),
        google_tv: file_exists(&sdk, &gtv_rel),
    }
}

fn emit_progress(app: &AppHandle, payload: SdkProgressPayload) {
    let _ = app.emit("sdk-progress", payload);
}

fn format_mb(bytes: u64) -> String {
    let mb = bytes as f64 / (1024.0 * 1024.0);
    format!("{:.0}", mb)
}

fn resolve_url(manifest_url: &str, raw_url: &str) -> String {
    if raw_url.starts_with("http://") || raw_url.starts_with("https://") {
        return raw_url.to_string();
    }
    match manifest_url.rsplit_once('/') {
        Some((base, _)) => format!("{}/{}", base, raw_url.trim_start_matches('/')),
        None => raw_url.to_string(),
    }
}

fn parse_manifest_for_package(
    xml: &str,
    spec: &PackageSpec,
    target_os: &str,
    target_arch: &str,
) -> Option<ResolvedPackage> {
    #[derive(Default)]
    struct ArchiveDraft {
        host_os: Option<String>,
        host_arch: Option<String>,
        url: Option<String>,
        size: Option<u64>,
        checksum: String,
    }

    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(true);
    let mut buf = Vec::new();

    let mut in_matching_pkg = false;
    let mut in_revision = false;
    let mut in_archive = false;
    let mut in_complete = false;
    let mut current_tag = String::new();

    let mut is_channel_0 = false;
    let mut rev_major: u32 = 0;
    let mut rev_minor: u32 = 0;
    let mut rev_micro: u32 = 0;
    let mut archive_draft = ArchiveDraft::default();

    let mut best: Option<((u8, u8, u32, u32, u32), ResolvedPackage)> = None;

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => {
                let name = String::from_utf8_lossy(e.name().as_ref()).to_string();
                match name.as_str() {
                    "remotePackage" => {
                        let mut path_attr = None;
                        for attr in e.attributes().flatten() {
                            if attr.key.as_ref() == b"path" {
                                path_attr = Some(
                                    String::from_utf8_lossy(attr.value.as_ref()).to_string(),
                                );
                            }
                        }
                        in_matching_pkg = path_attr.as_deref() == Some(spec.package_id.as_str());
                        if in_matching_pkg {
                            is_channel_0 = false;
                            rev_major = 0;
                            rev_minor = 0;
                            rev_micro = 0;
                        }
                    }
                    "channelRef" if in_matching_pkg => {
                        for attr in e.attributes().flatten() {
                            if attr.key.as_ref() == b"ref" && attr.value.as_ref() == b"channel-0" {
                                is_channel_0 = true;
                            }
                        }
                    }
                    "revision" if in_matching_pkg => in_revision = true,
                    "archive" if in_matching_pkg => {
                        in_archive = true;
                        archive_draft = ArchiveDraft::default();
                    }
                    "complete" if in_archive => in_complete = true,
                    _ => {}
                }
                current_tag = name;
            }
            Ok(Event::Empty(e)) => {
                if in_matching_pkg && e.name().as_ref() == b"channelRef" {
                    for attr in e.attributes().flatten() {
                        if attr.key.as_ref() == b"ref" && attr.value.as_ref() == b"channel-0" {
                            is_channel_0 = true;
                        }
                    }
                }
            }
            Ok(Event::Text(t)) if in_matching_pkg => {
                if let Ok(text) = t.unescape() {
                    let val = text.trim();
                    if in_revision && !in_archive {
                        match current_tag.as_str() {
                            "major" => rev_major = val.parse().unwrap_or(0),
                            "minor" => rev_minor = val.parse().unwrap_or(0),
                            "micro" => rev_micro = val.parse().unwrap_or(0),
                            _ => {}
                        }
                    } else if in_complete {
                        match current_tag.as_str() {
                            "url" => archive_draft.url = Some(val.to_string()),
                            "size" => archive_draft.size = val.parse().ok(),
                            "checksum" => archive_draft.checksum = val.to_lowercase(),
                            _ => {}
                        }
                    } else if in_archive {
                        match current_tag.as_str() {
                            "host-os" => archive_draft.host_os = Some(val.to_string()),
                            "host-arch" => archive_draft.host_arch = Some(val.to_string()),
                            _ => {}
                        }
                    }
                }
            }
            Ok(Event::End(e)) => {
                let name = String::from_utf8_lossy(e.name().as_ref()).to_string();
                match name.as_str() {
                    "complete" => in_complete = false,
                    "archive" if in_matching_pkg => {
                        in_archive = false;
                        let os_ok = archive_draft
                            .host_os
                            .as_deref()
                            .map(|o| o == target_os)
                            .unwrap_or(true);
                        let arch_ok = archive_draft
                            .host_arch
                            .as_deref()
                            .map(|a| a == target_arch)
                            .unwrap_or(true);
                        if os_ok && arch_ok {
                            if let (Some(raw_url), Some(size)) =
                                (archive_draft.url.clone(), archive_draft.size)
                            {
                                let exact_arch =
                                    if archive_draft.host_arch.as_deref() == Some(target_arch) {
                                        1
                                    } else {
                                        0
                                    };
                                let priority = (
                                    if is_channel_0 { 1 } else { 0 },
                                    exact_arch,
                                    rev_major,
                                    rev_minor,
                                    rev_micro,
                                );
                                let candidate = ResolvedPackage {
                                    spec: spec.clone(),
                                    url: resolve_url(spec.manifest_url, &raw_url),
                                    size,
                                    sha1: archive_draft.checksum.clone(),
                                };
                                if best.as_ref().map(|(p, _)| priority > *p).unwrap_or(true) {
                                    best = Some((priority, candidate));
                                }
                            }
                        }
                    }
                    "revision" => in_revision = false,
                    "remotePackage" => {
                        in_matching_pkg = false;
                        in_revision = false;
                        in_archive = false;
                        in_complete = false;
                    }
                    _ => {}
                }
                current_tag.clear();
            }
            Ok(Event::Eof) => break,
            Err(_) => break,
            _ => {}
        }
        buf.clear();
    }

    best.map(|(_, pkg)| pkg)
}

async fn resolve_packages(
    client: &reqwest::Client,
    specs: &[PackageSpec],
) -> Result<Vec<ResolvedPackage>, String> {
    let mut manifests: HashMap<&'static str, String> = HashMap::new();
    for spec in specs {
        if !manifests.contains_key(spec.manifest_url) {
            let text = client
                .get(spec.manifest_url)
                .send()
                .await
                .map_err(|e| format!("Không kết nối được máy chủ Google SDK: {}", e))?
                .error_for_status()
                .map_err(|e| format!("Máy chủ Google SDK trả lỗi: {}", e))?
                .text()
                .await
                .map_err(|e| format!("Không đọc được XML từ Google SDK: {}", e))?;
            manifests.insert(spec.manifest_url, text);
        }
    }

    let arch = host_arch();
    let mut resolved = Vec::new();
    for spec in specs {
        let xml = manifests
            .get(spec.manifest_url)
            .ok_or_else(|| format!("Thiếu manifest cho {}", spec.label))?;
        let pkg = parse_manifest_for_package(xml, spec, HOST_OS, arch)
            .ok_or_else(|| format!("Không tìm thấy gói {} cho {}/{}", spec.label, HOST_OS, arch))?;
        resolved.push(pkg);
    }
    Ok(resolved)
}

fn verify_sha1_blocking(
    path: &Path,
    expected_sha1: &str,
    cancel: &AtomicBool,
) -> Result<bool, String> {
    if expected_sha1.is_empty() {
        return Ok(true);
    }
    let mut file = File::open(path).map_err(|e| format!("Không mở được file để kiểm tra: {}", e))?;
    let mut hasher = Sha1::new();
    let mut buf = vec![0u8; 1024 * 1024];
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Err("__CANCELLED__".to_string());
        }
        let n = file
            .read(&mut buf)
            .map_err(|e| format!("Lỗi đọc file khi kiểm tra SHA-1: {}", e))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let actual = format!("{:x}", hasher.finalize());
    Ok(actual.eq_ignore_ascii_case(expected_sha1))
}

fn strip_single_top_dir(names: &[String]) -> String {
    let mut top: Option<&str> = None;
    for name in names {
        let trimmed = name.trim_matches('/');
        if trimmed.is_empty() {
            continue;
        }
        let first = match trimmed.split_once('/') {
            Some((f, _)) => f,
            None => return String::new(),
        };
        match top {
            None => top = Some(first),
            Some(prev) if prev != first => return String::new(),
            _ => {}
        }
    }
    top.map(|t| format!("{}/", t)).unwrap_or_default()
}

fn extract_zip_blocking<F>(
    archive_path: &Path,
    target_dir: &Path,
    cancel: &AtomicBool,
    mut on_progress: F,
) -> Result<(), String>
where
    F: FnMut(f32),
{
    let parent = target_dir
        .parent()
        .ok_or_else(|| "Đường dẫn đích giải nén không hợp lệ.".to_string())?;
    let dir_name = target_dir
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| "Tên thư mục đích không hợp lệ.".to_string())?;
    let staging_dir = parent.join(format!("{}.staging", dir_name));
    if staging_dir.exists() {
        let _ = fs::remove_dir_all(&staging_dir);
    }
    fs::create_dir_all(&staging_dir)
        .map_err(|e| format!("Không tạo được thư mục tạm giải nén: {}", e))?;

    let result = (|| -> Result<(), String> {
        let file =
            File::open(archive_path).map_err(|e| format!("Không mở được gói zip: {}", e))?;
        let mut archive =
            ZipArchive::new(file).map_err(|e| format!("Gói zip bị lỗi cấu trúc: {}", e))?;

        let total = archive.len().max(1);
        let mut normalized_names = Vec::with_capacity(archive.len());
        for i in 0..archive.len() {
            let entry = archive
                .by_index_raw(i)
                .map_err(|e| format!("Lỗi đọc mục trong zip: {}", e))?;
            normalized_names.push(entry.name().replace('\\', "/"));
        }
        let strip_prefix = strip_single_top_dir(&normalized_names);
        let mut last_report = Instant::now();

        for i in 0..archive.len() {
            if cancel.load(Ordering::Relaxed) {
                return Err("__CANCELLED__".to_string());
            }
            let mut entry = archive
                .by_index(i)
                .map_err(|e| format!("Lỗi giải nén mục #{}: {}", i, e))?;
            let raw_name = entry.name().replace('\\', "/");
            let trimmed = raw_name.trim_start_matches('/');
            let rel_str = if !strip_prefix.is_empty() {
                match trimmed.strip_prefix(&strip_prefix) {
                    Some(r) => r,
                    None => continue,
                }
            } else {
                trimmed
            };
            if rel_str.is_empty() {
                continue;
            }

            let mut safe_rel = PathBuf::new();
            let mut valid = true;
            for comp in Path::new(rel_str).components() {
                match comp {
                    Component::Normal(seg) => safe_rel.push(seg),
                    Component::CurDir => {}
                    _ => {
                        valid = false;
                        break;
                    }
                }
            }
            if !valid || safe_rel.as_os_str().is_empty() {
                continue;
            }

            let out_path = staging_dir.join(safe_rel);
            if entry.is_dir() {
                fs::create_dir_all(&out_path)
                    .map_err(|e| format!("Không tạo được thư mục: {}", e))?;
            } else {
                if let Some(p) = out_path.parent() {
                    fs::create_dir_all(p)
                        .map_err(|e| format!("Không tạo được thư mục cha: {}", e))?;
                }
                let mut out_file = File::create(&out_path)
                    .map_err(|e| format!("Không ghi được file giải nén: {}", e))?;
                std::io::copy(&mut entry, &mut out_file)
                    .map_err(|e| format!("Lỗi sao chép dữ liệu giải nén: {}", e))?;
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    if let Some(mode) = entry.unix_mode() {
                        let _ = fs::set_permissions(&out_path, fs::Permissions::from_mode(mode));
                    }
                }
            }

            if last_report.elapsed() >= Duration::from_millis(180) || i + 1 == total {
                on_progress((i + 1) as f32 / total as f32);
                last_report = Instant::now();
            }
        }

        if target_dir.exists() {
            fs::remove_dir_all(target_dir)
                .map_err(|e| format!("Không xóa được thư mục cũ {}: {}", target_dir.display(), e))?;
        }
        fs::create_dir_all(parent)
            .map_err(|e| format!("Không tạo được thư mục cha {}: {}", parent.display(), e))?;
        fs::rename(&staging_dir, target_dir)
            .map_err(|e| format!("Không di chuyển được gói đã giải nén: {}", e))?;
        Ok(())
    })();

    if result.is_err() && staging_dir.exists() {
        let _ = fs::remove_dir_all(&staging_dir);
    }
    result
}

async fn download_and_verify(
    client: &reqwest::Client,
    pkg: &ResolvedPackage,
    part_path: &Path,
    cancel: &AtomicBool,
    app: &AppHandle,
    mode: &str,
    label: &str,
    pkg_base: f32,
    pkg_share: f32,
    sdk_path_str: &str,
) -> Result<(), String> {
    if let Some(parent) = part_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Không tạo được thư mục tải xuống: {}", e))?;
    }

    for attempt in 0..2 {
        if cancel.load(Ordering::Relaxed) {
            return Err("__CANCELLED__".to_string());
        }

        let mut existing = part_path
            .metadata()
            .map(|m| m.len())
            .unwrap_or(0);
        if existing > pkg.size {
            let _ = fs::remove_file(part_path);
            existing = 0;
        }

        if existing < pkg.size {
            let mut req = client.get(&pkg.url);
            if existing > 0 {
                req = req.header(RANGE, format!("bytes={}-", existing));
            }
            let mut resp = req
                .send()
                .await
                .map_err(|e| format!("Không tải được {}: {}", pkg.spec.label, e))?;

            if resp.status() == StatusCode::RANGE_NOT_SATISFIABLE && existing > 0 {
                let _ = fs::remove_file(part_path);
                existing = 0;
                resp = client
                    .get(&pkg.url)
                    .send()
                    .await
                    .map_err(|e| format!("Không tải lại được {}: {}", pkg.spec.label, e))?;
            }

            if !resp.status().is_success() {
                return Err(format!(
                    "Máy chủ trả HTTP {} khi tải {}",
                    resp.status(),
                    pkg.spec.label
                ));
            }

            let append = resp.status() == StatusCode::PARTIAL_CONTENT && existing > 0;
            let mut file = if append {
                OpenOptions::new()
                    .create(true)
                    .append(true)
                    .open(part_path)
                    .map_err(|e| format!("Không mở được file .part để tải tiếp: {}", e))?
            } else {
                existing = 0;
                File::create(part_path)
                    .map_err(|e| format!("Không tạo được file .part: {}", e))?
            };

            let mut downloaded = existing;
            let mut session_bytes: u64 = 0;
            let started = Instant::now();
            let mut last_report = Instant::now();
            let mut stream = resp.bytes_stream();

            while let Some(chunk_res) = stream.next().await {
                if cancel.load(Ordering::Relaxed) {
                    return Err("__CANCELLED__".to_string());
                }
                let chunk =
                    chunk_res.map_err(|e| format!("Mất kết nối khi tải {}: {}", pkg.spec.label, e))?;
                file.write_all(&chunk)
                    .map_err(|e| format!("Lỗi ghi đĩa khi tải {}: {}", pkg.spec.label, e))?;
                downloaded += chunk.len() as u64;
                session_bytes += chunk.len() as u64;

                if last_report.elapsed() >= Duration::from_millis(200) || downloaded >= pkg.size {
                    let elapsed = started.elapsed().as_secs_f32().max(0.05);
                    let speed_mbps = (session_bytes as f32 / (1024.0 * 1024.0)) / elapsed;
                    let pkg_frac = (downloaded as f32 / pkg.size.max(1) as f32).min(1.0);
                    let overall = (pkg_base + 0.96 * pkg_share * 0.75 * pkg_frac).min(0.99);
                    let pct = (overall * 100.0).round() as u32;
                    emit_progress(
                        app,
                        SdkProgressPayload {
                            status: "downloading".to_string(),
                            mode: mode.to_string(),
                            title: format!("Đang tải {} ({}%)", label, pct),
                            detail: format!(
                                "{}: {} / {} MB · {:.1} MB/s",
                                pkg.spec.label,
                                format_mb(downloaded),
                                format_mb(pkg.size),
                                speed_mbps
                            ),
                            progress: overall,
                            speed_mbps: Some((speed_mbps * 10.0).round() / 10.0),
                            sdk_path: Some(sdk_path_str.to_string()),
                        },
                    );
                    last_report = Instant::now();
                }
            }
            file.flush()
                .map_err(|e| format!("Không flush được file tải xuống: {}", e))?;
        }

        let verify_frac = (pkg_base + 0.96 * pkg_share * 0.75).min(0.99);
        emit_progress(
            app,
            SdkProgressPayload {
                status: "verifying".to_string(),
                mode: mode.to_string(),
                title: format!("Đang kiểm tra toàn vẹn {}...", label),
                detail: format!("Xác thực SHA-1 cho {}", pkg.spec.label),
                progress: verify_frac,
                speed_mbps: None,
                sdk_path: Some(sdk_path_str.to_string()),
            },
        );

        let p_buf = part_path.to_path_buf();
        let sha = pkg.sha1.clone();
        let cancel_flag = Arc::new(AtomicBool::new(cancel.load(Ordering::Relaxed)));
        let verify_ok = tokio::task::spawn_blocking(move || verify_sha1_blocking(&p_buf, &sha, &cancel_flag))
            .await
            .map_err(|e| format!("Lỗi tác vụ kiểm tra SHA-1: {}", e))??;

        if verify_ok {
            return Ok(());
        }
        let _ = fs::remove_file(part_path);
        if attempt == 1 {
            return Err(format!(
                "Tệp {} sai SHA-1 sau 2 lần tải. Hãy thử lại.",
                pkg.spec.label
            ));
        }
    }
    Ok(())
}

pub async fn start_sdk_install(
    app: AppHandle,
    state: SharedInstallerState,
    mode: String,
    api_level: Option<String>,
    custom_sdk: Option<String>,
) -> Result<(), String> {
    if state.running.swap(true, Ordering::SeqCst) {
        return Err("Đang có tiến trình tải/cài đặt khác chạy.".to_string());
    }
    state.cancel_requested.store(false, Ordering::SeqCst);

    let app_bg = app.clone();
    let state_bg = state.clone();

    tokio::spawn(async move {
        let sdk_dir = default_sdk_dir(custom_sdk.as_deref());
        let sdk_path_str = sdk_dir.to_string_lossy().to_string();
        let api = normalize_api_level(api_level.as_deref(), &mode);
        let label = mode_label(&mode, &api);

        let res = run_install_pipeline(
            &app_bg,
            &state_bg,
            &mode,
            &api,
            &label,
            &sdk_dir,
            &sdk_path_str,
        )
        .await;

        state_bg.running.store(false, Ordering::SeqCst);
        match res {
            Ok(()) => {
                emit_progress(
                    &app_bg,
                    SdkProgressPayload {
                        status: "done".to_string(),
                        mode: mode.clone(),
                        title: format!("{} đã sẵn sàng", label),
                        detail: format!("Đã cài xong tại {}", sdk_path_str),
                        progress: 1.0,
                        speed_mbps: None,
                        sdk_path: Some(sdk_path_str),
                    },
                );
            }
            Err(err) if err == "__CANCELLED__" => {
                emit_progress(
                    &app_bg,
                    SdkProgressPayload {
                        status: "cancelled".to_string(),
                        mode: mode.clone(),
                        title: "Đã hủy tải xuống".to_string(),
                        detail: "Dữ liệu .part được giữ lại để tải tiếp lần sau.".to_string(),
                        progress: 0.0,
                        speed_mbps: None,
                        sdk_path: Some(sdk_path_str),
                    },
                );
            }
            Err(err) => {
                emit_progress(
                    &app_bg,
                    SdkProgressPayload {
                        status: "error".to_string(),
                        mode: mode.clone(),
                        title: "Lỗi tải/cài đặt".to_string(),
                        detail: err,
                        progress: 0.0,
                        speed_mbps: None,
                        sdk_path: Some(sdk_path_str),
                    },
                );
            }
        }
    });

    Ok(())
}

async fn run_install_pipeline(
    app: &AppHandle,
    state: &SharedInstallerState,
    mode: &str,
    api_level: &str,
    label: &str,
    sdk_dir: &Path,
    sdk_path_str: &str,
) -> Result<(), String> {
    let all_specs = packages_for_mode(mode, api_level);
    let needed: Vec<PackageSpec> = all_specs
        .into_iter()
        .filter(|s| !file_exists(sdk_dir, &s.check_rel))
        .collect();

    if needed.is_empty() {
        let _ = fs::create_dir_all(sdk_dir.join("platforms"));
        return Ok(());
    }

    emit_progress(
        app,
        SdkProgressPayload {
            status: "checking".to_string(),
            mode: mode.to_string(),
            title: format!("Đang kiểm tra gói {}", label),
            detail: "Đang đọc XML trực tiếp từ máy chủ Google Android SDK (không cần JDK)...".to_string(),
            progress: 0.02,
            speed_mbps: None,
            sdk_path: Some(sdk_path_str.to_string()),
        },
    );

    let client = reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .connect_timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("Không khởi tạo được HTTP client: {}", e))?;

    let resolved = resolve_packages(&client, &needed).await?;
    fs::create_dir_all(sdk_dir)
        .map_err(|e| format!("Không tạo được thư mục SDK {}: {}", sdk_dir.display(), e))?;

    let downloads_dir = sdk_dir.join(".aes-downloads");
    let total_size: u64 = resolved.iter().map(|p| p.size).sum::<u64>().max(1);
    let mut completed_size: u64 = 0;

    for pkg in &resolved {
        if state.cancel_requested.load(Ordering::Relaxed) {
            return Err("__CANCELLED__".to_string());
        }
        let filename = pkg
            .url
            .rsplit('/')
            .next()
            .unwrap_or("package.zip");
        let part_path = downloads_dir.join(format!("{}.part", filename));
        let pkg_share = pkg.size as f32 / total_size as f32;
        let pkg_base = 0.03 + 0.96 * (completed_size as f32 / total_size as f32);

        download_and_verify(
            &client,
            pkg,
            &part_path,
            &state.cancel_requested,
            app,
            mode,
            label,
            pkg_base,
            pkg_share,
            sdk_path_str,
        )
        .await?;

        let target_dir = pkg
            .spec
            .target_rel
            .split('/')
            .fold(sdk_dir.to_path_buf(), |acc, seg| acc.join(seg));

        let app_ext = app.clone();
        let mode_ext = mode.to_string();
        let label_ext = label.to_string();
        let pkg_label = pkg.spec.label.clone();
        let sdk_str_ext = sdk_path_str.to_string();
        let part_ext = part_path.clone();
        let target_ext = target_dir.clone();
        let state_ext = state.clone();

        tokio::task::spawn_blocking(move || {
            extract_zip_blocking(&part_ext, &target_ext, &state_ext.cancel_requested, |frac| {
                let overall = (pkg_base + 0.96 * pkg_share * (0.75 + 0.25 * frac)).min(0.99);
                let pct = (overall * 100.0).round() as u32;
                emit_progress(
                    &app_ext,
                    SdkProgressPayload {
                        status: "extracting".to_string(),
                        mode: mode_ext.clone(),
                        title: format!("Đang cài {} ({}%)", label_ext, pct),
                        detail: format!(
                            "Đang giải nén {} ({}%)...",
                            pkg_label,
                            (frac * 100.0).round() as u32
                        ),
                        progress: overall,
                        speed_mbps: None,
                        sdk_path: Some(sdk_str_ext.clone()),
                    },
                );
            })
        })
        .await
        .map_err(|e| format!("Lỗi tác vụ giải nén: {}", e))??;

        let _ = fs::remove_file(&part_path);
        completed_size += pkg.size;
    }

    let _ = fs::create_dir_all(sdk_dir.join("platforms"));
    let _ = fs::remove_dir(&downloads_dir);
    Ok(())
}
