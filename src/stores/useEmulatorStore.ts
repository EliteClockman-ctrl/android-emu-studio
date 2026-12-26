import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  AdbClientReport,
  AppMode,
  AvdConfig,
  EnvironmentReport,
  InstalledOsStatus,
  OsImageMode,
  SdkProgressPayload,
  VmLogEntry,
  VmStatePayload,
} from '../types/emulator';
import {
  apiCancelAndroidOsInstall,
  apiCheckAdbClient,
  apiCheckEnvironment,
  apiConnectRemoteAdb,
  apiCreateAvd,
  apiDisconnectRemoteAdb,
  apiGetAvdConfig,
  apiGetInstalledOs,
  apiInstallAndroidOs,
  apiSaveAvdConfig,
  apiStartVm,
  apiStopVm,
  isTauriRuntime,
} from '../lib/tauriBridge';

let logId = 1;

const nowStamp = () =>
  new Date().toLocaleTimeString('vi-VN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

interface EmulatorStore {
  mode: AppMode;
  customAdbPath: string;
  remoteTarget: string;
  checkingAdb: boolean;
  adbReport: AdbClientReport | null;

  customSdkPath: string;
  installedOs: InstalledOsStatus | null;
  sdkProgress: SdkProgressPayload | null;
  selectedAvd: string;
  coldBoot: boolean;
  port: number;
  checkingEnv: boolean;
  envReport: EnvironmentReport | null;
  avdConfig: AvdConfig | null;
  savingConfig: boolean;
  vmState: VmStatePayload;
  logs: VmLogEntry[];
  errorBanner: string | null;

  setMode: (mode: AppMode) => void;
  setCustomAdbPath: (path: string) => void;
  setRemoteTarget: (target: string) => void;
  refreshAdbClient: () => Promise<void>;
  connectRemote: () => Promise<void>;
  disconnectRemote: () => Promise<void>;

  setCustomSdkPath: (path: string) => void;
  refreshInstalledOs: () => Promise<void>;
  installAndroidOs: (mode: OsImageMode) => Promise<void>;
  cancelInstallAndroidOs: () => Promise<void>;
  createAvd: (
    avdName: string,
    imageMode: Exclude<OsImageMode, 'platform_tools'>
  ) => Promise<void>;
  applySdkProgress: (payload: SdkProgressPayload) => void;
  setColdBoot: (val: boolean) => void;
  setPort: (port: number) => void;
  refreshEnvironment: () => Promise<void>;
  selectAvd: (name: string) => Promise<void>;
  updateAvdConfigDraft: (patch: Partial<AvdConfig>) => void;
  saveAvdConfig: () => Promise<void>;
  startVm: () => Promise<void>;
  stopVm: () => Promise<void>;
  rebootVm: () => Promise<void>;
  applyVmState: (payload: VmStatePayload) => void;
  appendLog: (stream: string, line: string) => void;
  clearLogs: () => void;
}

export const useEmulatorStore = create<EmulatorStore>()(
  persist(
    (set, get) => ({
      mode: 'remote',
      customAdbPath: '',
      remoteTarget: '127.0.0.1:5555',
      checkingAdb: false,
      adbReport: null,

      customSdkPath: '',
      installedOs: null,
      sdkProgress: null,
      selectedAvd: '',
      coldBoot: false,
      port: 5554,
      checkingEnv: false,
      envReport: null,
      avdConfig: null,
      savingConfig: false,
      vmState: {
        mode: 'remote',
        status: 'stopped',
        avdName: null,
        port: 5554,
        pid: null,
        detail: 'Chế độ Remote / ADB Client sẵn sàng — không yêu cầu VT-x hay Android SDK.',
        telemetry: null,
      },
      logs: [],
      errorBanner: null,

      setMode: (mode) => {
        set({ mode, errorBanner: null });
        if (mode === 'remote') {
          void get().refreshAdbClient();
        } else {
          void get().refreshEnvironment();
        }
      },
      setCustomAdbPath: (path) => set({ customAdbPath: path }),
      setRemoteTarget: (target) => set({ remoteTarget: target }),

      refreshAdbClient: async () => {
        set({ checkingAdb: true, errorBanner: null });
        try {
          const report = await apiCheckAdbClient(get().customAdbPath);
          set({ adbReport: report, checkingAdb: false });
        } catch (err) {
          set({ checkingAdb: false, errorBanner: String(err) });
        }
      },

      connectRemote: async () => {
        const { remoteTarget, customAdbPath } = get();
        set({ errorBanner: null });
        try {
          const state = await apiConnectRemoteAdb({
            target: remoteTarget,
            customAdb: customAdbPath,
          });
          set({ vmState: state });
        } catch (err) {
          set({ errorBanner: String(err) });
          get().appendLog('stderr', String(err));
        }
      },

      disconnectRemote: async () => {
        set({ errorBanner: null });
        try {
          const state = await apiDisconnectRemoteAdb();
          set({ vmState: state });
        } catch (err) {
          set({ errorBanner: String(err) });
        }
      },

      setCustomSdkPath: (path) => set({ customSdkPath: path }),

      refreshInstalledOs: async () => {
        try {
          const status = await apiGetInstalledOs(get().customSdkPath);
          set({ installedOs: status });
        } catch (err) {
          get().appendLog('stderr', String(err));
        }
      },

      installAndroidOs: async (mode) => {
        set({ errorBanner: null });
        try {
          const targetSdk =
            mode === 'platform_tools'
              ? get().customAdbPath || get().customSdkPath
              : get().customSdkPath;
          await apiInstallAndroidOs({ mode, customSdk: targetSdk });
        } catch (err) {
          set({ errorBanner: String(err) });
          get().appendLog('stderr', String(err));
        }
      },

      cancelInstallAndroidOs: async () => {
        try {
          await apiCancelAndroidOsInstall();
        } catch (err) {
          get().appendLog('stderr', String(err));
        }
      },

      createAvd: async (avdName, imageMode) => {
        set({ errorBanner: null });
        try {
          const cfg = await apiCreateAvd({
            avdName,
            imageMode,
            customSdk: get().customSdkPath,
          });
          get().appendLog(
            'system',
            `Đã tạo AVD "${cfg.avdName}" (${imageMode}) không cần avdmanager/JDK.`
          );
          await get().refreshEnvironment();
          set({ selectedAvd: cfg.avdName, avdConfig: cfg });
        } catch (err) {
          set({ errorBanner: String(err) });
          get().appendLog('stderr', String(err));
        }
      },

      applySdkProgress: (payload) => {
        set({ sdkProgress: payload });
        if (payload.status === 'done') {
          if (payload.sdkPath && !get().customSdkPath) {
            set({ customSdkPath: payload.sdkPath });
          }
          if (payload.mode === 'platform_tools' && payload.sdkPath && !get().customAdbPath) {
            set({ customAdbPath: payload.sdkPath });
          }
          get().appendLog('system', `${payload.title} — ${payload.detail}`);
          void get().refreshInstalledOs();
          if (payload.mode === 'platform_tools') {
            void get().refreshAdbClient();
          } else {
            void get().refreshEnvironment();
          }
        } else if (payload.status === 'error') {
          set({ errorBanner: payload.detail });
          get().appendLog('stderr', payload.detail);
        }
      },

      setColdBoot: (val) => set({ coldBoot: val }),
      setPort: (port) => set({ port }),

      refreshEnvironment: async () => {
        set({ checkingEnv: true, errorBanner: null });
        try {
          const report = await apiCheckEnvironment(get().customSdkPath);
          set({ envReport: report, checkingEnv: false });
          const current = get().selectedAvd;
          const nextAvd =
            report.avds.includes(current) && current
              ? current
              : report.avds[0] ?? '';
          if (nextAvd) {
            await get().selectAvd(nextAvd);
          } else {
            set({ selectedAvd: '', avdConfig: null });
          }
        } catch (err) {
          set({
            checkingEnv: false,
            errorBanner: String(err),
          });
        }
      },

      selectAvd: async (name) => {
        set({ selectedAvd: name, errorBanner: null });
        if (!name || !isTauriRuntime()) return;
        try {
          const cfg = await apiGetAvdConfig(name);
          set({ avdConfig: cfg });
        } catch (err) {
          set({ avdConfig: null, errorBanner: String(err) });
        }
      },

      updateAvdConfigDraft: (patch) =>
        set((state) => ({
          avdConfig: state.avdConfig ? { ...state.avdConfig, ...patch } : null,
        })),

      saveAvdConfig: async () => {
        const cfg = get().avdConfig;
        if (!cfg || !isTauriRuntime()) return;
        set({ savingConfig: true, errorBanner: null });
        try {
          await apiSaveAvdConfig(cfg);
          set({ savingConfig: false });
          get().appendLog(
            'system',
            `Đã lưu config.ini cho ${cfg.avdName} (${cfg.cpuCores} cores, ${cfg.ramMb}MB, ${cfg.width}x${cfg.height}, GPU=${cfg.gpuMode})`
          );
        } catch (err) {
          set({ savingConfig: false, errorBanner: String(err) });
        }
      },

      startVm: async () => {
        const { selectedAvd, customSdkPath, avdConfig, coldBoot, port } = get();
        if (!selectedAvd) {
          set({ errorBanner: 'Chưa có máy ảo (AVD). Hãy chạy scripts/setup-android-sdk.ps1 trước.' });
          return;
        }
        set({ errorBanner: null });
        try {
          if (avdConfig && isTauriRuntime()) {
            await apiSaveAvdConfig(avdConfig);
          }
          const state = await apiStartVm({
            avdName: selectedAvd,
            customSdk: customSdkPath,
            gpuMode: avdConfig?.gpuMode ?? 'auto',
            coldBoot,
            port,
          });
          set({ vmState: state });
        } catch (err) {
          set({ errorBanner: String(err) });
          get().appendLog('stderr', String(err));
        }
      },

      stopVm: async () => {
        set({ errorBanner: null });
        try {
          const state = await apiStopVm();
          set({ vmState: state });
        } catch (err) {
          set({ errorBanner: String(err) });
        }
      },

      rebootVm: async () => {
        await get().stopVm();
        await new Promise((r) => setTimeout(r, 900));
        await get().startVm();
      },

      applyVmState: (payload) => set({ vmState: payload }),

      appendLog: (stream, line) =>
        set((state) => {
          const normalized =
            stream === 'stderr' || stream === 'stdout' ? stream : 'system';
          return {
            logs: [
              ...state.logs.slice(-199),
              { id: logId++, time: nowStamp(), stream: normalized, line },
            ],
          };
        }),

      clearLogs: () => set({ logs: [] }),
    }),
    {
      name: 'android-emu-studio-phase1',
      partialize: (s) => ({
        mode: s.mode,
        customAdbPath: s.customAdbPath,
        remoteTarget: s.remoteTarget,
        customSdkPath: s.customSdkPath,
        selectedAvd: s.selectedAvd,
        coldBoot: s.coldBoot,
        port: s.port,
      }),
    }
  )
);
