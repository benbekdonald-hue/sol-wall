import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDownUp,
  CheckCircle2,
  RefreshCw,
  X,
} from 'lucide-react';
import { ASSET_MAP, CRYPTO_ASSETS } from '../config/chains.ts';
import type { CryptoAssetId, TransactionRecord, WalletState } from '../types/wallet.ts';
import { formatIdr, formatToken } from '../utils/format.ts';

interface SwapQuoteData {
  fromAssetId: CryptoAssetId;
  toAssetId: CryptoAssetId;
  fromAmount: number;
  toAmount: number;
  rateFromTo: number;
  protocol: string;
  routeLabel: string;
  poolFeePercent: number;
  priceImpactPercent: number;
  slippageBps: number;
  minReceived: number;
  gasEstimate: string;
  quoteSource: 'UNISWAP_V3_ONCHAIN' | 'JUPITER_SOLANA' | 'AMM_SPOT_ROUTER';
}

interface SwapModalProps {
  isOpen: boolean;
  wallet: WalletState;
  authToken: string | null;
  defaultFromAssetId?: CryptoAssetId;
  onClose: () => void;
  onSwap: (params: {
    fromAssetId: CryptoAssetId;
    toAssetId: CryptoAssetId;
    amount: number;
    slippageBps: number;
    quotePreview: {
      toAmount: number;
      protocol: string;
    };
  }) => Promise<{
    ok: boolean;
    cancelled?: boolean;
    error?: string;
    transaction?: TransactionRecord;
  }>;
  onViewReceipt: (tx: TransactionRecord) => void;
}

const SLIPPAGE_OPTIONS = [
  { bps: 30, label: '0.3%' },
  { bps: 50, label: '0.5%' },
  { bps: 100, label: '1.0%' },
];

