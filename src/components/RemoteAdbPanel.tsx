import { CheckCircle2, Info, RefreshCw, FolderSearch, PlugZap, Download, XCircle } from 'lucide-react';
import { useEmulatorStore } from '../stores/useEmulatorStore';
import { isTauriRuntime } from '../lib/tauriBridge';

export function RemoteAdbPanel() {
  const adbReport = useEmulatorStore((s) => s.adbReport);
  const checkingAdb = useEmulatorStore((s) => s.checkingAdb);
  const customAdbPath = useEmulatorStore((s) => s.customAdbPath);
  const remoteTarget = useEmulatorStore((s) => s.remoteTarget);
  const status = useEmulatorStore((s) => s.vmState.status);
  const sdkProgress = useEmulatorStore((s) => s.sdkProgress);

  const setCustomAdbPath = useEmulatorStore((s) => s.setCustomAdbPath);
  const setRemoteTarget = useEmulatorStore((s) => s.setRemoteTarget);
  const refreshAdbClient = useEmulatorStore((s) => s.refreshAdbClient);
  const installAndroidOs = useEmulatorStore((s) => s.installAndroidOs);
  const cancelInstallAndroidOs = useEmulatorStore((s) => s.cancelInstallAndroidOs);

  const isActive = status !== 'stopped' && status !== 'error';
  const isBrowserPreview = !isTauriRuntime();
  const isDownloadingAdb =
    sdkProgress?.mode === 'platform_tools' &&
    ['checking', 'downloading', 'verifying', 'extracting'].includes(sdkProgress.status);

  return (
    <>
      <section className="rounded-2xl bg-[#111115] p-4 ring-1 ring-white/10">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-white">
              1. Chế độ Remote / ADB Client
            </h2>
            <p className="text-[11px] text-zinc-400">
              Không cần VT-x, WHPX hay Android SDK 1.5 GB — chỉ cần adb.exe rời (~6 MB)
            </p>
          </div>
          <button
            onClick={() => void refreshAdbClient()}
            disabled={checkingAdb}
            className="flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-medium text-zinc-100 transition hover:bg-white/15 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checkingAdb ? 'animate-spin' : ''}`} />
            Quét lại
          </button>
        </div>

        <div className="mt-3 flex gap-2">
          <div className="relative flex-1">
            <FolderSearch className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-500" />
            <input
              type="text"
              value={customAdbPath}
              onChange={(e) => setCustomAdbPath(e.target.value)}
              placeholder="Đường dẫn adb.exe hoặc thư mục platform-tools (tùy chọn)"
              className="w-full rounded-lg bg-black/40 py-1.5 pl-8 pr-3 text-xs text-zinc-200 placeholder:text-zinc-500 ring-1 ring-white/10 focus:outline-none focus:ring-emerald-500/60"
            />
          </div>
          <button
            onClick={() => void refreshAdbClient()}
            className="rounded-lg bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300 ring-1 ring-emerald-500/30 hover:bg-emerald-500/25"
          >
            Áp dụng
          </button>
        </div>

        <div className="mt-3 space-y-2">
          <div className="flex items-start justify-between gap-2.5 rounded-xl bg-white/[0.03] px-3 py-2.5 ring-1 ring-white/5">
            <div className="flex min-w-0 items-start gap-2.5">
              {adbReport?.adbReady ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              ) : (
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
              )}
              <div className="min-w-0">
                <p className="text-xs font-medium text-zinc-200">
                  {adbReport?.adbReady ? 'ADB Client sẵn sàng' : 'Trạng thái ADB Client'}
                </p>
                <p
                  className="truncate text-[11px] text-zinc-400"
                  title={adbReport?.adbPath ?? ''}
                >
                  {adbReport?.adbReady
                    ? `${adbReport.adbVersion ?? 'adb'} · ${adbReport.adbPath}`
                    : isBrowserPreview
                      ? 'Đang xem trước UI bằng trình duyệt (`npm run dev`). Chạy bản .exe Tauri để tải/gọi adb.exe.'
                      : 'Chưa có adb.exe — bấm nút bên cạnh để tải thẳng từ Google (~6 MB).'}
                </p>
              </div>
            </div>
            {!adbReport?.adbReady && !isDownloadingAdb && (
              <button
                type="button"
                onClick={() => void installAndroidOs('platform_tools')}
                className="flex shrink-0 items-center gap-1 rounded-lg bg-sky-500/20 px-2.5 py-1.5 text-[11px] font-medium text-sky-300 ring-1 ring-sky-500/30 hover:bg-sky-500/30"
              >
                <Download className="h-3 w-3" />
                Tải ADB (~6 MB)
              </button>
            )}
            {isDownloadingAdb && (
              <button
                type="button"
                onClick={() => void cancelInstallAndroidOs()}
                className="flex shrink-0 items-center gap-1 rounded-lg bg-rose-500/20 px-2.5 py-1.5 text-[11px] font-medium text-rose-300 ring-1 ring-rose-500/30 hover:bg-rose-500/30"
              >
                <XCircle className="h-3 w-3" />
                Hủy
              </button>
            )}
          </div>

          {isDownloadingAdb && sdkProgress && (
            <div className="rounded-xl bg-black/40 px-3 py-2 ring-1 ring-white/10">
              <div className="mb-1 flex justify-between text-[11px] text-zinc-300">
                <span>{sdkProgress.title}</span>
                <span>{Math.round(sdkProgress.progress * 100)}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-sky-400 transition-all"
                  style={{ width: `${Math.round(sdkProgress.progress * 100)}%` }}
                />
              </div>
              <p className="mt-1 truncate text-[10px] text-zinc-400">{sdkProgress.detail}</p>
            </div>
          )}
        </div>
      </section>

      <section className="rounded-2xl bg-[#111115] p-4 ring-1 ring-white/10">
        <div className="flex items-center gap-2">
          <PlugZap className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">
            2. Thiết bị / Cloud ADB (Redroid / TCP / USB)
          </h2>
        </div>

        <div className="mt-3 space-y-3">
          <div>
            <label className="mb-1 block text-[11px] text-zinc-400">
              Địa chỉ host:port hoặc serial thiết bị
            </label>
            <input
              type="text"
              disabled={isActive}
              value={remoteTarget}
              onChange={(e) => setRemoteTarget(e.target.value)}
              placeholder="127.0.0.1:5555"
              className="w-full rounded-lg bg-black/50 px-3 py-2 font-mono text-xs text-zinc-100 ring-1 ring-white/10 focus:outline-none focus:ring-emerald-500/60 disabled:opacity-50"
            />
          </div>

          {adbReport && adbReport.devices.length > 0 && (
            <div>
              <p className="mb-1.5 text-[11px] text-zinc-400">
                Thiết bị đang online qua ADB:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {adbReport.devices.map((serial) => (
                  <button
                    key={serial}
                    type="button"
                    disabled={isActive}
                    onClick={() => setRemoteTarget(serial)}
                    className={`rounded-lg px-2.5 py-1 font-mono text-[11px] ring-1 transition disabled:opacity-40 ${
                      remoteTarget === serial
                        ? 'bg-emerald-500/20 text-emerald-300 ring-emerald-500/40'
                        : 'bg-white/[0.04] text-zinc-300 ring-white/10 hover:bg-white/10'
                    }`}
                  >
                    {serial}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-xl bg-sky-500/[0.06] px-3 py-2 text-[11px] leading-relaxed text-sky-200/90 ring-1 ring-sky-500/20">
            Mẹo dev nhẹ máy: Khi chỉnh sửa giao diện React từ Phase 2–6, chỉ cần chạy{' '}
            <code className="rounded bg-black/40 px-1 py-0.5 font-mono text-sky-300">
              npm run dev
            </code>{' '}
            trên trình duyệt. Việc build <code className="font-mono">.exe</code> và test QEMU2
            headless đã được tách sang GitHub Actions.
          </div>
        </div>
      </section>
    </>
  );
}
