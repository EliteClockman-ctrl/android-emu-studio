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
