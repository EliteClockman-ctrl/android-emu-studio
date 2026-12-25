<#
.SYNOPSIS
  Cai dat toi gian Android Command-Line Tools, Emulator (QEMU2), ADB va Android 14 x86_64
  de chay Phase 1 ma KHONG can cai Android Studio nang ne.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\setup-android-sdk.ps1
  powershell -ExecutionPolicy Bypass -File .\scripts\setup-android-sdk.ps1 -SdkDir "D:\Android\Sdk" -AvdName "AndroidEmu_A14"
#>

param(
    [string]$SdkDir = $(if (Test-Path "D:\") { "D:\Android\Sdk" } else { "$env:LOCALAPPDATA\Android\Sdk" }),
    [string]$AvdName = "AndroidEmu_A14",
    [string]$SystemImage = "system-images;android-34;google_apis;x86_64"
)

$ErrorActionPreference = "Stop"

Write-Host "=========================================================" -ForegroundColor Cyan
Write-Host "  Android Emu Studio - Phase 1 Minimal SDK Bootstrapper  " -ForegroundColor Cyan
Write-Host "=========================================================" -ForegroundColor Cyan

# 1. Kiem tra Java (can JDK 17+ cho sdkmanager/avdmanager)
Write-Host "`n[1/6] Kiem tra Java (JDK 17+)..." -ForegroundColor Yellow
$javaCmd = Get-Command java -ErrorAction SilentlyContinue
if (-not $javaCmd) {
    Write-Host "LOI: Khong tim thay 'java' trong PATH." -ForegroundColor Red
    Write-Host "Hay cai JDK 17 hoac JDK 21 (Adoptium Temurin) roi chay lai script nay." -ForegroundColor Red
    exit 1
}
java -version

# 2. Kiem tra ao hoa phan cung VT-x / AMD-V
Write-Host "`n[2/6] Kiem tra ao hoa phan cung & RAM..." -ForegroundColor Yellow
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$cs  = Get-CimInstance Win32_ComputerSystem
$totalRamGb = [math]::Round($cs.TotalPhysicalMemory / 1GB, 1)
Write-Host "CPU: $($cpu.Name)"
Write-Host "VT-x / AMD-V Firmware Enabled: $($cpu.VirtualizationFirmwareEnabled)"
Write-Host "Tong RAM: $totalRamGb GB"
if ($cpu.VirtualizationFirmwareEnabled -ne $true) {
    Write-Host "CANH BAO: Ao hoa VT-x/AMD-V co the chua bat trong BIOS!" -ForegroundColor DarkYellow
}

# 3. Tai Android Command-Line Tools moi nhat
Write-Host "`n[3/6] Chuan bi thu muc SDK tai: $SdkDir" -ForegroundColor Yellow
$cmdlineLatest = Join-Path $SdkDir "cmdline-tools\latest"
$sdkManagerBat = Join-Path $cmdlineLatest "bin\sdkmanager.bat"

if (-not (Test-Path $sdkManagerBat)) {
    New-Item -ItemType Directory -Force -Path (Join-Path $SdkDir "cmdline-tools") | Out-Null

    $downloadUrl = "https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip"
    try {
        $page = Invoke-WebRequest -Uri "https://developer.android.com/studio" -UseBasicParsing -TimeoutSec 15
        if ($page.Content -match "https://dl\.google\.com/android/repository/commandlinetools-win-\d+_latest\.zip") {
            $downloadUrl = $Matches[0]
        }
    } catch {
        Write-Host "Dung URL du phong cho cmdline-tools..." -ForegroundColor DarkYellow
    }

    $zipFile = Join-Path $env:TEMP "android-cmdline-tools.zip"
    $extractTmp = Join-Path $env:TEMP "android-cmdline-extract"

    Write-Host "Dang tai: $downloadUrl"
    Invoke-WebRequest -Uri $downloadUrl -OutFile $zipFile -UseBasicParsing

    if (Test-Path $extractTmp) { Remove-Item -Recurse -Force $extractTmp }
    Expand-Archive -Path $zipFile -DestinationPath $extractTmp -Force

    if (Test-Path $cmdlineLatest) { Remove-Item -Recurse -Force $cmdlineLatest }
    Move-Item -Path (Join-Path $extractTmp "cmdline-tools") -Destination $cmdlineLatest

    Remove-Item -Force $zipFile -ErrorAction SilentlyContinue
    Remove-Item -Recurse -Force $extractTmp -ErrorAction SilentlyContinue
    Write-Host "Da giai nen cmdline-tools thanh cong!" -ForegroundColor Green
} else {
    Write-Host "Da co san cmdline-tools, bo qua buoc tai." -ForegroundColor Green
}

# Cap nhat bien moi truong trong phien hien tai va User-level
$env:ANDROID_HOME = $SdkDir
$env:ANDROID_SDK_ROOT = $SdkDir
[Environment]::SetEnvironmentVariable("ANDROID_HOME", $SdkDir, "User")
[Environment]::SetEnvironmentVariable("ANDROID_SDK_ROOT", $SdkDir, "User")

# 4. Cai dat platform-tools, emulator va system image Android 14 x86_64
Write-Host "`n[4/6] Dang chap nhan giay phep & tai platform-tools + emulator + Android 14 (~1.5GB)..." -ForegroundColor Yellow
(1..30 | ForEach-Object { "y" }) | & $sdkManagerBat "--sdk_root=$SdkDir" "--licenses" | Out-Null

& $sdkManagerBat "--sdk_root=$SdkDir" `
    "platform-tools" `
    "emulator" `
    "platforms;android-34" `
    "$SystemImage"

# 5. Kiem tra gia toc WHPX / AEHD bang chinh emulator.exe
Write-Host "`n[5/6] Kiem tra tang toc ao hoa (emulator -accel-check)..." -ForegroundColor Yellow
$emulatorExe = Join-Path $SdkDir "emulator\emulator.exe"
if (Test-Path $emulatorExe) {
    & $emulatorExe -accel-check
}

# 6. Tao AVD mac dinh toi uu cho laptop
Write-Host "`n[6/6] Tao may ao mac dinh: $AvdName" -ForegroundColor Yellow
$avdManagerBat = Join-Path $cmdlineLatest "bin\avdmanager.bat"
$avdDir = Join-Path $env:USERPROFILE ".android\avd\$AvdName.avd"

if (-not (Test-Path $avdDir)) {
    "no" | & $avdManagerBat create avd `
        --name $AvdName `
        --package $SystemImage `
        --device "pixel_6" `
        --force
}

$configIni = Join-Path $avdDir "config.ini"
if (Test-Path $configIni) {
    $ramMb = if ($totalRamGb -ge 15) { 4096 } else { 2048 }
    $cores = if ($totalRamGb -ge 15) { 4 } else { 2 }
    $overrides = @{
        "hw.cpu.ncore"             = "$cores"
        "hw.ramSize"               = "$ramMb"
        "hw.lcd.width"             = "1080"
        "hw.lcd.height"            = "2400"
        "hw.lcd.density"           = "420"
        "hw.gpu.enabled"           = "yes"
        "hw.gpu.mode"              = "auto"
        "hw.keyboard"              = "yes"
        "hw.audioInput"            = "yes"
        "hw.audioOutput"           = "yes"
        "disk.dataPartition.size"  = "4096M"
        "fastboot.forceColdBoot"   = "no"
        "fastboot.forceFastBoot"   = "yes"
    }

    $lines = Get-Content $configIni
    foreach ($key in $overrides.Keys) {
        $val = $overrides[$key]
        $pattern = "^$([regex]::Escape($key))\s*="
        if ($lines -match $pattern) {
            $lines = $lines -replace "$pattern.*", "$key=$val"
        } else {
            $lines += "$key=$val"
        }
    }
    Set-Content -Path $configIni -Value $lines -Encoding UTF8
    Write-Host "Da toi uu $configIni (CPU: $cores cores, RAM: ${ramMb}MB, 1080x2400 @420dpi)" -ForegroundColor Green
}

Write-Host "`nHOAN TAT! Hay mo lai Terminal de bien ANDROID_HOME co hieu luc, sau do chay:" -ForegroundColor Cyan
Write-Host "  npm install" -ForegroundColor White
Write-Host "  npm run tauri dev" -ForegroundColor White