export const SwapModal: React.FC<SwapModalProps> = ({
  isOpen,
  wallet,
  authToken,
  defaultFromAssetId = 'ETH_ARBITRUM',
  onClose,
  onSwap,
  onViewReceipt,
}) => {
  const [fromAssetId, setFromAssetId] = useState<CryptoAssetId>(defaultFromAssetId);
  const [toAssetId, setToAssetId] = useState<CryptoAssetId>(
    defaultFromAssetId === 'USDC_SOLANA' ? 'SOL_MAINNET' : 'USDC_SOLANA'
  );
  const [amount, setAmount] = useState('');
  const [slippageBps, setSlippageBps] = useState(50);

  const [quote, setQuote] = useState<SwapQuoteData | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [completedTx, setCompletedTx] = useState<TransactionRecord | null>(null);

  useEffect(() => {
    if (isOpen) {
      setFromAssetId(defaultFromAssetId);
      setToAssetId(
        defaultFromAssetId === 'USDC_SOLANA'
          ? 'SOL_MAINNET'
          : defaultFromAssetId === 'ETH_ARBITRUM'
            ? 'USDC_ARBITRUM'
            : 'USDC_SOLANA'
      );
      setAmount('');
      setQuote(null);
      setQuoteError(null);
      setSubmitError(null);
      setCompletedTx(null);
    }
  }, [isOpen, defaultFromAssetId]);

  const parsedAmount = Number.parseFloat(amount);

  useEffect(() => {
    if (!isOpen || !Number.isFinite(parsedAmount) || parsedAmount <= 0 || fromAssetId === toAssetId) {
      setQuote(null);
      setQuoteError(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setQuoting(true);
      setQuoteError(null);
      try {
        const res = await fetch(
          `/api/swap/quote?fromAssetId=${encodeURIComponent(fromAssetId)}&toAssetId=${encodeURIComponent(toAssetId)}&amount=${parsedAmount}&slippageBps=${slippageBps}`,
          {
            headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
          }
        );
        const data = (await res.json()) as { quote?: SwapQuoteData; error?: string };
        if (!cancelled) {
          if (res.ok && data.quote) {
            setQuote(data.quote);
          } else {
            setQuote(null);
            setQuoteError(data.error || 'Gagal memuat estimasi swap on-chain.');
          }
        }
      } catch {
        if (!cancelled) {
          setQuote(null);
          setQuoteError('Tidak dapat terhubung ke router DEX.');
        }
      } finally {
        if (!cancelled) setQuoting(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isOpen, fromAssetId, toAssetId, parsedAmount, slippageBps, authToken]);

  if (!isOpen) return null;

  const fromAsset = ASSET_MAP[fromAssetId];
  const toAsset = ASSET_MAP[toAssetId];
  const available = wallet.assetBalances[fromAssetId] ?? 0;
  const fromPriceIdr = wallet.prices[fromAssetId]?.idr ?? 0;
  const toPriceIdr = wallet.prices[toAssetId]?.idr ?? 0;

  const handleFlipDirection = () => {
    const prevFrom = fromAssetId;
    setFromAssetId(toAssetId);
    setToAssetId(prevFrom);
    setSubmitError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setSubmitError('Masukkan jumlah koin yang ingin di-swap (> 0).');
      return;
    }

    if (parsedAmount > available) {
      setSubmitError(`Saldo ${fromAsset.symbol} tidak mencukupi (tersedia ${available}).`);
      return;
    }

    if (!quote) {
      setSubmitError('Menunggu estimasi rute DEX selesai dimuat.');
      return;
    }

    setSubmitting(true);
    const res = await onSwap({
      fromAssetId,
      toAssetId,
      amount: parsedAmount,
      slippageBps,
      quotePreview: {
        toAmount: quote.toAmount,
        protocol: quote.protocol,
      },
    });
    setSubmitting(false);

    if (!res.ok) {
      if (!res.cancelled) {
        setSubmitError(res.error || 'Swap gagal dieksekusi.');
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
      aria-labelledby="swap-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
          <div className="flex items-center gap-2">
            <ArrowDownUp className="h-5 w-5 text-emerald-700" aria-hidden="true" />
            <div>
              <h2 id="swap-modal-title" className="text-base font-bold text-slate-900">
                Swap Koin On-Chain (DEX)
              </h2>
              <p className="text-xs text-slate-500">
                Uniswap V3 On-Chain Quoter · Jupiter Solana · Cross-Chain AMM
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            aria-label="Tutup modal swap"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {completedTx && completedTx.swap ? (
          <div className="space-y-5 p-6">
            <div className="flex flex-col items-center text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
                <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
              </div>
              <h3 className="mt-3 text-lg font-bold text-slate-900">Swap Berhasil</h3>
              <p className="mt-1 text-xs text-slate-500">
                {completedTx.swap.protocol} · {completedTx.referenceCode}
              </p>
              <p className="mt-3 font-mono text-xl font-bold text-slate-900 tabular-nums">
                {formatToken(completedTx.swap.fromAmount, 4)} {completedTx.swap.fromSymbol} →{' '}
                {formatToken(completedTx.swap.toAmount, 4)} {completedTx.swap.toSymbol}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                Nilai ≈ {formatIdr(completedTx.amountIdr)}
              </p>
            </div>

            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50 px-4 text-xs">
              <div className="flex items-center justify-between py-3">
                <span className="text-slate-500">Rute Eksekusi</span>
                <span className="font-medium text-slate-900 text-right">
                  {completedTx.swap.routeLabel}
                </span>
              </div>
              <div className="flex items-center justify-between py-3">
                <span className="text-slate-500">Mode Eksekusi</span>
                <span className="font-medium text-emerald-700">
                  {completedTx.swap.executionMode === 'ONCHAIN_BROADCAST'
                    ? 'Transaksi On-Chain Tersiar'
                    : 'Rute Quote On-Chain Live'}
                </span>
              </div>
              <div className="flex items-center justify-between py-3">
                <span className="text-slate-500">Biaya Pool LP</span>
                <span className="font-mono text-slate-900 tabular-nums">
                  {completedTx.swap.poolFeePercent}%
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  const tx = completedTx;
                  onClose();
                  onViewReceipt(tx);
                }}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                Lihat Detail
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
          <form onSubmit={handleSubmit} className="space-y-4 p-6">
            {/* From Token Card */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-600">Anda Menukar (Dari)</span>
                <button
                  type="button"
                  onClick={() => setAmount(available.toString())}
                  className="font-mono font-semibold text-emerald-700 hover:underline cursor-pointer tabular-nums"
                >
                  Saldo: {formatToken(available, 4)} {fromAsset.symbol}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <select
                  aria-label="Aset asal swap"
                  value={fromAssetId}
                  onChange={(e) => {
                    const next = e.target.value as CryptoAssetId;
                    setFromAssetId(next);
                    if (next === toAssetId) {
                      setToAssetId(fromAssetId);
                    }
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none cursor-pointer"
                >
                  {CRYPTO_ASSETS.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.symbol} · {a.networkName} ({formatToken(wallet.assetBalances[a.id] ?? 0, 3)})
                    </option>
                  ))}
                </select>

                <input
                  type="number"
                  min="0"
                  step="any"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-right font-mono text-base font-bold text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600 tabular-nums"
                  required
                />
              </div>

              <p className="text-right text-[11px] text-slate-500 tabular-nums">
                ≈{' '}
                {Number.isFinite(parsedAmount) && parsedAmount > 0
                  ? formatIdr(parsedAmount * fromPriceIdr)
                  : 'Rp 0'}
              </p>
            </div>

            {/* Flip Button */}
            <div className="flex justify-center -my-2 relative z-10">
              <button
                type="button"
                onClick={handleFlipDirection}
                className="rounded-full border border-slate-300 bg-white p-2 text-slate-700 shadow-sm hover:bg-slate-50 hover:text-emerald-700 cursor-pointer"
                aria-label="Tukar arah aset"
              >
                <ArrowDownUp className="h-4 w-4" />
              </button>
            </div>

            {/* To Token Card */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-600">Anda Menerima (Estimasi)</span>
                <span className="font-mono text-slate-500 tabular-nums">
                  Saldo: {formatToken(wallet.assetBalances[toAssetId] ?? 0, 4)} {toAsset.symbol}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <select
                  aria-label="Aset tujuan swap"
                  value={toAssetId}
                  onChange={(e) => {
                    const next = e.target.value as CryptoAssetId;
                    setToAssetId(next);
                    if (next === fromAssetId) {
                      setFromAssetId(toAssetId);
                    }
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none cursor-pointer"
                >
                  {CRYPTO_ASSETS.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.symbol} · {a.networkName}
                    </option>
                  ))}
                </select>

                <div className="flex items-center justify-end rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-base font-bold text-slate-900 tabular-nums">
                  {quoting ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      Menghitung...
                    </span>
                  ) : quote ? (
                    <span>{formatToken(quote.toAmount, 6)}</span>
                  ) : (
                    <span className="text-slate-400">0.00</span>
                  )}
                </div>
              </div>

              <p className="text-right text-[11px] text-slate-500 tabular-nums">
                ≈ {quote ? formatIdr(quote.toAmount * toPriceIdr) : 'Rp 0'}
              </p>
            </div>

            {/* Slippage Selector */}
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-600">Toleransi Slippage</span>
              <div className="inline-flex rounded-lg bg-slate-100 p-1">
                {SLIPPAGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.bps}
                    type="button"
                    onClick={() => setSlippageBps(opt.bps)}
                    className={`rounded-md px-2.5 py-1 font-mono text-xs font-semibold transition-colors cursor-pointer ${
                      slippageBps === opt.bps
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Live DEX Quote Breakdown */}
            {quote && (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white px-4 text-xs">
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-slate-500">Protokol & Pool</span>
                  <span className="font-semibold text-emerald-700">{quote.protocol}</span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-slate-500">Rute Likuiditas</span>
                  <span className="font-medium text-slate-800 text-right">{quote.routeLabel}</span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-slate-500">Kurs Swap</span>
                  <span className="font-mono text-slate-900 tabular-nums">
                    1 {fromAsset.symbol} = {formatToken(quote.rateFromTo, 6)} {toAsset.symbol}
                  </span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-slate-500">Minimal Diterima</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatToken(quote.minReceived, 6)} {toAsset.symbol}
                  </span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-slate-500">Fee Pool / Dampak Harga</span>
                  <span className="font-mono text-slate-700 tabular-nums">
                    {quote.poolFeePercent}% · {quote.priceImpactPercent}%
                  </span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-slate-500">Estimasi Gas On-Chain</span>
                  <span className="font-mono text-slate-700 tabular-nums">{quote.gasEstimate}</span>
                </div>
              </div>
            )}

            {(quoteError || submitError) && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{submitError || quoteError}</span>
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
                disabled={submitting || quoting || !quote || parsedAmount > available}
                className="rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                {submitting
                  ? 'Menukar Aset...'
                  : `Swap ${fromAsset.symbol} ke ${toAsset.symbol}`}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
