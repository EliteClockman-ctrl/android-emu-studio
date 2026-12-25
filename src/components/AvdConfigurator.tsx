import { Save, Sliders } from 'lucide-react';
import { useEmulatorStore } from '../stores/useEmulatorStore';

const RESOLUTION_PRESETS = [
  { label: 'Phone FHD+ (1080×2400 · 420dpi)', width: 1080, height: 2400, density: 420 },
  { label: 'Phone HD+ nhẹ RAM (720×1600 · 320dpi)', width: 720, height: 1600, density: 320 },
  { label: 'Tablet (1920×1200 · 280dpi)', width: 1920, height: 1200, density: 280 },
];

export function AvdConfigurator() {
  const envReport = useEmulatorStore((s) => s.envReport);
  const selectedAvd = useEmulatorStore((s) => s.selectedAvd);
  const avdConfig = useEmulatorStore((s) => s.avdConfig);
  const savingConfig = useEmulatorStore((s) => s.savingConfig);
  const coldBoot = useEmulatorStore((s) => s.coldBoot);
  const status = useEmulatorStore((s) => s.vmState.status);

  const selectAvd = useEmulatorStore((s) => s.selectAvd);
  const updateAvdConfigDraft = useEmulatorStore((s) => s.updateAvdConfigDraft);
  const saveAvdConfig = useEmulatorStore((s) => s.saveAvdConfig);
  const setColdBoot = useEmulatorStore((s) => s.setColdBoot);

  const isRunning = status !== 'stopped' && status !== 'error';

  return (
    <section className="rounded-2xl bg-[#111115] p-4 ring-1 ring-white/10">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">2. Cấu hình Máy ảo (AVD config.ini)</h2>
        </div>
        {avdConfig && (
          <button
            disabled={isRunning || savingConfig}
            onClick={() => void saveAvdConfig()}
            className="flex items-center gap-1.5 rounded-lg bg-emerald-500/20 px-2.5 py-1 text-xs font-medium text-emerald-300 ring-1 ring-emerald-500/30 hover:bg-emerald-500/30 disabled:opacity-40"
          >
            <Save className="h-3.5 w-3.5" />
            {savingConfig ? 'Đang lưu...' : 'Lưu config.ini'}
          </button>
        )}
      </div>

      <div className="mt-3 space-y-3">
        <div>
          <label className="mb-1 block text-[11px] text-zinc-400">Chọn máy ảo (AVD)</label>
          <select
            disabled={isRunning}
            value={selectedAvd}
            onChange={(e) => void selectAvd(e.target.value)}
            className="w-full rounded-lg bg-black/50 px-3 py-2 text-xs text-zinc-100 ring-1 ring-white/10 focus:outline-none focus:ring-emerald-500/60 disabled:opacity-50"
          >
            {(!envReport || envReport.avds.length === 0) && (
              <option value="">Chưa có AVD — hãy chạy setup-android-sdk.ps1</option>
            )}
            {envReport?.avds.map((avd) => (
              <option key={avd} value={avd}>
                {avd}
              </option>
            ))}
          </select>
        </div>

        {avdConfig && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">
                  Số nhân CPU ({avdConfig.cpuCores} cores)
                </label>
                <select
                  disabled={isRunning}
                  value={avdConfig.cpuCores}
                  onChange={(e) => updateAvdConfigDraft({ cpuCores: Number(e.target.value) })}
                  className="w-full rounded-lg bg-black/50 px-2.5 py-1.5 text-xs text-zinc-100 ring-1 ring-white/10"
                >
                  {[2, 4, 6].map((c) => (
                    <option key={c} value={c}>
                      {c} Cores
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">
                  Dung lượng RAM ({avdConfig.ramMb} MB)
                </label>
                <select
                  disabled={isRunning}
                  value={avdConfig.ramMb}
                  onChange={(e) => updateAvdConfigDraft({ ramMb: Number(e.target.value) })}
                  className="w-full rounded-lg bg-black/50 px-2.5 py-1.5 text-xs text-zinc-100 ring-1 ring-white/10"
                >
                  {[2048, 3072, 4096, 6144].map((r) => (
                    <option key={r} value={r}>
                      {r} MB ({(r / 1024).toFixed(r % 1024 === 0 ? 0 : 1)} GB)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">Độ phân giải</label>
                <select
                  disabled={isRunning}
                  value={`${avdConfig.width}x${avdConfig.height}`}
                  onChange={(e) => {
                    const preset = RESOLUTION_PRESETS.find(
                      (p) => `${p.width}x${p.height}` === e.target.value
                    );
                    if (preset) {
                      updateAvdConfigDraft({
                        width: preset.width,
                        height: preset.height,
                        density: preset.density,
                      });
                    }
                  }}
                  className="w-full rounded-lg bg-black/50 px-2.5 py-1.5 text-xs text-zinc-100 ring-1 ring-white/10"
                >
                  {RESOLUTION_PRESETS.map((p) => (
                    <option key={p.label} value={`${p.width}x${p.height}`}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">Chế độ GPU</label>
                <select
                  disabled={isRunning}
                  value={avdConfig.gpuMode}
                  onChange={(e) => updateAvdConfigDraft({ gpuMode: e.target.value })}
                  className="w-full rounded-lg bg-black/50 px-2.5 py-1.5 text-xs text-zinc-100 ring-1 ring-white/10"
                >
                  <option value="auto">auto (Khuyên dùng)</option>
                  <option value="angle_indirect">angle_indirect (DirectX/ANGLE)</option>
                  <option value="host">host (OpenGL/Vulkan trực tiếp)</option>
                  <option value="swiftshader_indirect">swiftshader_indirect (Dự phòng CPU)</option>
                </select>
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs text-zinc-300">
              <input
                type="checkbox"
                disabled={isRunning}
                checked={coldBoot}
                onChange={(e) => setColdBoot(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-emerald-500"
              />
              <span>Ép Cold Boot (-no-snapshot-load) cho lần khởi động tiếp theo</span>
            </label>
          </>
        )}
      </div>
    </section>
  );
}
