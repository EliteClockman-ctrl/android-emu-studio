import { useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  FolderSearch,
  Download,
  XCircle,
  Plus,
} from 'lucide-react';
import { useEmulatorStore } from '../stores/useEmulatorStore';
import type { AndroidApiLevel, OsImageMode } from '../types/emulator';

type ImageChoice = Exclude<OsImageMode, 'platform_tools'>;

const ANDROID_VERSION_OPTIONS: { value: AndroidApiLevel; label: string }[] = [
  { value: '37.2', label: 'Android 17 (Mới nhất · API 37.2)' },
  { value: '36', label: 'Android 16 (API 36)' },
  { value: '35', label: 'Android 15 (API 35)' },
  { value: '34', label: 'Android 14 (Nhẹ RAM · API 34)' },
];

const OS_IMAGE_OPTIONS: { value: ImageChoice; label: string }[] = [
  { value: 'playstore', label: 'Google Play (CH Play)' },
  { value: 'root', label: 'Root (google_apis)' },
  { value: 'android_tv', label: 'Android TV 14' },
  { value: 'google_tv', label: 'Google TV 14' },
];

function CheckRow({
  label,
  ok,
  detail,
}: {
  label: string;
  ok: boolean;
  detail: string;
}) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-xl bg-white/[0.03] px-3 py-2 ring-1 ring-white/5">
      <div className="flex items-start gap-2.5 min-w-0">
        {ok ? (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
        ) : (
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        )}
        <div className="min-w-0">
          <p className="text-xs font-medium text-zinc-200">{label}</p>
          <p className="truncate text-[11px] text-zinc-400" title={detail}>
            {detail}
          </p>
        </div>
      </div>
    </div>
  );
}

