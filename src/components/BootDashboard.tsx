import { useEffect, useRef, useState } from 'react';
import {
  Play,
  Square,
  RotateCcw,
  Terminal,
  Trash2,
  CheckCircle2,
  Loader2,
  Smartphone,
  PlugZap,
  Unplug,
  SlidersHorizontal,
} from 'lucide-react';
import { useEmulatorStore } from '../stores/useEmulatorStore';
import { DeviceViewport } from './DeviceViewport';

const LOCAL_STEPS = [
  { id: 'starting', label: 'Khởi chạy QEMU2 Headless' },
  { id: 'waitingAdb', label: 'Kết nối ADB Daemon' },
  { id: 'bootingAndroid', label: 'Khởi động nhân Android' },
  { id: 'online', label: 'Hệ điều hành Online' },
] as const;

const REMOTE_STEPS = [
  { id: 'starting', label: 'Chuẩn bị ADB Client' },
  { id: 'waitingAdb', label: 'Kết nối TCP / USB' },
  { id: 'bootingAndroid', label: 'Đọc thông số thiết bị' },
  { id: 'online', label: 'Remote ADB Online' },
] as const;

const STEP_RANK: Record<string, number> = {
  stopped: -1,
  error: -1,
  checking: 0,
  starting: 0,
  waitingAdb: 1,
  bootingAndroid: 2,
  online: 3,
  stopping: -1,
};

