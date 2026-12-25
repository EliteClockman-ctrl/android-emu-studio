import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type {
  AdbClientReport,
  AvdConfig,
  EnvironmentReport,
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
}): Promise<VmStatePayload> {
  return invoke<VmStatePayload>('start_vm', {
    avdName: params.avdName,
    customSdk: params.customSdk?.trim() ? params.customSdk.trim() : null,
    gpuMode: params.gpuMode,
    coldBoot: params.coldBoot,
    port: params.port,
  });
}

export async function apiStopVm(): Promise<VmStatePayload> {
  return invoke<VmStatePayload>('stop_vm');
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
