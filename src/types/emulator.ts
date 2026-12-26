export type AppMode = 'remote' | 'local';

export type VmStatus =
  | 'stopped'
  | 'checking'
  | 'starting'
  | 'waitingAdb'
  | 'bootingAndroid'
  | 'online'
  | 'stopping'
  | 'error';

export interface EnvironmentReport {
  osName: string;
  sdkPath: string | null;
  adbPath: string | null;
  emulatorPath: string | null;
  avdmanagerPath: string | null;
  javaAvailable: boolean;
  virtualizationFirmware: boolean | null;
  accelReady: boolean;
  accelDetail: string;
  totalRamMb: number;
  freeRamMb: number;
  avds: string[];
}

export interface AdbClientReport {
  adbReady: boolean;
  adbPath: string | null;
  adbVersion: string | null;
  devices: string[];
}

export interface AvdConfig {
  avdName: string;
  cpuCores: number;
  ramMb: number;
  width: number;
  height: number;
  density: number;
  gpuMode: string;
  dataPartitionMb: number;
  fastBoot: boolean;
}

export interface DeviceTelemetry {
  serial: string;
  model: string;
  androidVersion: string;
  apiLevel: string;
  abi: string;
  resolution: string;
  freeStorage: string;
  bootSeconds: number;
}

export interface VmStatePayload {
  mode?: AppMode;
  status: VmStatus;
  avdName: string | null;
  port: number;
  pid: number | null;
  detail: string;
  telemetry: DeviceTelemetry | null;
}

export interface VmLogEntry {
  id: number;
  time: string;
  stream: 'system' | 'stdout' | 'stderr';
  line: string;
}

export type AndroidApiLevel = '37.2' | '36' | '35' | '34';

export type OsImageMode =
  | 'platform_tools'
  | 'playstore'
  | 'root'
  | 'android_tv'
  | 'google_tv';

export interface InstalledOsStatus {
  sdkPath: string;
  apiLevel?: string;
  platformTools: boolean;
  emulator: boolean;
  playstore: boolean;
  root: boolean;
  androidTv: boolean;
  googleTv: boolean;
}

export interface SdkProgressPayload {
  status:
    | 'idle'
    | 'checking'
    | 'downloading'
    | 'verifying'
    | 'extracting'
    | 'done'
    | 'cancelled'
    | 'error';
  mode: OsImageMode | string;
  title: string;
  detail: string;
  progress: number;
  speedMbps: number | null;
  sdkPath: string | null;
}

export interface ScreenFramePayload {
  dataUrl: string;
  width: number;
  height: number;
  frameMs: number;
  timestamp: number;
  sizeKb?: number;
}
