import { useEffect, useRef, useState } from 'react';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import {
  Camera,
  ChevronLeft,
  Circle,
  Loader2,
  MonitorOff,
  PackagePlus,
  Pause,
  Play,
  Power,
  RotateCw,
  Send,
  Square,
  Upload,
  Volume1,
  Volume2,
} from 'lucide-react';
import { isTauriRuntime } from '../lib/tauriBridge';
import { useEmulatorStore } from '../stores/useEmulatorStore';

const FPS_OPTIONS = [2, 5, 8, 12] as const;
const TAP_THRESHOLD_PX = 12;
const WHEEL_THROTTLE_MS = 180;

interface PointerOrigin {
  clientX: number;
  clientY: number;
  timeMs: number;
  devX: number;
  devY: number;
}

export function DeviceViewport() {
  const mode = useEmulatorStore((s) => s.mode);
  const headless = useEmulatorStore((s) => s.headless);
  const vmState = useEmulatorStore((s) => s.vmState);
  const screenFrame = useEmulatorStore((s) => s.screenFrame);
  const screenStreaming = useEmulatorStore((s) => s.screenStreaming);
  const screenFps = useEmulatorStore((s) => s.screenFps);
  const screenMaxWidth = useEmulatorStore((s) => s.screenMaxWidth);
  const screenLandscape = useEmulatorStore((s) => s.screenLandscape);
  const lastScreenshotPath = useEmulatorStore((s) => s.lastScreenshotPath);
  const installingApk = useEmulatorStore((s) => s.installingApk);

  const startScreenStream = useEmulatorStore((s) => s.startScreenStream);
  const stopScreenStream = useEmulatorStore((s) => s.stopScreenStream);
  const setScreenStreamOptions = useEmulatorStore(
    (s) => s.setScreenStreamOptions
  );
  const tapScreen = useEmulatorStore((s) => s.tapScreen);
  const swipeScreen = useEmulatorStore((s) => s.swipeScreen);
  const sendKey = useEmulatorStore((s) => s.sendKey);
  const sendText = useEmulatorStore((s) => s.sendText);
  const toggleRotation = useEmulatorStore((s) => s.toggleRotation);
  const captureScreenshot = useEmulatorStore((s) => s.captureScreenshot);
  const installApk = useEmulatorStore((s) => s.installApk);

  const [textInput, setTextInput] = useState('');
  const [apkPath, setApkPath] = useState('');
  const [apkFeedback, setApkFeedback] = useState<string | null>(null);
  const [tapDot, setTapDot] = useState<{ x: number; y: number } | null>(null);
  const [isDraggingApk, setIsDraggingApk] = useState(false);

  const imgRef = useRef<HTMLImageElement>(null);
  const dragOriginRef = useRef<PointerOrigin | null>(null);
  const lastWheelRef = useRef(0);

  const isOnline = vmState.status === 'online';
  const canStreamInApp = mode === 'remote' || headless;
  const isHdPreset = screenMaxWidth >= 720;

  // Auto-resume on tab mount, auto-pause on tab unmount & document.hidden (zero idle CPU).
  useEffect(() => {
    const maybeResume = () => {
      const state = useEmulatorStore.getState();
      const canStream = state.mode === 'remote' || state.headless;
      if (
        state.vmState.status === 'online' &&
        canStream &&
        !document.hidden &&
        !state.screenPausedByUser
      ) {
        void state.startScreenStream({ isAuto: true });
      }
    };

    maybeResume();

    const handleVisibility = () => {
      if (document.hidden) {
        const state = useEmulatorStore.getState();
        if (state.screenStreaming) {
          void state.stopScreenStream({ isAuto: true });
        }
      } else {
        maybeResume();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      const state = useEmulatorStore.getState();
      if (state.screenStreaming) {
        void state.stopScreenStream({ isAuto: true });
      }
    };
  }, []);

  // Drag-and-drop .apk installation via Tauri webview event.
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;

    void getCurrentWebview()
      .onDragDropEvent((event) => {
        const payload = event.payload;
        if (payload.type === 'enter' || payload.type === 'over') {
          setIsDraggingApk(true);
        } else if (payload.type === 'leave') {
          setIsDraggingApk(false);
        } else if (payload.type === 'drop') {
          setIsDraggingApk(false);
          const apk = payload.paths.find((p) =>
            p.toLowerCase().endsWith('.apk')
          );
          if (!apk) return;
          setApkPath(apk);
          const state = useEmulatorStore.getState();
          if (state.vmState.status === 'online' && !state.installingApk) {
            setApkFeedback(null);
            void state.installApk(apk).then((result) => {
              if (result !== null) {
                setApkFeedback(result || 'Cài đặt APK thành công.');
                setApkPath('');
              }
            });
          }
        }
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});

    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  const mapPointerToDevice = (clientX: number, clientY: number) => {
    const img = imgRef.current;
    if (!img || !screenFrame) return null;
    const rect = img.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const relX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const relY = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return {
      devX: Math.round(relX * screenFrame.width),
      devY: Math.round(relY * screenFrame.height),
      pctX: relX * 100,
      pctY: relY * 100,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLImageElement>) => {
    if (!isOnline || !screenFrame || e.button !== 0) return;
    const mapped = mapPointerToDevice(e.clientX, e.clientY);
    if (!mapped) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragOriginRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      timeMs: performance.now(),
      devX: mapped.devX,
      devY: mapped.devY,
    };
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLImageElement>) => {
    const origin = dragOriginRef.current;
    dragOriginRef.current = null;
    if (!origin || !isOnline || !screenFrame) return;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const mapped = mapPointerToDevice(e.clientX, e.clientY);
    if (!mapped) return;

    const dx = e.clientX - origin.clientX;
    const dy = e.clientY - origin.clientY;
    const distance = Math.hypot(dx, dy);

    if (distance < TAP_THRESHOLD_PX) {
      setTapDot({ x: mapped.pctX, y: mapped.pctY });
      window.setTimeout(() => setTapDot(null), 260);
      void tapScreen(origin.devX, origin.devY);
    } else {
      const elapsed = performance.now() - origin.timeMs;
      const durationMs = Math.max(120, Math.min(800, Math.round(elapsed)));
      void swipeScreen(
        origin.devX,
        origin.devY,
        mapped.devX,
        mapped.devY,
        durationMs
      );
    }
  };

  const handlePointerCancel = () => {
    dragOriginRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLImageElement>) => {
    if (!isOnline || !screenFrame || e.deltaY === 0) return;
    const now = performance.now();
    if (now - lastWheelRef.current < WHEEL_THROTTLE_MS) return;
    lastWheelRef.current = now;

    const mapped = mapPointerToDevice(e.clientX, e.clientY);
    if (!mapped) return;

    const x = mapped.devX;
    const midY = Math.round(screenFrame.height * 0.5);
    const delta = Math.round(screenFrame.height * 0.22);
    const y1 = e.deltaY > 0 ? midY + delta : midY - delta;
    const y2 = e.deltaY > 0 ? midY - delta : midY + delta;
    void swipeScreen(x, y1, x, y2, 180);
  };

  const handleStageKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (!isOnline) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')
    ) {
      return;
    }

    let keycode: number | null = null;
    if (e.key === 'Escape') keycode = 4;
    else if (e.key === 'Backspace') keycode = 67;
    else if (e.key === 'Enter') keycode = 66;
    else if (e.key === 'ArrowUp') keycode = 19;
    else if (e.key === 'ArrowDown') keycode = 20;
    else if (e.key === 'ArrowLeft') keycode = 21;
    else if (e.key === 'ArrowRight') keycode = 22;

    if (keycode !== null) {
      e.preventDefault();
      void sendKey(keycode);
      return;
    }

    if (
      e.key.length === 1 &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey
    ) {
      e.preventDefault();
      void sendText(e.key);
    }
  };

  const handleToggleStream = () => {
    if (screenStreaming) {
      void stopScreenStream();
    } else {
      void startScreenStream({ fps: screenFps });
    }
  };

  const handleFpsChange = (fps: number) => {
    void setScreenStreamOptions({ fps });
  };

  const handleQualityToggle = () => {
    if (isHdPreset) {
      void setScreenStreamOptions({ maxWidth: 480, quality: 65 });
    } else {
      void setScreenStreamOptions({ maxWidth: 720, quality: 80 });
    }
  };

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    const val = textInput;
    if (!val.trim() || !isOnline) return;
    setTextInput('');
    void sendText(val);
  };

  const handleInstallApk = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = apkPath.trim();
    if (!target || !isOnline || installingApk) return;
    setApkFeedback(null);
    const result = await installApk(target);
    if (result !== null) {
      setApkFeedback(result || 'Cài đặt APK thành công.');
      setApkPath('');
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5">
      {/* Top Toolbar: Live/Pause, FPS, Quality, Stats, Hardware Keys */}
      <section className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#111115] px-3 py-2 ring-1 ring-white/10">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={handleToggleStream}
            disabled={!isOnline}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
              screenStreaming
                ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40 hover:bg-emerald-500/30'
                : 'bg-white/10 text-zinc-200 ring-1 ring-white/15 hover:bg-white/15'
            }`}
            title={screenStreaming ? 'Tạm dừng stream' : 'Bắt đầu stream'}
          >
            {screenStreaming ? (
              <>
                <Pause className="h-3 w-3" />
                Live
              </>
            ) : (
              <>
                <Play className="h-3 w-3" />
                Paused
              </>
            )}
          </button>

          <div className="flex items-center rounded-lg bg-black/40 p-0.5 ring-1 ring-white/10">
            {FPS_OPTIONS.map((fps) => (
              <button
                key={fps}
                onClick={() => handleFpsChange(fps)}
                disabled={!isOnline}
                className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium transition disabled:opacity-40 ${
                  screenFps === fps
                    ? 'bg-sky-500/25 text-sky-300'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {fps}
              </button>
            ))}
            <span className="px-1 text-[9px] text-zinc-500">FPS</span>
          </div>

          <button
            onClick={handleQualityToggle}
            disabled={!isOnline}
            title="Chuyển đổi độ nét luồng màn hình"
            className={`rounded-lg px-2 py-1 text-[10px] font-medium ring-1 transition disabled:opacity-40 ${
              isHdPreset
                ? 'bg-sky-500/20 text-sky-300 ring-sky-500/35'
                : 'bg-white/5 text-zinc-300 ring-white/10 hover:bg-white/10'
            }`}
          >
            {isHdPreset ? 'Nét 720p' : 'Nhẹ 480p'}
          </button>

          {screenFrame && (
            <div className="hidden items-center gap-1 text-[10px] font-mono sm:flex">
              <span className="rounded bg-white/5 px-1.5 py-0.5 text-zinc-300 ring-1 ring-white/10">
                {screenFrame.width}×{screenFrame.height}
              </span>
              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300 ring-1 ring-emerald-500/30">
                {screenFrame.frameMs} ms
              </span>
              {typeof screenFrame.sizeKb === 'number' && (
                <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-300 ring-1 ring-sky-500/30">
                  {screenFrame.sizeKb} KB
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() => void sendKey(4)}
            disabled={!isOnline}
            title="Back (KEYCODE_BACK = 4)"
            className="rounded-lg bg-white/5 p-1.5 text-zinc-300 transition hover:bg-white/15 hover:text-white disabled:opacity-35"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => void sendKey(3)}
            disabled={!isOnline}
            title="Home (KEYCODE_HOME = 3)"
            className="rounded-lg bg-white/5 p-1.5 text-zinc-300 transition hover:bg-white/15 hover:text-white disabled:opacity-35"
          >
            <Circle className="h-3 w-3" />
          </button>
          <button
            onClick={() => void sendKey(187)}
            disabled={!isOnline}
            title="Recents (KEYCODE_APP_SWITCH = 187)"
            className="rounded-lg bg-white/5 p-1.5 text-zinc-300 transition hover:bg-white/15 hover:text-white disabled:opacity-35"
          >
            <Square className="h-3 w-3" />
          </button>
          <span className="mx-0.5 h-4 w-px bg-white/10" />
          <button
            onClick={() => void sendKey(24)}
            disabled={!isOnline}
            title="Volume Up (24)"
            className="rounded-lg bg-white/5 p-1.5 text-zinc-300 transition hover:bg-white/15 hover:text-white disabled:opacity-35"
          >
            <Volume2 className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => void sendKey(25)}
            disabled={!isOnline}
            title="Volume Down (25)"
            className="rounded-lg bg-white/5 p-1.5 text-zinc-300 transition hover:bg-white/15 hover:text-white disabled:opacity-35"
          >
            <Volume1 className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => void toggleRotation()}
            disabled={!isOnline}
            title={screenLandscape ? 'Xoay dọc (Portrait)' : 'Xoay ngang (Landscape)'}
            className={`rounded-lg p-1.5 transition disabled:opacity-35 ${
              screenLandscape
                ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                : 'bg-white/5 text-zinc-300 hover:bg-white/15 hover:text-white'
            }`}
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => void captureScreenshot()}
            disabled={!isOnline}
            title="Chụp ảnh màn hình"
            className="rounded-lg bg-white/5 p-1.5 text-zinc-300 transition hover:bg-white/15 hover:text-white disabled:opacity-35"
          >
            <Camera className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => void sendKey(26)}
            disabled={!isOnline}
            title="Power (26)"
            className="rounded-lg bg-rose-500/15 p-1.5 text-rose-300 transition hover:bg-rose-500/30 hover:text-rose-200 disabled:opacity-35"
          >
            <Power className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>

      {/* Main Live Screen Stage */}
      <section
        tabIndex={0}
        onKeyDown={handleStageKeyDown}
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-2xl bg-[#07070a] p-2 ring-1 ring-white/10 focus:outline-none focus:ring-emerald-500/40"
      >
        {screenFrame ? (
          <div className="relative flex h-full w-full items-center justify-center">
            <img
              ref={imgRef}
              src={screenFrame.dataUrl}
              alt="Android Live Screen"
              draggable={false}
              decoding="async"
              onPointerDown={handlePointerDown}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerCancel}
              onWheel={handleWheel}
              className="max-h-full max-w-full cursor-pointer select-none rounded-lg object-contain shadow-2xl ring-1 ring-white/15"
            />
            {tapDot && (
              <span
                style={{
                  left: `${tapDot.x}%`,
                  top: `${tapDot.y}%`,
                }}
                className="pointer-events-none absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 animate-ping rounded-full bg-emerald-400/50"
              />
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 text-center text-zinc-500">
            {isOnline && canStreamInApp ? (
              <>
                <Loader2 className="h-7 w-7 animate-spin text-emerald-400" />
                <p className="text-xs font-medium text-zinc-300">
                  Đang chờ khung hình đầu tiên từ thiết bị Android...
                </p>
                <p className="text-[11px] text-zinc-500">
                  Đang chạy stream ở tốc độ {screenFps} FPS
                </p>
              </>
            ) : isOnline && !canStreamInApp ? (
              <>
                <MonitorOff className="h-8 w-8 text-sky-400/70" />
                <p className="text-xs font-medium text-sky-300">
                  Android đang chạy ở Cửa sổ gốc GPU (60 FPS)
                </p>
                <p className="max-w-xs text-[11px] text-zinc-500">
                  Chế độ này không tốn CPU capture. Bấm nút &ldquo;Paused&rdquo; ở
                  trên nếu vẫn muốn xem stream phụ trong app.
                </p>
              </>
            ) : (
              <>
                <MonitorOff className="h-8 w-8 text-zinc-600" />
                <p className="text-xs font-medium text-zinc-400">
                  Thiết bị chưa trực tuyến
                </p>
                <p className="max-w-xs text-[11px] text-zinc-600">
                  Chuyển sang tab &ldquo;Điều khiển &amp; Log&rdquo; để khởi chạy
                  AVD hoặc kết nối Remote ADB.
                </p>
              </>
            )}
          </div>
        )}

        {isDraggingApk && (
          <div className="pointer-events-none absolute inset-2 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-emerald-400/70 bg-emerald-950/75 text-emerald-200 backdrop-blur-sm">
            <Upload className="h-8 w-8" />
            <p className="text-xs font-semibold">Thả file .apk vào đây để cài đặt</p>
          </div>
        )}
      </section>

      {/* Bottom Inputs: Send Text + Install APK + Feedback */}
      <section className="flex flex-col gap-1.5 rounded-2xl bg-[#111115] p-2.5 ring-1 ring-white/10">
        <div className="grid grid-cols-2 gap-2">
          <form onSubmit={handleSendText} className="flex items-center gap-1.5">
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              disabled={!isOnline}
              placeholder="Gửi văn bản (Enter)..."
              className="min-w-0 flex-1 rounded-lg bg-black/50 px-2.5 py-1.5 text-[11px] text-zinc-100 placeholder-zinc-500 ring-1 ring-white/10 focus:outline-none focus:ring-sky-500/50 disabled:opacity-40"
            />
            <button
              type="submit"
              disabled={!isOnline || !textInput.trim()}
              title="Gửi văn bản vào thiết bị"
              className="flex items-center gap-1 rounded-lg bg-sky-500/20 px-2.5 py-1.5 text-[11px] font-medium text-sky-300 ring-1 ring-sky-500/30 transition hover:bg-sky-500/30 disabled:opacity-40"
            >
              <Send className="h-3 w-3" />
              Gửi
            </button>
          </form>

          <form onSubmit={handleInstallApk} className="flex items-center gap-1.5">
            <input
              type="text"
              value={apkPath}
              onChange={(e) => setApkPath(e.target.value)}
              disabled={!isOnline || installingApk}
              placeholder="Kéo thả hoặc nhập .apk..."
              className="min-w-0 flex-1 rounded-lg bg-black/50 px-2.5 py-1.5 text-[11px] text-zinc-100 placeholder-zinc-500 ring-1 ring-white/10 focus:outline-none focus:ring-emerald-500/50 disabled:opacity-40"
            />
            <button
              type="submit"
              disabled={!isOnline || !apkPath.trim() || installingApk}
              title="Cài đặt APK qua ADB"
              className="flex shrink-0 items-center gap-1 rounded-lg bg-emerald-500/20 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300 ring-1 ring-emerald-500/30 transition hover:bg-emerald-500/30 disabled:opacity-40"
            >
              {installingApk ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <PackagePlus className="h-3 w-3" />
              )}
              Cài APK
            </button>
          </form>
        </div>

        {(lastScreenshotPath || apkFeedback) && (
          <div className="flex flex-wrap items-center gap-3 px-0.5 text-[10px]">
            {lastScreenshotPath && (
              <span className="truncate text-emerald-400">
                Screenshot: {lastScreenshotPath}
              </span>
            )}
            {apkFeedback && (
              <span className="truncate text-sky-300">{apkFeedback}</span>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
