use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::env;
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AvdConfig {
    pub avd_name: String,
    pub cpu_cores: u32,
    pub ram_mb: u32,
    pub width: u32,
    pub height: u32,
    pub density: u32,
    pub gpu_mode: String,
    pub data_partition_mb: u32,
    pub fast_boot: bool,
}

impl AvdConfig {
    pub fn default_for(avd_name: &str) -> Self {
        Self {
            avd_name: avd_name.to_string(),
            cpu_cores: 2,
            ram_mb: 2048,
            width: 1080,
            height: 2400,
            density: 420,
            gpu_mode: "auto".to_string(),
            data_partition_mb: 4096,
            fast_boot: true,
        }
    }
}

pub fn avd_home_dir() -> Result<PathBuf, String> {
    if let Ok(custom) = env::var("ANDROID_AVD_HOME") {
        if !custom.trim().is_empty() {
            return Ok(PathBuf::from(custom));
        }
    }

    #[cfg(target_os = "windows")]
    let home = env::var("USERPROFILE").map_err(|_| "Không đọc được USERPROFILE".to_string())?;

    #[cfg(not(target_os = "windows"))]
    let home = env::var("HOME").map_err(|_| "Không đọc được HOME".to_string())?;

    Ok(PathBuf::from(home).join(".android").join("avd"))
}

pub fn avd_config_ini_path(avd_name: &str) -> Result<PathBuf, String> {
    let dir = avd_home_dir()?.join(format!("{}.avd", avd_name));
    Ok(dir.join("config.ini"))
}

fn parse_size_mb(raw: &str, fallback: u32) -> u32 {
    let s = raw.trim().to_uppercase();
    if let Some(num) = s.strip_suffix('G') {
        num.parse::<u32>().map(|v| v * 1024).unwrap_or(fallback)
    } else if let Some(num) = s.strip_suffix('M') {
        num.parse::<u32>().unwrap_or(fallback)
    } else {
        s.parse::<u32>().unwrap_or(fallback)
    }
}

pub fn read_avd_config(avd_name: &str) -> Result<AvdConfig, String> {
    let ini_path = avd_config_ini_path(avd_name)?;
    if !ini_path.exists() {
        return Err(format!("Không tìm thấy file cấu hình: {}", ini_path.display()));
    }

    let content = fs::read_to_string(&ini_path)
        .map_err(|e| format!("Không đọc được config.ini: {}", e))?;

    let mut cfg = AvdConfig::default_for(avd_name);
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if let Some((k, v)) = trimmed.split_once('=') {
            let key = k.trim();
            let val = v.trim();
            match key {
                "hw.cpu.ncore" => cfg.cpu_cores = val.parse().unwrap_or(cfg.cpu_cores),
                "hw.ramSize" => cfg.ram_mb = parse_size_mb(val, cfg.ram_mb),
                "hw.lcd.width" => cfg.width = val.parse().unwrap_or(cfg.width),
                "hw.lcd.height" => cfg.height = val.parse().unwrap_or(cfg.height),
                "hw.lcd.density" => cfg.density = val.parse().unwrap_or(cfg.density),
                "hw.gpu.mode" => cfg.gpu_mode = val.to_string(),
                "disk.dataPartition.size" => {
                    cfg.data_partition_mb = parse_size_mb(val, cfg.data_partition_mb)
                }
                "fastboot.forceFastBoot" => cfg.fast_boot = val.eq_ignore_ascii_case("yes"),
                _ => {}
            }
        }
    }

    Ok(cfg)
}

