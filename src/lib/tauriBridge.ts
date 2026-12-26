import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type {
  AdbClientReport,
  AndroidApiLevel,
  AvdConfig,
  EnvironmentReport,
  InstalledOsStatus,
  OsImageMode,
  ScreenFramePayload,
  SdkProgressPayload,
  VmStatePayload,
} from '../types/emulator';

export const isTauriRuntime = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export const windowControls = {
  minimize: async () => {
    if (isTauriRuntime()) await getCurrentWindow().minimize();
  },
  toggleMaximize: async () => {
    if (isTauriRuntime()) await getCurrentWindow().toggleMaximize();
  },
  close: async () => {
    if (isTauriRuntime()) await getCurrentWindow().close();
  },
};

export async function apiCheckAdbClient(
  customAdb?: string
): Promise<AdbClientReport> {
  if (!isTauriRuntime()) {
    return {
      adbReady: false,
      adbPath: null,
      adbVersion: null,
      devices: [],
    };
  }
  return invoke<AdbClientReport>('check_adb_client', {
    customAdb: customAdb?.trim() ? customAdb.trim() : null,
  });
}

export async function apiConnectRemoteAdb(params: {
  target: string;
  customAdb?: string;
}): Promise<VmStatePayload> {
  if (!isTauriRuntime()) {
    throw new Error(
      'Đang chạy preview giao diện trên trình duyệt (`npm run dev`). Kết nối ADB cần chạy qua app Tauri desktop (.exe).'
    );
  }
  return invoke<VmStatePayload>('connect_remote_adb_cmd', {
    target: params.target,
    customAdb: params.customAdb?.trim() ? params.customAdb.trim() : null,
  });
}

export async function apiDisconnectRemoteAdb(): Promise<VmStatePayload> {
  if (!isTauriRuntime()) {
    return {
      mode: 'remote',
      status: 'stopped',
      avdName: null,
      port: 5554,
      pid: null,
      detail: 'Đã ngắt kết nối (chế độ preview trình duyệt).',
      telemetry: null,
    };
  }
  return invoke<VmStatePayload>('disconnect_remote_adb_cmd');
}

export async function apiCheckEnvironment(
  customSdk?: string
): Promise<EnvironmentReport> {
  if (!isTauriRuntime()) {
    return {
      osName: 'browser-preview',
      sdkPath: null,
      adbPath: null,
      emulatorPath: null,
      avdmanagerPath: null,
      javaAvailable: false,
      virtualizationFirmware: null,
      accelReady: false,
      accelDetail: 'Đang mở bằng trình duyệt web. Hãy chạy `npm run tauri dev` để kết nối backend Rust.',
      totalRamMb: 0,
      freeRamMb: 0,
      avds: [],
    };
  }
  return invoke<EnvironmentReport>('check_environment', {
    customSdk: customSdk?.trim() ? customSdk.trim() : null,
  });
}

export async function apiGetAvdConfig(avdName: string): Promise<AvdConfig> {
  return invoke<AvdConfig>('get_avd_config', { avdName });
}

export async function apiSaveAvdConfig(config: AvdConfig): Promise<void> {
  return invoke<void>('save_avd_config', { config });
}

export async function apiGetVmState(): Promise<VmStatePayload> {
  return invoke<VmStatePayload>('get_vm_state');
}

export async function apiStartVm(params: {
  avdName: string;
  customSdk?: string;
  gpuMode: string;
  coldBoot: boolean;
  port: number;
  headless?: boolean;
  disableAudio?: boolean;
  boostAnimations?: boolean;
}): Promise<VmStatePayload> {
  return invoke<VmStatePayload>('start_vm', {
    avdName: params.avdName,
    customSdk: params.customSdk?.trim() ? params.customSdk.trim() : null,
    gpuMode: params.gpuMode,
    coldBoot: params.coldBoot,
    port: params.port,
    headless: params.headless ?? true,
    disableAudio: params.disableAudio ?? true,
    boostAnimations: params.boostAnimations ?? true,
  });
}

export async function apiStopVm(): Promise<VmStatePayload> {
  return invoke<VmStatePayload>('stop_vm');
}