export function EnvironmentCard() {
  const [imageMode, setImageMode] = useState<ImageChoice>('playstore');
  const envReport = useEmulatorStore((s) => s.envReport);
  const checkingEnv = useEmulatorStore((s) => s.checkingEnv);
  const customSdkPath = useEmulatorStore((s) => s.customSdkPath);
  const selectedApiLevel = useEmulatorStore((s) => s.selectedApiLevel);
  const setSelectedApiLevel = useEmulatorStore((s) => s.setSelectedApiLevel);
  const installedOs = useEmulatorStore((s) => s.installedOs);
  const sdkProgress = useEmulatorStore((s) => s.sdkProgress);
  const setCustomSdkPath = useEmulatorStore((s) => s.setCustomSdkPath);
  const refreshEnvironment = useEmulatorStore((s) => s.refreshEnvironment);
  const installAndroidOs = useEmulatorStore((s) => s.installAndroidOs);
  const cancelInstallAndroidOs = useEmulatorStore((s) => s.cancelInstallAndroidOs);
  const createAvd = useEmulatorStore((s) => s.createAvd);

  const isInstalling = Boolean(
    sdkProgress &&
      ['checking', 'downloading', 'verifying', 'extracting'].includes(sdkProgress.status)
  );
  const selectedOsInstalled = Boolean(
    installedOs &&
      ((imageMode === 'playstore' && installedOs.playstore) ||
        (imageMode === 'root' && installedOs.root) ||
        (imageMode === 'android_tv' && installedOs.androidTv) ||
        (imageMode === 'google_tv' && installedOs.googleTv))
  );

  return (
    <section className="rounded-2xl bg-[#111115] p-4 ring-1 ring-white/10">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-white">1. Kiểm tra Hạ tầng &amp; WHPX</h2>
          <p className="text-[11px] text-zinc-400">
            Ảo hóa phần cứng, Android SDK, ADB và QEMU2 Emulator
          </p>
        </div>
        <button
          onClick={() => void refreshEnvironment()}
          disabled={checkingEnv}
          className="flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-medium text-zinc-100 transition hover:bg-white/15 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${checkingEnv ? 'animate-spin' : ''}`} />
          Quét lại
        </button>
      </div>

      <div className="mt-3 flex gap-2">
        <div className="relative flex-1">
          <FolderSearch className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-500" />
          <input
            type="text"
            value={customSdkPath}
            onChange={(e) => setCustomSdkPath(e.target.value)}
            placeholder="Đường dẫn SDK tùy chọn (để trống = tự dò ANDROID_HOME)"
            className="w-full rounded-lg bg-black/40 py-1.5 pl-8 pr-3 text-xs text-zinc-200 placeholder:text-zinc-500 ring-1 ring-white/10 focus:outline-none focus:ring-emerald-500/60"
          />
        </div>
        <button
          onClick={() => void refreshEnvironment()}
          className="rounded-lg bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300 ring-1 ring-emerald-500/30 hover:bg-emerald-500/25"
        >
          Áp dụng
        </button>
      </div>

      {envReport && (
        <div className="mt-3 grid grid-cols-1 gap-2">
          <CheckRow
            label="Gia tốc ảo hóa (WHPX / AEHD)"
            ok={envReport.accelReady}
            detail={envReport.accelDetail}
          />
          <CheckRow
            label="Android SDK &amp; ADB / Emulator"
            ok={Boolean(envReport.adbPath && envReport.emulatorPath)}
            detail={
              envReport.sdkPath ??
              'Chưa tìm thấy SDK — chạy: powershell -ExecutionPolicy Bypass -File .\scripts\setup-android-sdk.ps1'
            }
          />
          <CheckRow
            label="Phần cứng máy chủ (VT-x &amp; RAM)"
            ok={envReport.virtualizationFirmware !== false && envReport.totalRamMb >= 7500}
            detail={
              envReport.totalRamMb > 0
                ? `VT-x: ${
                    envReport.virtualizationFirmware === true
                      ? 'Đã bật'
                      : envReport.virtualizationFirmware === false
                        ? 'Chưa bật trong BIOS'
                        : 'Không xác định'
                  } · RAM khả dụng: ${envReport.freeRamMb} / ${envReport.totalRamMb} MB`
                : 'Chạy qua Tauri Desktop để đọc thông số Windows'
            }
          />
        </div>
      )}

      {/* Compact OS Downloader (zero JDK / sdkmanager) */}
      <div className="mt-3 rounded-xl bg-black/35 p-3 ring-1 ring-white/10">
        <p className="mb-2 text-[11px] font-medium text-zinc-200">
          Tải Hệ điều hành Android trực tiếp từ Google (Không cần JDK)
        </p>
        <div className="mb-2">
          <select
            disabled={isInstalling || imageMode === 'android_tv' || imageMode === 'google_tv'}
            value={selectedApiLevel}
            onChange={(e) => setSelectedApiLevel(e.target.value as AndroidApiLevel)}
            className="w-full rounded-lg bg-black/60 px-2.5 py-1.5 text-xs text-zinc-100 ring-1 ring-white/10 focus:outline-none focus:ring-emerald-500/60 disabled:opacity-50"
          >
            {ANDROID_VERSION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex gap-2">
          <select
            disabled={isInstalling}
            value={imageMode}
            onChange={(e) => setImageMode(e.target.value as ImageChoice)}
            className="min-w-0 flex-1 rounded-lg bg-black/60 px-2.5 py-1.5 text-xs text-zinc-100 ring-1 ring-white/10 focus:outline-none focus:ring-emerald-500/60 disabled:opacity-50"
          >
            {OS_IMAGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {isInstalling ? (
            <button
              type="button"
              onClick={() => void cancelInstallAndroidOs()}
              className="flex shrink-0 items-center gap-1 rounded-lg bg-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-300 ring-1 ring-rose-500/30 hover:bg-rose-500/30"
            >
              <XCircle className="h-3.5 w-3.5" />
              Hủy
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void installAndroidOs(imageMode)}
              className="flex shrink-0 items-center gap-1 rounded-lg bg-emerald-500/20 px-3 py-1.5 text-xs font-medium text-emerald-300 ring-1 ring-emerald-500/30 hover:bg-emerald-500/30"
            >
              <Download className="h-3.5 w-3.5" />
              {selectedOsInstalled ? 'Kiểm tra / Tải lại' : 'Tải & Cài OS'}
            </button>
          )}
        </div>

        {selectedOsInstalled && !isInstalling && (
          <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-emerald-300">
            <span>
              Đã có ảnh {OS_IMAGE_OPTIONS.find((o) => o.value === imageMode)?.label} (API{' '}
              {imageMode === 'android_tv' || imageMode === 'google_tv' ? '34' : selectedApiLevel})
            </span>
            <button
              type="button"
              onClick={() => {
                const apiTag = (
                  imageMode === 'android_tv' || imageMode === 'google_tv'
                    ? '34'
                    : selectedApiLevel
                ).replace('.', '_');
                void createAvd(
                  `AES_A${apiTag}_${imageMode}_${(envReport?.avds.length ?? 0) + 1}`,
                  imageMode
                );
              }}
              className="flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-medium text-zinc-100 hover:bg-white/15"
            >
              <Plus className="h-3 w-3" />
              Tạo AVD
            </button>
          </div>
        )}

        {sdkProgress && sdkProgress.status !== 'idle' && (
          <div className="mt-2.5 space-y-1">
            <div className="flex items-center justify-between text-[11px] text-zinc-300">
              <span className="truncate pr-2">{sdkProgress.title}</span>
              <span className="shrink-0 font-mono">
                {Math.round(sdkProgress.progress * 100)}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className={`h-full rounded-full transition-all ${
                  sdkProgress.status === 'error'
                    ? 'bg-rose-400'
                    : sdkProgress.status === 'done'
                      ? 'bg-emerald-400'
                      : 'bg-sky-400'
                }`}
                style={{ width: `${Math.round(sdkProgress.progress * 100)}%` }}
              />
            </div>
            <p className="truncate text-[10px] text-zinc-400" title={sdkProgress.detail}>
              {sdkProgress.detail}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