pub fn write_avd_config(cfg: &AvdConfig) -> Result<(), String> {
    let ini_path = avd_config_ini_path(&cfg.avd_name)?;
    if !ini_path.exists() {
        return Err(format!("Không tìm thấy AVD: {}", ini_path.display()));
    }

    let content = fs::read_to_string(&ini_path)
        .map_err(|e| format!("Không đọc được config.ini: {}", e))?;

    let mut updates: BTreeMap<&str, String> = BTreeMap::new();
    updates.insert("hw.cpu.ncore", cfg.cpu_cores.clamp(1, 8).to_string());
    updates.insert("hw.ramSize", cfg.ram_mb.clamp(1024, 16384).to_string());
    updates.insert("hw.lcd.width", cfg.width.clamp(480, 2560).to_string());
    updates.insert("hw.lcd.height", cfg.height.clamp(800, 3200).to_string());
    updates.insert("hw.lcd.density", cfg.density.clamp(160, 640).to_string());
    updates.insert("hw.gpu.enabled", "yes".to_string());
    updates.insert("hw.gpu.mode", cfg.gpu_mode.clone());
    updates.insert("hw.keyboard", "yes".to_string());
    updates.insert(
        "disk.dataPartition.size",
        format!("{}M", cfg.data_partition_mb.clamp(2048, 32768)),
    );
    updates.insert(
        "fastboot.forceFastBoot",
        if cfg.fast_boot { "yes" } else { "no" }.to_string(),
    );
    updates.insert(
        "fastboot.forceColdBoot",
        if cfg.fast_boot { "no" } else { "yes" }.to_string(),
    );

    let mut seen_keys = std::collections::HashSet::new();
    let mut new_lines: Vec<String> = Vec::new();

    for line in content.lines() {
        if let Some((k, _)) = line.split_once('=') {
            let key = k.trim();
            if let Some(new_val) = updates.get(key) {
                new_lines.push(format!("{}={}", key, new_val));
                seen_keys.insert(key.to_string());
                continue;
            }
        }
        new_lines.push(line.to_string());
    }

    for (key, val) in updates {
        if !seen_keys.contains(key) {
            new_lines.push(format!("{}={}", key, val));
        }
    }

    fs::write(&ini_path, format!("{}
", new_lines.join("
")))
        .map_err(|e| format!("Không ghi được config.ini: {}", e))?;

    Ok(())
}

pub fn create_avd_direct(
    avd_name: &str,
    image_mode: &str,
    api_level: Option<&str>,
    custom_sdk: Option<&str>,
) -> Result<AvdConfig, String> {
    let clean_name = avd_name.trim();
    if clean_name.is_empty()
        || !clean_name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err("Tên AVD chỉ được chứa chữ không dấu, số, dấu gạch ngang (-) hoặc gạch dưới (_).".to_string());
    }

    let api = crate::vm::sdk_installer::normalize_api_level(api_level, image_mode);
    let sdk_dir = crate::vm::sdk_installer::default_sdk_dir(custom_sdk);
    let (sysdir_rel, abi) = crate::vm::sdk_installer::image_sysdir_rel(image_mode, &api);
    let mut sys_img = sdk_dir.clone();
    for seg in sysdir_rel.split('/') {
        sys_img = sys_img.join(seg);
    }
    sys_img = sys_img.join("system.img");
    if !sys_img.is_file() {
        return Err(format!(
            "Chưa có ảnh hệ điều hành ({}). Hãy bấm 'Tải & Cài OS' trước.",
            sys_img.display()
        ));
    }

    let avd_home = avd_home_dir()?;
    fs::create_dir_all(&avd_home)
        .map_err(|e| format!("Không tạo được thư mục AVD home: {}", e))?;

    let avd_dir = avd_home.join(format!("{}.avd", clean_name));
    fs::create_dir_all(&avd_dir)
        .map_err(|e| format!("Không tạo được thư mục AVD: {}", e))?;

    let ini_file = avd_home.join(format!("{}.ini", clean_name));
    let ini_content = format!(
        "avd.ini.encoding=UTF-8\npath={}\npath.rel=avd/{}.avd\ntarget=android-{}\n",
        avd_dir.display(),
        clean_name,
        api
    );
    fs::write(&ini_file, ini_content)
        .map_err(|e| format!("Không ghi được file {}.ini: {}", clean_name, e))?;

    let cpu_arch = if abi == "arm64-v8a" {
        "arm64"
    } else if abi == "x86" {
        "x86"
    } else {
        "x86_64"
    };
    let playstore_enabled = if image_mode == "playstore" { "yes" } else { "no" };

    let config_ini = format!(
        "AvdId={name}\n\
avd.ini.displayname={name}\n\
avd.ini.encoding=UTF-8\n\
abi.type={abi}\n\
hw.cpu.arch={arch}\n\
hw.cpu.ncore=2\n\
hw.ramSize=2048\n\
hw.lcd.width=720\n\
hw.lcd.height=1600\n\
hw.lcd.density=320\n\
hw.gpu.enabled=yes\n\
hw.gpu.mode=angle_indirect\n\
hw.keyboard=yes\n\
PlayStore.enabled={playstore}\n\
disk.dataPartition.size=8192M\n\
fastboot.forceFastBoot=yes\n\
fastboot.forceColdBoot=no\n\
image.sysdir.1={sysdir}/\n",
        name = clean_name,
        abi = abi,
        arch = cpu_arch,
        playstore = playstore_enabled,
        sysdir = sysdir_rel.trim_end_matches('/'),
    );

    fs::write(avd_dir.join("config.ini"), config_ini)
        .map_err(|e| format!("Không ghi được config.ini: {}", e))?;

    Ok(AvdConfig {
        avd_name: clean_name.to_string(),
        cpu_cores: 2,
        ram_mb: 2048,
        width: 720,
        height: 1600,
        density: 320,
        gpu_mode: "angle_indirect".to_string(),
        data_partition_mb: 8192,
        fast_boot: true,
    })
}
