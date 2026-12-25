import { Minus, Square, X, Cpu } from 'lucide-react';
import { windowControls } from '../lib/tauriBridge';
import { useEmulatorStore } from '../stores/useEmulatorStore';

const STATUS_BADGE: Record<string, { label: string; dot: string }> = {
  stopped: { label: 'Stopped', dot: 'bg-zinc-500' },
  checking: { label: 'Checking', dot: 'bg-amber-400 animate-pulse' },
  starting: { label: 'Spawning QEMU', dot: 'bg-sky-400 animate-pulse' },
  waitingAdb: { label: 'Waiting ADB', dot: 'bg-sky-400 animate-pulse' },
  bootingAndroid: { label: 'Booting Android', dot: 'bg-emerald-400 animate-pulse' },
  online: { label: 'ADB Online', dot: 'bg-emerald-500' },
  stopping: { label: 'Stopping', dot: 'bg-amber-400 animate-pulse' },
  error: { label: 'Error', dot: 'bg-rose-500' },
};

export function TitleBar() {
  const mode = useEmulatorStore((s) => s.mode);
  const setMode = useEmulatorStore((s) => s.setMode);
  const status = useEmulatorStore((s) => s.vmState.status);
  const avdName = useEmulatorStore((s) => s.vmState.avdName);
  const badge = STATUS_BADGE[status] ?? STATUS_BADGE.stopped;
  const isBusy = status !== 'stopped' && status !== 'error';

  return (
    <header
      data-tauri-drag-region
      className="flex h-9 shrink-0 select-none items-center justify-between border-b border-white/10 bg-[#0d0d10] px-3 text-xs"
    >
      <div data-tauri-drag-region className="flex items-center gap-2.5">
        <div className="flex h-4 w-4 items-center justify-center rounded bg-emerald-500/20 text-emerald-400">
          <Cpu className="h-3 w-3" />
        </div>
        <span data-tauri-drag-region className="font-semibold tracking-tight text-zinc-200">
          Android Emu Studio
        </span>

        <div className="ml-1 flex items-center rounded-lg bg-white/[0.04] p-0.5 ring-1 ring-white/10">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => setMode('remote')}
            className={`rounded-md px-2 py-0.5 text-[10px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
              mode === 'remote'
                ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/30'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Remote / ADB Client
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => setMode('local')}
            className={`rounded-md px-2 py-0.5 text-[10px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
              mode === 'local'
                ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/30'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Local QEMU2
          </button>
        </div>

        <div className="ml-1 flex items-center gap-1.5 rounded-full bg-white/[0.04] px-2 py-0.5 text-[11px] text-zinc-300">
          <span className={`h-1.5 w-1.5 rounded-full ${badge.dot}`} />
          <span>{badge.label}</span>
          {avdName && status !== 'stopped' && (
            <span className="text-zinc-500">· {avdName}</span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1">
        <button
          onClick={() => void windowControls.minimize()}
          className="flex h-6 w-7 items-center justify-center rounded text-zinc-400 transition hover:bg-white/10 hover:text-white"
          title="Thu nhỏ"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={() => void windowControls.toggleMaximize()}
          className="flex h-6 w-7 items-center justify-center rounded text-zinc-400 transition hover:bg-white/10 hover:text-white"
          title="Phóng to / Khôi phục"
        >
          <Square className="h-3 w-3" />
        </button>
        <button
          onClick={() => void windowControls.close()}
          className="flex h-6 w-7 items-center justify-center rounded text-zinc-400 transition hover:bg-rose-500/80 hover:text-white"
          title="Đóng (tự tắt sạch QEMU)"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
