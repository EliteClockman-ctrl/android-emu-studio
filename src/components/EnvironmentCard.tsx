import { CheckCircle2, AlertTriangle, RefreshCw, FolderSearch } from 'lucide-react';
import { useEmulatorStore } from '../stores/useEmulatorStore';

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
  const envReport = useEmulatorStore((s) => s.envReport);
  const checkingEnv = useEmulatorStore((s) => s.checkingEnv);
  const customSdkPath = useEmulatorStore((s) => s.customSdkPath);
  const setCustomSdkPath = useEmulatorStore((s) => s.setCustomSdkPath);
  const refreshEnvironment = useEmulatorStore((s) => s.refreshEnvironment);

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
    </section>
  );
}
