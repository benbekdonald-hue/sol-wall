import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  QrCode,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  PaymentPriority,
  TokenSymbol,
  TransactionRecord,
  WalletState,
} from '../types/wallet.ts';
import { formatIdr, formatToken } from '../utils/format.ts';
import { parseQrisPayload, SAMPLE_QRIS_MERCHANTS } from '../utils/qris.ts';
import { QrScanner } from './QrScanner.tsx';

interface QrisPayModalProps {
  isOpen: boolean;
  wallet: WalletState;
  onClose: () => void;
  onPayQris: (params: {
    rawQris: string;
    amountIdr: number;
    priority: PaymentPriority;
    merchantLabel: string;
  }) => Promise<{
    ok: boolean;
    cancelled?: boolean;
    error?: string;
    transaction?: TransactionRecord;
  }>;
  onOpenReceive: () => void;
  onViewReceipt: (tx: TransactionRecord) => void;
}

export const QrisPayModal: React.FC<QrisPayModalProps> = ({
  isOpen,
  wallet,
  onClose,
  onPayQris,
  onOpenReceive,
  onViewReceipt,
}) => {
  const [rawQris, setRawQris] = useState('');
  const [customAmountIdr, setCustomAmountIdr] = useState('');
  const [priority, setPriority] = useState<PaymentPriority>(wallet.priority);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [completedTx, setCompletedTx] = useState<TransactionRecord | null>(null);

  useEffect(() => {
    setPriority(wallet.priority);
  }, [wallet.priority]);

  useEffect(() => {
    if (!isOpen) {
      setCompletedTx(null);
      setSubmitError(null);
    }
  }, [isOpen]);

  const parsedQris = useMemo(() => {
    if (!rawQris.trim()) return null;
    return parseQrisPayload(rawQris);
  }, [rawQris]);

  const effectiveAmountIdr = useMemo(() => {
    if (parsedQris?.valid && parsedQris.info?.presetAmountIdr) {
      return parsedQris.info.presetAmountIdr;
    }
    const num = Number.parseInt(customAmountIdr.replace(/\D/g, ''), 10);
    return Number.isFinite(num) && num > 0 ? num : 0;
  }, [parsedQris, customAmountIdr]);

  const conversionPreview = useMemo(() => {
    if (effectiveAmountIdr <= 0) return null;

    const order: TokenSymbol[] =
      priority === 'AUTO_USDC_FIRST'
        ? ['USDC', 'USDT']
        : priority === 'AUTO_USDT_FIRST'
          ? ['USDT', 'USDC']
          : priority === 'USDC_ONLY'
            ? ['USDC']
            : ['USDT'];

    let remainingIdr = effectiveAmountIdr;
    const legs: { token: TokenSymbol; amount: number; rate: number; idr: number }[] = [];

    for (const token of order) {
      if (remainingIdr <= 0) break;
      const avail = wallet.balances[token];
      if (avail <= 0) continue;
      const rate = token === 'USDC' ? wallet.rates.usdcIdr : wallet.rates.usdtIdr;
      const maxIdr = avail * rate;
      if (maxIdr >= remainingIdr) {
        const needed = Math.round((remainingIdr / rate) * 1_000_000) / 1_000_000;
        legs.push({ token, amount: needed, rate, idr: remainingIdr });
        remainingIdr = 0;
      } else {
        const covered = Math.floor(maxIdr);
        if (covered > 0) {
          legs.push({ token, amount: avail, rate, idr: covered });
          remainingIdr -= covered;
        }
      }
    }

    return {
      sufficient: remainingIdr <= 1,
      shortfallIdr: Math.max(0, Math.ceil(remainingIdr)),
      legs,
    };
  }, [effectiveAmountIdr, priority, wallet.balances, wallet.rates]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!parsedQris?.valid || !parsedQris.info) {
      setSubmitError('Masukkan atau pindai kode QRIS yang valid terlebih dahulu.');
      return;
    }

    if (effectiveAmountIdr < 100) {
      setSubmitError('Masukkan nominal pembayaran minimal Rp 100.');
      return;
    }

    setIsSubmitting(true);
    const res = await onPayQris({
      rawQris,
      amountIdr: effectiveAmountIdr,
      priority,
      merchantLabel: `${parsedQris.info.merchantName} · ${parsedQris.info.merchantCity}`,
    });
    setIsSubmitting(false);

    if (!res.ok) {
      if (!res.cancelled) {
        setSubmitError(res.error || 'Pembayaran QRIS gagal diproses.');
      }
      return;
    }

    if (res.transaction) {
      setCompletedTx(res.transaction);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qris-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
          <div className="flex items-center gap-2">
            <QrCode className="h-5 w-5 text-emerald-700" aria-hidden="true" />
            <h2 id="qris-modal-title" className="text-base font-bold text-slate-900">
              Bayar QRIS Otomatis
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            aria-label="Tutup modal QRIS"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {completedTx ? (
          <div className="space-y-6 p-6">
            <div className="flex flex-col items-center text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
                <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
              </div>
              <h3 className="mt-3 text-lg font-bold text-slate-900">
                Pembayaran QRIS Berhasil
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                {completedTx.qris?.merchantName} · {completedTx.qris?.merchantCity}
              </p>
              <p className="mt-4 font-mono text-3xl font-bold text-slate-900 tabular-nums">
                {formatIdr(completedTx.amountIdr)}
              </p>
            </div>

            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50 px-4 text-xs">
              <div className="flex items-center justify-between py-3">
                <span className="text-slate-500">Dikonversi Otomatis Dari</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {completedTx.conversion.deductions
                    .map((d) => `${formatToken(d.amount, 4)} ${d.token}`)
                    .join(' + ')}
                </span>
              </div>
              <div className="flex items-center justify-between py-3">
                <span className="text-slate-500">Kurs Eksekusi</span>
                <span className="font-mono text-slate-900 tabular-nums">
                  1 USD = {formatIdr(completedTx.rateAtExecution)}
                </span>
              </div>
              <div className="flex items-center justify-between py-3">
                <span className="text-slate-500">Biaya Konversi & Jaringan</span>
                <span className="font-medium text-emerald-700">Gratis (Rp 0)</span>
              </div>
              <div className="flex items-center justify-between py-3">
                <span className="text-slate-500">Kode Referensi</span>
                <span className="font-mono font-medium text-slate-900">
                  {completedTx.referenceCode}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  const tx = completedTx;
                  onClose();
                  onViewReceipt(tx);
                }}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                Lihat Detail Lengkap
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 cursor-pointer"
              >
                Selesai
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5 p-6">
            {/* Scan / Upload Controls */}
            <div className="space-y-3">
              <QrScanner
                mode="QRIS"
                cameraButtonLabel="Pindai Kamera QRIS"
                uploadButtonLabel="Unggah Gambar QRIS"
                onScanSuccess={(decoded) => {
                  setRawQris(decoded);
                  setCustomAmountIdr('');
                  setSubmitError(null);
                }}
              />

              {/* Quick Sample Merchant QRIS Presets */}
              <div>
                <p className="text-xs font-medium text-slate-500">
                  Atau coba dengan contoh QRIS merchant:
                </p>
                <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {SAMPLE_QRIS_MERCHANTS.map((sample) => (
                    <button
                      key={sample.label}
                      type="button"
                      onClick={() => {
                        setRawQris(sample.payload);
                        setCustomAmountIdr('');
                        setSubmitError(null);
                      }}
                      className={`rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer ${
                        rawQris === sample.payload
                          ? 'border-emerald-700 bg-emerald-50'
                          : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                      }`}
                    >
                      <p className="truncate text-xs font-semibold text-slate-900">
                        {sample.label}
                      </p>
                      <p className="truncate text-[11px] text-slate-500">
                        {sample.description}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="raw-qris" className="block text-xs font-medium text-slate-700">
                  String Payload QRIS (EMVCo)
                </label>
                <textarea
                  id="raw-qris"
                  rows={2}
                  value={rawQris}
                  onChange={(e) => {
                    setRawQris(e.target.value);
                    setSubmitError(null);
                  }}
                  placeholder="Tempel string QRIS (dimulai 000201...) atau pilih contoh di atas"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                />
              </div>
            </div>

            {/* Parsed Merchant Preview */}
            {parsedQris && !parsedQris.valid && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{parsedQris.error}</span>
              </div>
            )}

            {parsedQris?.valid && parsedQris.info && (
              <div className="space-y-4 border-t border-slate-200 pt-4">
                <div className="flex items-start justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-500">
                      {parsedQris.info.acquirer} · {parsedQris.info.isDynamic ? 'QRIS Dinamis' : 'QRIS Statis'}
                    </p>
                    <p className="mt-0.5 truncate text-sm font-bold text-slate-900">
                      {parsedQris.info.merchantName}
                    </p>
                    <p className="text-xs text-slate-600">
                      {parsedQris.info.merchantCity} · NMID: <span className="font-mono">{parsedQris.info.nmid}</span>
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 shrink-0">
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    <span>{parsedQris.info.crcValid ? 'CRC Valid' : 'Terbaca'}</span>
                  </div>
                </div>

                {/* Amount Input or Locked Amount */}
                <div>
                  <label
                    htmlFor="qris-amount"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Nominal Pembayaran (IDR)
                  </label>
                  {parsedQris.info.presetAmountIdr ? (
                    <div className="mt-1.5 flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                      <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                        {formatIdr(parsedQris.info.presetAmountIdr)}
                      </span>
                      <span className="text-xs text-slate-500">Otomatis dari QRIS</span>
                    </div>
                  ) : (
                    <div className="relative mt-1.5">
                      <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-500">
                        Rp
                      </span>
                      <input
                        id="qris-amount"
                        type="number"
                        min="100"
                        max="10000000"
                        step="100"
                        value={customAmountIdr}
                        onChange={(e) => setCustomAmountIdr(e.target.value)}
                        placeholder="Masukkan nominal (misal: 25000)"
                        className="w-full rounded-lg border border-slate-300 py-2.5 pl-10 pr-3.5 font-mono text-base font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                        required
                      />
                    </div>
                  )}
                </div>

                {/* Auto-Conversion Breakdown */}
                <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800">
                      Konversi Otomatis ke Rupiah
                    </span>
                    <select
                      aria-label="Prioritas token konversi"
                      value={priority}
                      onChange={(e) => setPriority(e.target.value as PaymentPriority)}
                      className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 focus:border-emerald-600 focus:outline-none cursor-pointer"
                    >
                      <option value="AUTO_USDC_FIRST">USDC lalu USDT</option>
                      <option value="AUTO_USDT_FIRST">USDT lalu USDC</option>
                      <option value="USDC_ONLY">Hanya USDC</option>
                      <option value="USDT_ONLY">Hanya USDT</option>
                    </select>
                  </div>

                  {effectiveAmountIdr > 0 && conversionPreview ? (
                    conversionPreview.sufficient ? (
                      <div className="space-y-2 border-t border-slate-100 pt-2.5 text-xs">
                        {conversionPreview.legs.map((leg) => (
                          <div
                            key={leg.token}
                            className="flex items-center justify-between text-slate-700"
                          >
                            <span>
                              Potong {leg.token} (@ {formatIdr(leg.rate)})
                            </span>
                            <span className="font-mono font-semibold text-slate-900 tabular-nums">
                              -{formatToken(leg.amount, 4)} {leg.token} ({formatIdr(leg.idr)})
                            </span>
                          </div>
                        ))}
                        <div className="flex items-center justify-between text-slate-500">
                          <span>Biaya Konversi & Gas Solana</span>
                          <span className="font-medium text-emerald-700">Rp 0 (Gratis)</span>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                        <p>
                          Saldo USDC/USDT Anda belum mencukupi untuk pembayaran ini (kurang sekitar{' '}
                          <strong className="font-mono tabular-nums">
                            {formatIdr(conversionPreview.shortfallIdr)}
                          </strong>
                          ).
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenReceive();
                          }}
                          className="self-start font-semibold text-emerald-800 underline hover:text-emerald-900 cursor-pointer"
                        >
                          Terima / Tambah Dana Sekarang
                        </button>
                      </div>
                    )
                  ) : (
                    <p className="text-xs text-slate-500">
                      Masukkan nominal untuk melihat kalkulasi konversi otomatis USDC/USDT.
                    </p>
                  )}
                </div>
              </div>
            )}

            {submitError && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{submitError}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={
                  isSubmitting ||
                  !parsedQris?.valid ||
                  effectiveAmountIdr < 100 ||
                  !conversionPreview?.sufficient
                }
                className="rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                {isSubmitting
                  ? 'Memproses Pembayaran...'
                  : effectiveAmountIdr > 0
                    ? `Bayar ${formatIdr(effectiveAmountIdr)}`
                    : 'Bayar Sekarang'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
