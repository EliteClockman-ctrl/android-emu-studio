import { useEffect } from 'react';
import { AlertCircle } from 'lucide-react';
import { TitleBar } from './components/TitleBar';
import { EnvironmentCard } from './components/EnvironmentCard';
import { AvdConfigurator } from './components/AvdConfigurator';
import { RemoteAdbPanel } from './components/RemoteAdbPanel';
import { BootDashboard } from './components/BootDashboard';
import { useEmulatorStore } from './stores/useEmulatorStore';
import {
  apiGetVmState,
  isTauriRuntime,
  subscribeScreenFrame,
  subscribeSdkProgress,
  subscribeVmEvents,
} from './lib/tauriBridge';

export default function App() {
  const mode = useEmulatorStore((s) => s.mode);
  const errorBanner = useEmulatorStore((s) => s.errorBanner);
  const refreshAdbClient = useEmulatorStore((s) => s.refreshAdbClient);
  const refreshEnvironment = useEmulatorStore((s) => s.refreshEnvironment);
  const refreshInstalledOs = useEmulatorStore((s) => s.refreshInstalledOs);
  const applyVmState = useEmulatorStore((s) => s.applyVmState);
  const applyScreenFrame = useEmulatorStore((s) => s.applyScreenFrame);
  const applySdkProgress = useEmulatorStore((s) => s.applySdkProgress);
  const appendLog = useEmulatorStore((s) => s.appendLog);

  useEffect(() => {
    const currentMode = useEmulatorStore.getState().mode;
    if (currentMode === 'remote') {
      void refreshAdbClient();
    } else {
      void refreshEnvironment();
    }
    void refreshInstalledOs();

    let cancelled = false;
    let cleanupVm: (() => void) | undefined;
    let cleanupSdk: (() => void) | undefined;
    let cleanupScreen: (() => void) | undefined;
    void subscribeVmEvents(
      (state) => applyVmState(state),
      (log) => appendLog(log.stream, log.line)
    ).then((fn) => {
      if (cancelled) fn();
      else cleanupVm = fn;
    });
    void subscribeSdkProgress((p) => applySdkProgress(p)).then((fn) => {
      if (cancelled) fn();
      else cleanupSdk = fn;
    });
    void subscribeScreenFrame((frame) => applyScreenFrame(frame)).then((fn) => {
      if (cancelled) fn();
      else cleanupScreen = fn;
    });

    if (isTauriRuntime()) {
      void apiGetVmState().then(applyVmState).catch(() => {});
    }

    return () => {
      cancelled = true;
      if (cleanupVm) cleanupVm();
      if (cleanupSdk) cleanupSdk();
      if (cleanupScreen) cleanupScreen();
    };
  }, [
    appendLog,
    applyScreenFrame,
    applySdkProgress,
    applyVmState,
    refreshAdbClient,
    refreshEnvironment,
    refreshInstalledOs,
  ]);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#09090b] text-zinc-100">
      <TitleBar />

      {errorBanner && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-xl bg-rose-500/15 px-3 py-2 text-xs text-rose-300 ring-1 ring-rose-500/30">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="break-all">{errorBanner}</span>
        </div>
      )}

      <main className="grid min-h-0 flex-1 grid-cols-12 gap-4 overflow-hidden p-4">
        <div className="col-span-5 flex min-h-0 flex-col gap-4 overflow-y-auto pr-1">
          {mode === 'remote' ? (
            <RemoteAdbPanel />
          ) : (
            <>
              <EnvironmentCard />
              <AvdConfigurator />
            </>
          )}
        </div>
        <div className="col-span-7 min-h-0">
          <BootDashboard />
        </div>
      </main>
    </div>
  );
}
