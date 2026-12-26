import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, ImagePlus, Loader2, X } from 'lucide-react';

interface QrScannerModalProps {
  onDetected: (rawText: string) => void;
  onClose: () => void;
}

/**
 * 內建純本機離線 QR Code 掃描器（100% 支援 iPhone 桌面 App 與 Android）：
 * - 不會跳轉離開桌面 App 去開 Safari，解決 iOS Safari 與主畫面儲存隔離問題
 * - 同時提供「即時後置鏡頭掃碼」與「拍照／相簿 QR 截圖解碼」雙重保險
 * - 全程在手機本機以 jsQR 離線運算，絕不外傳任何影像
 */
export function QrScannerModal({ onDetected, onClose }: QrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const detectedRef = useRef<boolean>(false);

  const [cameraStatus, setCameraStatus] = useState<'starting' | 'active' | 'error'>('starting');
  const [errorMsg, setErrorMsg] = useState<string>('');

  function stopCamera() {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }

  useEffect(() => {
    let cancelled = false;

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraStatus('error');
        setErrorMsg('此裝置無法開啟即時鏡頭，請直接點下方「拍照／選相簿 QR 截圖」掃描。');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 }
          },
          audio: false
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;

        video.srcObject = stream;
        // iOS 必要：確保行內播放而不跳全螢幕播放器
        video.setAttribute('playsinline', 'true');
        await video.play();
        setCameraStatus('active');

        let lastScanTime = 0;
        const scanLoop = (now: number) => {
          if (cancelled || detectedRef.current) return;

          if (now - lastScanTime >= 160 && video.readyState === video.HAVE_ENOUGH_DATA) {
            lastScanTime = now;
            const canvas = canvasRef.current;
            if (canvas && video.videoWidth > 0 && video.videoHeight > 0) {
              // 適度縮放以提高高解析度手機鏡頭的掃碼速度與容錯
              const maxSide = 720;
              const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
              canvas.width = Math.round(video.videoWidth * scale);
              canvas.height = Math.round(video.videoHeight * scale);
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const code = jsQR(imgData.data, imgData.width, imgData.height, {
                  inversionAttempts: 'dontInvert'
                });
                if (code?.data) {
                  detectedRef.current = true;
                  stopCamera();
                  onDetected(code.data);
                  return;
                }
              }
            }
          }
          rafRef.current = requestAnimationFrame(scanLoop);
        };

        rafRef.current = requestAnimationFrame(scanLoop);
      } catch {
        if (!cancelled) {
          setCameraStatus('error');
          setErrorMsg(
            '無法存取即時相機（可能尚未允許相機權限）。你可直接點下方「拍 QR 照片／選相簿截圖」一樣能立刻掃描！'
          );
        }
      }
    }

    startCamera();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [onDetected]);

  async function handleImageFileScan(file: File | undefined) {
    if (!file) return;
    setErrorMsg('');
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('無法讀取圖片'));
        image.src = url;
      });

      const canvas = document.createElement('canvas');
      const maxSide = 1200;
      const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('無法建立解碼畫布');

      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(imgData.data, imgData.width, imgData.height, {
        inversionAttempts: 'attemptBoth'
      });

      if (!code?.data) {
        setErrorMsg('這張圖片中辨識不到 QR Code，請再靠近一點重拍或確認 QR 圖案清晰完整。');
        return;
      }

      detectedRef.current = true;
      stopCamera();
      onDetected(code.data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '圖片 QR 解碼失敗');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Camera className="h-4 w-4 text-[#1e3a5f]" />
            App 內直接掃描舊手機加密 QR Code
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {/* 即時鏡頭掃描視窗 */}
          <div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-slate-900">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="h-full w-full object-cover"
            />
            <canvas ref={canvasRef} className="hidden" />

            {/* 掃描瞄準框 */}
            {cameraStatus === 'active' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-52 w-52 rounded-2xl border-2 border-emerald-400 shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]" />
              </div>
            )}

            {cameraStatus === 'starting' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-white">
                <Loader2 className="h-7 w-7 animate-spin text-blue-400" />
                <span className="mt-2 text-xs">正在開啟手機鏡頭...</span>
              </div>
            )}

            {cameraStatus === 'error' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center text-slate-200">
                <Camera className="h-9 w-9 text-slate-400" />
                <p className="mt-2 text-xs leading-relaxed">
                  請點下方按鈕直接拍照或選取 QR 截圖進行解碼
                </p>
              </div>
            )}
          </div>

          <p className="text-center text-xs text-slate-500">
            請將鏡頭對準舊手機（或電腦）上的「加密轉移 QR Code」，辨識到會自動帶入！
          </p>

          {errorMsg && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {errorMsg}
            </div>
          )}

          {/* 備援：拍照／從相簿選 QR 圖片 */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => handleImageFileScan(e.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <ImagePlus className="h-4 w-4 text-blue-600" />
            改用拍照或相簿 QR 截圖解碼
          </button>
        </div>
      </div>
    </div>
  );
}
