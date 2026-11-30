import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Fingerprint,
  Lock,
  ScanFace,
  X,
} from 'lucide-react';

export type BiometricMethod = 'FINGERPRINT' | 'FACE_ID';

export interface BiometricChallenge {
  title: string;
  subtitle: string;
  summaryLabel: string;
  summaryValue: string;
  riskLevel?: 'standard' | 'destructive';
}

interface BiometricAuthModalProps {
  isOpen: boolean;
  challenge: BiometricChallenge | null;
  method: BiometricMethod;
  onChangeMethod: (method: BiometricMethod) => void;
  onCancel: () => void;
  onSuccess: () => void;
}

type VerifyStage = 'IDLE' | 'SCANNING' | 'FAILED' | 'VERIFIED';

export const BiometricAuthModal: React.FC<BiometricAuthModalProps> = ({
  isOpen,
  challenge,
  method,
  onChangeMethod,
  onCancel,
  onSuccess,
}) => {
  const [stage, setStage] = useState<VerifyStage>('IDLE');
  const [attemptCount, setAttemptCount] = useState(0);
  const timerRef = useRef<number | null>(null);
  const completeTimerRef = useRef<number | null>(null);

  const clearTimers = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (completeTimerRef.current !== null) {
      window.clearTimeout(completeTimerRef.current);
      completeTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      clearTimers();
      setStage('IDLE');
      setAttemptCount(0);
    }
    return () => clearTimers();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && stage !== 'VERIFIED') {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, stage, onCancel]);

  if (!isOpen || !challenge) return null;

  const isDestructive = challenge.riskLevel === 'destructive';

  const runScan = (simulateFail = false) => {
    clearTimers();
    setStage('SCANNING');

    timerRef.current = window.setTimeout(() => {
      if (simulateFail) {
        setStage('FAILED');
        setAttemptCount((c) => c + 1);
        return;
      }

      setStage('VERIFIED');
      completeTimerRef.current = window.setTimeout(() => {
        onSuccess();
      }, 420);
    }, 950);
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="biometric-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-slate-700" aria-hidden="true" />
            <h2 id="biometric-modal-title" className="text-sm font-bold text-slate-900">
              Verifikasi Keamanan Biometrik
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={stage === 'VERIFIED'}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 cursor-pointer"
            aria-label="Batalkan verifikasi biometrik"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-6">
          {/* Method Selector */}
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              disabled={stage === 'SCANNING' || stage === 'VERIFIED'}
              onClick={() => {
                onChangeMethod('FINGERPRINT');
                if (stage === 'FAILED') setStage('IDLE');
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                method === 'FINGERPRINT'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Fingerprint className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sidik Jari</span>
            </button>
            <button
              type="button"
              disabled={stage === 'SCANNING' || stage === 'VERIFIED'}
              onClick={() => {
                onChangeMethod('FACE_ID');
                if (stage === 'FAILED') setStage('IDLE');
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                method === 'FACE_ID'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ScanFace className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Face ID</span>
            </button>
          </div>

          {/* Operation Summary */}
          <div
            className={`rounded-lg border p-3.5 ${
              isDestructive
                ? 'border-red-200 bg-red-50/70'
                : 'border-slate-200 bg-slate-50'
            }`}
          >
            <p className="text-xs font-bold text-slate-900">{challenge.title}</p>
            <p className="mt-0.5 text-xs text-slate-600">{challenge.subtitle}</p>
            <div className="mt-2.5 flex items-center justify-between border-t border-slate-200/80 pt-2.5 text-xs">
              <span className="text-slate-500">{challenge.summaryLabel}</span>
              <span
                className={`font-mono font-bold tabular-nums ${
                  isDestructive ? 'text-red-700' : 'text-slate-900'
                }`}
              >
                {challenge.summaryValue}
              </span>
            </div>
          </div>

          {/* Interactive Biometric Sensor Pad */}
          <div className="flex flex-col items-center py-2 text-center">
            <button
              type="button"
              onClick={() => runScan(false)}
              disabled={stage === 'SCANNING' || stage === 'VERIFIED'}
              aria-label={
                method === 'FACE_ID'
                  ? 'Mulai pemindaian wajah Face ID'
                  : 'Mulai pemindaian sidik jari'
              }
              className={`group relative flex h-24 w-24 items-center justify-center rounded-full border-2 transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 ${
                stage === 'VERIFIED'
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-700 scale-100'
                  : stage === 'FAILED'
                    ? 'border-red-500 bg-red-50 text-red-700 hover:bg-red-100/70'
                    : stage === 'SCANNING'
                      ? 'border-emerald-600 bg-emerald-50/60 text-emerald-700 scale-[1.03]'
                      : 'border-slate-300 bg-slate-50 text-slate-700 hover:border-emerald-600 hover:bg-emerald-50/40 hover:text-emerald-700'
              }`}
            >
              {stage === 'SCANNING' && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-[-5px] rounded-full border-2 border-emerald-600 border-t-transparent animate-spin"
                />
              )}

              {stage === 'VERIFIED' ? (
                <CheckCircle2 className="h-10 w-10 text-emerald-700" aria-hidden="true" />
              ) : stage === 'FAILED' ? (
                <AlertCircle className="h-10 w-10 text-red-600" aria-hidden="true" />
              ) : method === 'FACE_ID' ? (
                <ScanFace className="h-10 w-10" aria-hidden="true" />
              ) : (
                <Fingerprint className="h-10 w-10" aria-hidden="true" />
              )}
            </button>

            <div className="mt-4 space-y-1">
              <p className="text-sm font-semibold text-slate-900">
                {stage === 'VERIFIED'
                  ? 'Identitas Terverifikasi'
                  : stage === 'SCANNING'
                    ? method === 'FACE_ID'
                      ? 'Memindai wajah Anda...'
                      : 'Membaca sidik jari...'
                    : stage === 'FAILED'
                      ? 'Verifikasi Gagal'
                      : method === 'FACE_ID'
                        ? 'Ketuk sensor untuk verifikasi Face ID'
                        : 'Ketuk sensor untuk pindai sidik jari'}
              </p>
              <p className="text-xs text-slate-500">
                {stage === 'FAILED'
                  ? `Biometrik tidak cocok (percobaan ke-${attemptCount}). Silakan pindai ulang.`
                  : stage === 'VERIFIED'
                    ? 'Melanjutkan eksekusi transaksi...'
                    : 'Diperlukan untuk menyetujui tindakan sensitif pada wallet Anda.'}
              </p>
            </div>
          </div>

          {/* Actions */}
          <div className="space-y-2.5 border-t border-slate-200 pt-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onCancel}
                disabled={stage === 'VERIFIED'}
                className="flex-1 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => runScan(false)}
                disabled={stage === 'SCANNING' || stage === 'VERIFIED'}
                className={`flex-1 rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-50 cursor-pointer ${
                  isDestructive
                    ? 'bg-red-700 hover:bg-red-800'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {stage === 'SCANNING'
                  ? 'Memverifikasi...'
                  : stage === 'FAILED'
                    ? 'Coba Lagi'
                    : method === 'FACE_ID'
                      ? 'Verifikasi Face ID'
                      : 'Pindai Sidik Jari'}
              </button>
            </div>

            {stage !== 'SCANNING' && stage !== 'VERIFIED' && (
              <div className="text-center">
                <button
                  type="button"
                  onClick={() => runScan(true)}
                  className="text-[11px] font-medium text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  Uji skenario gagal biometrik
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