export async function apiGetInstalledOs(
  customSdk?: string,
  apiLevel?: AndroidApiLevel
): Promise<InstalledOsStatus> {
  if (!isTauriRuntime()) {
    return {
      sdkPath: 'D:\\Android\\Sdk',
      apiLevel: apiLevel ?? '37.2',
      platformTools: false,
      emulator: false,
      playstore: false,
      root: false,
      androidTv: false,
      googleTv: false,
    };
  }
  return invoke<InstalledOsStatus>('get_installed_os', {
    customSdk: customSdk?.trim() ? customSdk.trim() : null,
    apiLevel: apiLevel ?? '37.2',
  });
}

export async function apiInstallAndroidOs(params: {
  mode: OsImageMode;
  apiLevel?: AndroidApiLevel;
  customSdk?: string;
}): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error(
      'Đang chạy preview trình duyệt (`npm run dev`). Hãy mở app Tauri desktop (.exe) để tải hệ điều hành Android.'
    );
  }
  return invoke<void>('install_android_os', {
    mode: params.mode,
    apiLevel: params.apiLevel ?? '37.2',
    customSdk: params.customSdk?.trim() ? params.customSdk.trim() : null,
  });
}

export async function apiCancelAndroidOsInstall(): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>('cancel_android_os_install');
}

export async function apiCreateAvd(params: {
  avdName: string;
  imageMode: Exclude<OsImageMode, 'platform_tools'>;
  apiLevel?: AndroidApiLevel;
  customSdk?: string;
}): Promise<AvdConfig> {
  if (!isTauriRuntime()) {
    throw new Error('Hãy mở app Tauri desktop (.exe) để tạo máy ảo AVD.');
  }
  return invoke<AvdConfig>('create_avd', {
    avdName: params.avdName,
    imageMode: params.imageMode,
    apiLevel: params.apiLevel ?? '37.2',
    customSdk: params.customSdk?.trim() ? params.customSdk.trim() : null,
  });
}

export async function apiStartScreenStream(params?: {
  fps?: number;
  maxWidth?: number;
  quality?: number;
}): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>('start_screen_stream', {
    fps: params?.fps ?? null,
    maxWidth: params?.maxWidth ?? null,
    quality: params?.quality ?? null,
  });
}

export async function apiStopScreenStream(): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>('stop_screen_stream', {});
}

export async function apiCaptureScreenshot(): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error(
      'Đang chạy preview trình duyệt (`npm run dev`). Chụp màn hình cần app Tauri desktop (.exe).'
    );
  }
  return invoke<string>('capture_screenshot', {});
}

export async function apiSendTap(x: number, y: number): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>('send_tap', { x, y });
}

export async function apiSendSwipe(params: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  durationMs: number;
}): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>('send_swipe', {
    x1: params.x1,
    y1: params.y1,
    x2: params.x2,
    y2: params.y2,
    durationMs: params.durationMs,
  });
}

export async function apiSendKeyevent(keycode: number): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>('send_keyevent', { keycode });
}

export async function apiSendText(text: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>('send_text', { text });
}

export async function apiSetScreenRotation(landscape: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>('set_screen_rotation', { landscape });
}

export async function apiInstallApk(apkPath: string): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error(
      'Đang chạy preview trình duyệt (`npm run dev`). Cài APK cần app Tauri desktop (.exe).'
    );
  }
  return invoke<string>('install_apk', { apkPath });
}

export async function subscribeScreenFrame(
  onFrame: (payload: ScreenFramePayload) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const unlisten = await listen<ScreenFramePayload>('screen-frame', (e) =>
    onFrame(e.payload)
  );
  return () => unlisten();
}

export async function subscribeSdkProgress(
  onProgress: (payload: SdkProgressPayload) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const unlisten = await listen<SdkProgressPayload>('sdk-progress', (e) =>
    onProgress(e.payload)
  );
  return () => unlisten();
}

export async function subscribeVmEvents(
  onState: (payload: VmStatePayload) => void,
  onLog: (payload: { stream: string; line: string }) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const unlisteners: UnlistenFn[] = [];
  unlisteners.push(
    await listen<VmStatePayload>('vm-state', (e) => onState(e.payload))
  );
  unlisteners.push(
    await listen<{ stream: string; line: string }>('vm-log', (e) => onLog(e.payload))
  );
  return () => {
    for (const unlisten of unlisteners) unlisten();
  };
}
