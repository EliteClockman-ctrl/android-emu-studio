import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  AdbClientReport,
  AndroidApiLevel,
  AppMode,
  AvdConfig,
  EnvironmentReport,
  InstalledOsStatus,
  OsImageMode,
  ScreenFramePayload,
  SdkProgressPayload,
  VmLogEntry,
  VmStatePayload,
} from '../types/emulator';
import {
  apiCancelAndroidOsInstall,
  apiCaptureScreenshot,
  apiCheckAdbClient,
  apiCheckEnvironment,
  apiConnectRemoteAdb,
  apiCreateAvd,
  apiDisconnectRemoteAdb,
  apiGetAvdConfig,
  apiGetInstalledOs,
  apiInstallAndroidOs,
  apiInstallApk,
  apiSaveAvdConfig,
  apiSendKeyevent,
  apiSendSwipe,
  apiSendTap,
  apiSendText,
  apiSetScreenRotation,
  apiStartScreenStream,
  apiStartVm,
  apiStopScreenStream,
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
  selectedApiLevel: AndroidApiLevel;
  installedOs: InstalledOsStatus | null;
  sdkProgress: SdkProgressPayload | null;
  selectedAvd: string;
  coldBoot: boolean;
  port: number;
  headless: boolean;
  disableAudio: boolean;
  boostAnimations: boolean;
  checkingEnv: boolean;
  envReport: EnvironmentReport | null;
  avdConfig: AvdConfig | null;
  savingConfig: boolean;
  vmState: VmStatePayload;
  logs: VmLogEntry[];
  errorBanner: string | null;

  screenFrame: ScreenFramePayload | null;
  screenStreaming: boolean;
  screenPausedByUser: boolean;
  screenFps: number;
  screenMaxWidth: number;
  screenQuality: number;
  screenLandscape: boolean;
  lastScreenshotPath: string | null;
  installingApk: boolean;

  setMode: (mode: AppMode) => void;
  setCustomAdbPath: (path: string) => void;
  setRemoteTarget: (target: string) => void;
  refreshAdbClient: () => Promise<void>;
  connectRemote: () => Promise<void>;
  disconnectRemote: () => Promise<void>;

  setCustomSdkPath: (path: string) => void;
  setSelectedApiLevel: (level: AndroidApiLevel) => void;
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
  setHeadless: (val: boolean) => void;
  setDisableAudio: (val: boolean) => void;
  setBoostAnimations: (val: boolean) => void;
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

  startScreenStream: (opts?: {
    fps?: number;
    maxWidth?: number;
    quality?: number;
    isAuto?: boolean;
  }) => Promise<void>;
  stopScreenStream: (opts?: { isAuto?: boolean }) => Promise<void>;
  setScreenStreamOptions: (opts: {
    fps?: number;
    maxWidth?: number;
    quality?: number;
  }) => Promise<void>;
  tapScreen: (x: number, y: number) => Promise<void>;
  swipeScreen: (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    durationMs: number
  ) => Promise<void>;
  sendKey: (keycode: number) => Promise<void>;
  sendText: (text: string) => Promise<void>;
  toggleRotation: () => Promise<void>;
  captureScreenshot: () => Promise<string | null>;
  installApk: (apkPath: string) => Promise<string | null>;
  applyScreenFrame: (payload: ScreenFramePayload) => void;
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
      selectedApiLevel: '37.2',
      installedOs: null,
      sdkProgress: null,
      selectedAvd: '',
      coldBoot: false,
      port: 5554,
      headless: true,
      disableAudio: true,
      boostAnimations: true,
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

      screenFrame: null,
      screenStreaming: false,
      screenPausedByUser: false,
      screenFps: 8,
      screenMaxWidth: 540,
      screenQuality: 72,
      screenLandscape: false,
      lastScreenshotPath: null,
      installingApk: false,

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
          get().applyVmState(state);
        } catch (err) {
          set({ errorBanner: String(err) });
          if (!isTauriRuntime()) {
            get().appendLog('stderr', String(err));
          }
        }
      },

      disconnectRemote: async () => {
        set({ errorBanner: null });
        try {
          const state = await apiDisconnectRemoteAdb();
          get().applyVmState(state);
        } catch (err) {
          set({ errorBanner: String(err) });
        }
      },

      setCustomSdkPath: (path) => set({ customSdkPath: path }),

      setSelectedApiLevel: (level) => {
        set({ selectedApiLevel: level });
        void get().refreshInstalledOs();
      },

      refreshInstalledOs: async () => {
        try {
          const status = await apiGetInstalledOs(
            get().customSdkPath,
            get().selectedApiLevel
          );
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
          await apiInstallAndroidOs({
            mode,
            apiLevel: get().selectedApiLevel,
            customSdk: targetSdk,
          });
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
            apiLevel: get().selectedApiLevel,
            customSdk: get().customSdkPath,
          });
          get().appendLog(
            'system',
            `Đã tạo AVD "${cfg.avdName}" (API ${get().selectedApiLevel} · ${imageMode}) không cần avdmanager/JDK.`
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
      setHeadless: (val) => set({ headless: val }),
      setDisableAudio: (val) => set({ disableAudio: val }),
      setBoostAnimations: (val) => set({ boostAnimations: val }),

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
        const {
          selectedAvd,
          customSdkPath,
          avdConfig,
          coldBoot,
          port,
          headless,
          disableAudio,
          boostAnimations,
        } = get();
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
            headless,
            disableAudio,
            boostAnimations,
          });
          get().applyVmState(state);
        } catch (err) {
          set({ errorBanner: String(err) });
          if (!isTauriRuntime()) {
            get().appendLog('stderr', String(err));
          }
        }
      },

      stopVm: async () => {
        set({ errorBanner: null });
        try {
          const state = await apiStopVm();
          get().applyVmState(state);
        } catch (err) {
          set({ errorBanner: String(err) });
        }
      },

      rebootVm: async () => {
        await get().stopVm();
        await new Promise((r) => setTimeout(r, 900));
        await get().startVm();
      },

      applyVmState: (payload) => {
        const prevStatus = get().vmState.status;
        if (
          payload.status === 'stopped' ||
          payload.status === 'error' ||
          payload.status === 'stopping'
        ) {
          set({
            vmState: payload,
            screenStreaming: false,
            screenFrame: null,
            screenPausedByUser: false,
          });
          return;
        }
        set({ vmState: payload });
        const canAutoStream =
          payload.mode === 'remote' ||
          get().mode === 'remote' ||
          get().headless === true;
        if (
          prevStatus !== 'online' &&
          payload.status === 'online' &&
          isTauriRuntime() &&
          canAutoStream &&
          !document.hidden &&
          !get().screenPausedByUser
        ) {
          void get().startScreenStream({ isAuto: true });
        }
      },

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

      startScreenStream: async (opts) => {
        const targetFps = opts?.fps ?? get().screenFps;
        const targetMaxWidth = opts?.maxWidth ?? get().screenMaxWidth;
        const targetQuality = opts?.quality ?? get().screenQuality;
        set({
          screenFps: targetFps,
          screenMaxWidth: targetMaxWidth,
          screenQuality: targetQuality,
          ...(opts?.isAuto ? {} : { screenPausedByUser: false }),
          errorBanner: null,
        });
        if (!isTauriRuntime()) {
          set({ screenStreaming: false });
          return;
        }
        try {
          await apiStartScreenStream({
            fps: targetFps,
            maxWidth: targetMaxWidth,
            quality: targetQuality,
          });
          set({ screenStreaming: true });
        } catch (err) {
          set({ screenStreaming: false, errorBanner: String(err) });
        }
      },

      stopScreenStream: async (opts) => {
        set({
          screenStreaming: false,
          ...(opts?.isAuto ? {} : { screenPausedByUser: true }),
        });
        if (!isTauriRuntime()) return;
        try {
          await apiStopScreenStream();
        } catch (err) {
          set({ errorBanner: String(err) });
        }
      },

      setScreenStreamOptions: async (opts) => {
        const nextFps = opts.fps ?? get().screenFps;
        const nextMaxWidth = opts.maxWidth ?? get().screenMaxWidth;
        const nextQuality = opts.quality ?? get().screenQuality;
        set({
          screenFps: nextFps,
          screenMaxWidth: nextMaxWidth,
          screenQuality: nextQuality,
        });
        if (get().screenStreaming && get().vmState.status === 'online') {
          await get().startScreenStream({
            fps: nextFps,
            maxWidth: nextMaxWidth,
            quality: nextQuality,
            isAuto: true,
          });
        }
      },

      tapScreen: async (x, y) => {
        if (!isTauriRuntime()) return;
        try {
          await apiSendTap(Math.round(x), Math.round(y));
        } catch (err) {
          set({ errorBanner: String(err) });
        }
      },

      swipeScreen: async (x1, y1, x2, y2, durationMs) => {
        if (!isTauriRuntime()) return;
        try {
          await apiSendSwipe({
            x1: Math.round(x1),
            y1: Math.round(y1),
            x2: Math.round(x2),
            y2: Math.round(y2),
            durationMs: Math.round(durationMs),
          });
        } catch (err) {
          set({ errorBanner: String(err) });
        }
      },

      sendKey: async (keycode) => {
        if (!isTauriRuntime()) return;
        try {
          await apiSendKeyevent(keycode);
        } catch (err) {
          set({ errorBanner: String(err) });
        }
      },

      sendText: async (text) => {
        if (!text || !isTauriRuntime()) return;
        try {
          await apiSendText(text);
        } catch (err) {
          set({ errorBanner: String(err) });
        }
      },

      toggleRotation: async () => {
        const next = !get().screenLandscape;
        set({ screenLandscape: next });
        if (!isTauriRuntime()) return;
        try {
          await apiSetScreenRotation(next);
        } catch (err) {
          set({ screenLandscape: !next, errorBanner: String(err) });
        }
      },

      captureScreenshot: async () => {
        set({ errorBanner: null });
        try {
          const savedPath = await apiCaptureScreenshot();
          set({ lastScreenshotPath: savedPath });
          get().appendLog('system', `Đã chụp màn hình: ${savedPath}`);
          return savedPath;
        } catch (err) {
          set({ errorBanner: String(err) });
          return null;
        }
      },

      installApk: async (apkPath) => {
        const trimmed = apkPath.trim();
        if (!trimmed) return null;
        set({ installingApk: true, errorBanner: null });
        try {
          const msg = await apiInstallApk(trimmed);
          set({ installingApk: false });
          get().appendLog('system', msg || `Đã cài APK: ${trimmed}`);
          return msg;
        } catch (err) {
          set({ installingApk: false, errorBanner: String(err) });
          return null;
        }
      },

      applyScreenFrame: (payload) =>
        set({ screenFrame: payload, screenStreaming: true }),
    }),
    {
      name: 'android-emu-studio-phase1',
      partialize: (s) => ({
        mode: s.mode,
        customAdbPath: s.customAdbPath,
        remoteTarget: s.remoteTarget,
        customSdkPath: s.customSdkPath,
        selectedApiLevel: s.selectedApiLevel,
        selectedAvd: s.selectedAvd,
        coldBoot: s.coldBoot,
        port: s.port,
        headless: s.headless,
        disableAudio: s.disableAudio,
        boostAnimations: s.boostAnimations,
      }),
    }
  )
);
