import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { AlertCircle, Camera, FileUp, SwitchCamera, X } from 'lucide-react';

interface QrScannerProps {
  mode: 'QRIS' | 'CRYPTO_ADDRESS';
  onScanSuccess: (decodedText: string) => void;
  showUploadButton?: boolean;
  cameraButtonLabel?: string;
  uploadButtonLabel?: string;
  helperText?: string;
  autoCloseOnScan?: boolean;
}

export const QrScanner: React.FC<QrScannerProps> = ({
  mode,
  onScanSuccess,
  showUploadButton = true,
  cameraButtonLabel = 'Pindai Kamera',
  uploadButtonLabel = 'Unggah Gambar QR',
  helperText,
  autoCloseOnScan = true,
}) => {
  const [cameraActive, setCameraActive] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [scanError, setScanError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const onScanRef = useRef(onScanSuccess);

  useEffect(() => {
    onScanRef.current = onScanSuccess;
  }, [onScanSuccess]);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const startCamera = useCallback(
    async (lens: 'environment' | 'user' = facingMode) => {
      setScanError(null);
      stopCamera();

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setScanError(
          'Browser ini tidak mendukung akses kamera langsung. Gunakan unggah gambar QR.'
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: lens },
        });
        streamRef.current = stream;
        setCameraActive(true);

        requestAnimationFrame(() => {
          const videoEl = videoRef.current;
          if (!videoEl) return;
          videoEl.srcObject = stream;
          videoEl.play().catch(() => {});

          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');

          const tick = () => {
            const vid = videoRef.current;
            if (!vid || !streamRef.current) return;
            if (vid.readyState === vid.HAVE_ENOUGH_DATA && ctx && vid.videoWidth > 0) {
              canvas.width = vid.videoWidth;
              canvas.height = vid.videoHeight;
              ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
              const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const code = jsQR(imageData.data, imageData.width, imageData.height, {
                inversionAttempts: 'dontInvert',
              });
              if (code?.data) {
                onScanRef.current(code.data.trim());
                if (autoCloseOnScan) {
                  stopCamera();
                  return;
                }
              }
            }
            rafRef.current = requestAnimationFrame(tick);
          };

          rafRef.current = requestAnimationFrame(tick);
        });
      } catch {
        setScanError(
          mode === 'QRIS'
            ? 'Kamera tidak dapat diakses. Anda tetap bisa mengunggah foto QRIS atau memilih contoh merchant.'
            : 'Kamera tidak dapat diakses. Anda tetap bisa mengunggah gambar QR alamat atau menempelkannya langsung.'
        );
        stopCamera();
      }
    },
    [facingMode, mode, autoCloseOnScan, stopCamera]
  );

  const handleToggleLens = () => {
    const nextLens = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextLens);
    if (cameraActive) {
      startCamera(nextLens);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    setScanError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height);
        if (code?.data) {
          onScanRef.current(code.data.trim());
        } else {
          setScanError('Tidak menemukan kode QR yang terbaca pada gambar tersebut.');
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const defaultPrompt =
    mode === 'QRIS'
      ? 'Arahkan kamera ke kode QRIS merchant'
      : 'Arahkan kamera ke kode QR alamat Solana atau EVM (0x...)';

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => (cameraActive ? stopCamera() : startCamera(facingMode))}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            cameraActive
              ? 'border-emerald-700 bg-emerald-50 text-emerald-800'
              : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
          }`}
        >
          <Camera className="h-4 w-4" aria-hidden="true" />
          <span>{cameraActive ? 'Tutup Kamera' : cameraButtonLabel}</span>
        </button>

        {showUploadButton && (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <FileUp className="h-4 w-4 text-slate-600" aria-hidden="true" />
            <span>{uploadButtonLabel}</span>
          </button>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileUpload}
          className="hidden"
        />
      </div>

      {cameraActive && (
        <div className="relative overflow-hidden rounded-lg border border-slate-300 bg-slate-950">
          <video
            ref={videoRef}
            playsInline
            muted
            className="h-56 w-full object-cover"
          />

          {/* Scanning Reticle */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="h-36 w-36 rounded-xl border-2 border-emerald-400/90 shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]" />
          </div>

          <div className="absolute right-2.5 top-2.5 flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleToggleLens}
              className="inline-flex items-center gap-1 rounded-md bg-slate-900/80 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-slate-900 cursor-pointer"
              title="Ganti kamera depan/belakang"
            >
              <SwitchCamera className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ganti Lensa</span>
            </button>
            <button
              type="button"
              onClick={stopCamera}
              className="rounded-md bg-slate-900/80 p-1.5 text-white hover:bg-slate-900 cursor-pointer"
              aria-label="Hentikan kamera"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <p className="relative z-10 bg-slate-900 px-3 py-1.5 text-center text-xs text-slate-200">
            {helperText || defaultPrompt}
          </p>
        </div>
      )}

      {scanError && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{scanError}</span>
        </div>
      )}
    </div>
  );
};
