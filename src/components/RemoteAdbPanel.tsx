import { CheckCircle2, Info, RefreshCw, FolderSearch, PlugZap } from 'lucide-react';
import { useEmulatorStore } from '../stores/useEmulatorStore';
import { isTauriRuntime } from '../lib/tauriBridge';

export function RemoteAdbPanel() {
  const adbReport = useEmulatorStore((s) => s.adbReport);
  const checkingAdb = useEmulatorStore((s) => s.checkingAdb);
  const customAdbPath = useEmulatorStore((s) => s.customAdbPath);
  const remoteTarget = useEmulatorStore((s) => s.remoteTarget);
  const status = useEmulatorStore((s) => s.vmState.status);

  const setCustomAdbPath = useEmulatorStore((s) => s.setCustomAdbPath);
  const setRemoteTarget = useEmulatorStore((s) => s.setRemoteTarget);
  const refreshAdbClient = useEmulatorStore((s) => s.refreshAdbClient);

  const isActive = status !== 'stopped' && status !== 'error';
  const isBrowserPreview = !isTauriRuntime();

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

        <div className="mt-3">
          <div className="flex items-start gap-2.5 rounded-xl bg-white/[0.03] px-3 py-2.5 ring-1 ring-white/5">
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
                    ? 'Đang xem trước UI bằng trình duyệt (`npm run dev`). Chạy bản .exe Tauri để gọi adb.exe.'
                    : 'Chưa dò thấy adb.exe. Giải nén platform-tools rời (~6 MB) vào D:\\platform-tools hoặc nhập đường dẫn ở trên.'}
              </p>
            </div>
          </div>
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