export function BootDashboard() {
  const mode = useEmulatorStore((s) => s.mode);
  const vmState = useEmulatorStore((s) => s.vmState);
  const selectedAvd = useEmulatorStore((s) => s.selectedAvd);
  const remoteTarget = useEmulatorStore((s) => s.remoteTarget);
  const logs = useEmulatorStore((s) => s.logs);
  const startVm = useEmulatorStore((s) => s.startVm);
  const stopVm = useEmulatorStore((s) => s.stopVm);
  const rebootVm = useEmulatorStore((s) => s.rebootVm);
  const connectRemote = useEmulatorStore((s) => s.connectRemote);
  const disconnectRemote = useEmulatorStore((s) => s.disconnectRemote);
  const clearLogs = useEmulatorStore((s) => s.clearLogs);
  const screenStreaming = useEmulatorStore((s) => s.screenStreaming);
  const headless = useEmulatorStore((s) => s.headless);

  const [activeTab, setActiveTab] = useState<'control' | 'screen'>('control');
  const prevStatusRef = useRef(vmState.status);
  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prev = prevStatusRef.current;
    prevStatusRef.current = vmState.status;
    const canAutoSwitch = mode === 'remote' || headless;
    if (prev !== 'online' && vmState.status === 'online' && canAutoSwitch) {
      setActiveTab('screen');
    }
  }, [vmState.status, mode, headless]);

  useEffect(() => {
    if (activeTab === 'control') {
      logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs.length, activeTab]);

  const isRemote = mode === 'remote';
  const isOnline = vmState.status === 'online';
  const steps = isRemote ? REMOTE_STEPS : LOCAL_STEPS;
  const isStopped = vmState.status === 'stopped' || vmState.status === 'error';
  const isBusy =
    vmState.status === 'starting' ||
    vmState.status === 'waitingAdb' ||
    vmState.status === 'bootingAndroid' ||
    vmState.status === 'stopping';
  const rank = STEP_RANK[vmState.status] ?? -1;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* Right Column Tab Switcher */}
      <div className="flex shrink-0 items-center gap-1.5 rounded-2xl bg-[#111115] p-1 ring-1 ring-white/10">
        <button
          onClick={() => setActiveTab('control')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
            activeTab === 'control'
              ? 'bg-white/10 text-white shadow-sm ring-1 ring-white/15'
              : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-200'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          Điều khiển &amp; Log
        </button>
        <button
          onClick={() => setActiveTab('screen')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
            activeTab === 'screen'
              ? 'bg-emerald-500/15 text-emerald-300 shadow-sm ring-1 ring-emerald-500/35'
              : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-200'
          }`}
        >
          <Smartphone className="h-3.5 w-3.5" />
          <span>Màn hình Android (Live)</span>
          <span
            className={`h-2 w-2 rounded-full ${
              isOnline && screenStreaming
                ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]'
                : isOnline
                  ? 'bg-emerald-500/70'
                  : 'bg-zinc-600'
            }`}
          />
        </button>
      </div>

      {activeTab === 'screen' ? (
        <div className="min-h-0 flex-1">
          <DeviceViewport />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-4">
      {/* Control + Pipeline */}
      <section className="rounded-2xl bg-[#111115] p-4 ring-1 ring-white/10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white">
              {isRemote
                ? '3. Điều khiển Kết nối Remote ADB'
                : '3. Điều khiển Khởi chạy Headless'}
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">{vmState.detail}</p>
          </div>

          <div className="flex items-center gap-2">
            {isStopped ? (
              isRemote ? (
                <button
                  onClick={() => void connectRemote()}
                  disabled={!remoteTarget.trim()}
                  className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <PlugZap className="h-3.5 w-3.5" />
                  Connect ADB
                </button>
              ) : (
                <button
                  onClick={() => void startVm()}
                  disabled={!selectedAvd}
                  className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Start Android
                </button>
              )
            ) : isRemote ? (
              <button
                onClick={() => void disconnectRemote()}
                disabled={vmState.status === 'stopping'}
                className="flex items-center gap-1.5 rounded-xl bg-rose-500/90 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:opacity-40"
              >
                <Unplug className="h-3.5 w-3.5" />
                Disconnect
              </button>
            ) : (
              <>
                <button
                  onClick={() => void rebootVm()}
                  disabled={vmState.status === 'stopping'}
                  className="flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-medium text-zinc-100 transition hover:bg-white/15 disabled:opacity-40"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reboot
                </button>
                <button
                  onClick={() => void stopVm()}
                  disabled={vmState.status === 'stopping'}
                  className="flex items-center gap-1.5 rounded-xl bg-rose-500/90 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:opacity-40"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Stop Clean
                </button>
              </>
            )}
          </div>
        </div>

        {/* Boot / Connect Progress Steps */}
        <div className="mt-4 grid grid-cols-4 gap-2">
          {steps.map((step, idx) => {
            const done = rank > idx || (rank === 3 && idx === 3);
            const active = rank === idx && idx < 3;
            return (
              <div
                key={step.id}
                className={`flex items-center gap-2 rounded-xl px-2.5 py-2 text-[11px] ring-1 transition ${
                  done
                    ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30'
                    : active
                      ? 'bg-sky-500/15 text-sky-300 ring-sky-500/30'
                      : 'bg-white/[0.02] text-zinc-500 ring-white/5'
                }`}
              >
                {done ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                ) : active ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                ) : (
                  <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border border-current text-[9px]">
                    {idx + 1}
                  </span>
                )}
                <span className="truncate font-medium">{step.label}</span>
              </div>
            );
          })}
        </div>

        {/* Native GPU Window Notice */}
        {!isRemote && !headless && isOnline && (
          <div className="mt-3 rounded-xl bg-sky-500/10 px-3 py-2 text-[11px] text-sky-300 ring-1 ring-sky-500/25">
            Android đang chạy ở <strong>Cửa sổ gốc GPU (60 FPS)</strong> — không tốn CPU capture màn hình.
          </div>
        )}

        {/* Live Telemetry from real ADB */}
        {vmState.telemetry ? (
          <div className="mt-4 rounded-xl bg-emerald-500/[0.07] p-3 ring-1 ring-emerald-500/25">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-emerald-300">
                <Smartphone className="h-3.5 w-3.5" />
                Thông số thật đọc qua ADB ({vmState.telemetry.serial})
              </span>
              <span className="text-[11px] text-emerald-400/80">
                Boot: {vmState.telemetry.bootSeconds}s · Sẵn sàng nối màn hình Phase 2
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-lg bg-black/35 px-2.5 py-1.5">
                <span className="block text-[10px] text-zinc-400">Model</span>
                <span className="font-medium text-zinc-100">{vmState.telemetry.model}</span>
              </div>
              <div className="rounded-lg bg-black/35 px-2.5 py-1.5">
                <span className="block text-[10px] text-zinc-400">Android / API</span>
                <span className="font-medium text-zinc-100">
                  Android {vmState.telemetry.androidVersion} (API {vmState.telemetry.apiLevel})
                </span>
              </div>
              <div className="rounded-lg bg-black/35 px-2.5 py-1.5">
                <span className="block text-[10px] text-zinc-400">CPU ABI</span>
                <span className="font-medium text-zinc-100">{vmState.telemetry.abi}</span>
              </div>
              <div className="rounded-lg bg-black/35 px-2.5 py-1.5">
                <span className="block text-[10px] text-zinc-400">Độ phân giải</span>
                <span className="font-medium text-zinc-100">{vmState.telemetry.resolution}</span>
              </div>
              <div className="rounded-lg bg-black/35 px-2.5 py-1.5">
                <span className="block text-[10px] text-zinc-400">Trống /data</span>
                <span className="font-medium text-zinc-100">{vmState.telemetry.freeStorage}</span>
              </div>
              <div className="rounded-lg bg-black/35 px-2.5 py-1.5">
                <span className="block text-[10px] text-zinc-400">
                  {isRemote ? 'Chế độ' : 'QEMU PID'}
                </span>
                <span className="font-mono font-medium text-zinc-100">
                  {isRemote ? 'Remote ADB' : (vmState.pid ?? '-')}
                </span>
              </div>
            </div>
          </div>
        ) : (
          isBusy && (
            <div className="mt-4 flex items-center gap-2 rounded-xl bg-white/[0.03] px-3 py-2.5 text-xs text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
              <span>Đang chờ Android phản hồi sys.boot_completed = 1...</span>
            </div>
          )
        )}
      </section>

      {/* Live Boot Console */}
      <section className="flex min-h-0 flex-1 flex-col rounded-2xl bg-[#0d0d10] p-3 ring-1 ring-white/10">
        <div className="mb-2 flex items-center justify-between px-1">
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
            <Terminal className="h-3.5 w-3.5 text-zinc-400" />
            <span>QEMU / ADB Live Console</span>
          </div>
          <button
            onClick={clearLogs}
            className="flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-zinc-400 hover:bg-white/10 hover:text-zinc-200"
          >
            <Trash2 className="h-3 w-3" />
            Xóa log
          </button>
        </div>

        <div className="flex-1 overflow-y-auto rounded-xl bg-black/60 p-3 font-mono text-[11px] leading-relaxed">
          {logs.length === 0 ? (
            <p className="text-zinc-600">
              {isRemote
                ? 'Chưa có log. Nhập host:port (vd: 127.0.0.1:5555) và bấm "Connect ADB"...'
                : 'Chưa có log. Bấm "Start Android" để theo dõi tiến trình boot QEMU2 headless...'}
            </p>
          ) : (
            logs.map((entry) => (
              <div key={entry.id} className="break-all">
                <span className="text-zinc-600">[{entry.time}]</span>{' '}
                <span
                  className={
                    entry.stream === 'stderr'
                      ? 'text-rose-400'
                      : entry.stream === 'system'
                        ? 'text-emerald-400'
                        : 'text-zinc-300'
                  }
                >
                  {entry.line}
                </span>
              </div>
            ))
          )}
          <div ref={logEndRef} />
        </div>
      </section>
        </div>
      )}
    </div>
  );
}
