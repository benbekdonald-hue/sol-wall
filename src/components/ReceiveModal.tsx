import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, RefreshCw, Share2, X } from 'lucide-react';
import { ASSET_MAP, CRYPTO_ASSETS } from '../config/chains.ts';
import type { AssetPrice, CryptoAssetId } from '../types/wallet.ts';
import { formatIdr, formatToken } from '../utils/format.ts';
import { generateShareableQrPngBlob, QrCodeSvg } from './QrCodeSvg.tsx';

interface ReceiveModalProps {
  isOpen: boolean;
  addresses: {
    solana: string | null;
    evm: string | null;
  };
  prices: Record<CryptoAssetId, AssetPrice>;
  defaultAssetId?: CryptoAssetId;
  isSyncingOnChain: boolean;
  onClose: () => void;
  onSyncOnChain: () => Promise<string | null>;
  onSimulateDeposit: (params: {
    assetId: CryptoAssetId;
    amount: number;
    memo?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
}

export const ReceiveModal: React.FC<ReceiveModalProps> = ({
  isOpen,
  addresses,
  prices,
  defaultAssetId = 'USDC_SOLANA',
  isSyncingOnChain,
  onClose,
  onSyncOnChain,
  onSimulateDeposit,
}) => {
  const [activeTab, setActiveTab] = useState<'qr' | 'simulate'>('qr');
  const [assetId, setAssetId] = useState<CryptoAssetId>(defaultAssetId);
  const [requestAmount, setRequestAmount] = useState('');
  const [copied, setCopied] = useState(false);
  const [shareMessage, setShareMessage] = useState<string | null>(null);
  const [exportingQr, setExportingQr] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const [simAmount, setSimAmount] = useState('50');
  const [simMemo, setSimMemo] = useState('');
  const [simSubmitting, setSimSubmitting] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setAssetId(defaultAssetId);
      setSyncNotice(null);
      setShareMessage(null);
      setSimError(null);
      const selected = ASSET_MAP[defaultAssetId];
      if (selected?.category === 'STABLECOIN') {
        setSimAmount('50');
      } else if (selected?.symbol === 'ETH') {
        setSimAmount('0.25');
      } else {
        setSimAmount('2');
      }
    }
  }, [isOpen, defaultAssetId]);

  const selectedAsset = ASSET_MAP[assetId] ?? ASSET_MAP.USDC_SOLANA;
  const targetAddress =
    selectedAsset.chainFamily === 'SOLANA' ? addresses.solana : addresses.evm;

  const qrPayload = useMemo(() => {
    if (!targetAddress) return '';
    const amt = Number.parseFloat(requestAmount);
    if (selectedAsset.chainFamily === 'SOLANA') {
      const params = new URLSearchParams();
      if (selectedAsset.contractOrMint) {
        params.set('spl-token', selectedAsset.contractOrMint);
      }
      if (Number.isFinite(amt) && amt > 0) {
        params.set('amount', amt.toString());
      }
      const query = params.toString();
      return query ? `solana:${targetAddress}?${query}` : targetAddress;
    }
    if (Number.isFinite(amt) && amt > 0) {
      return `ethereum:${targetAddress}?amount=${amt.toString()}`;
    }
    return targetAddress;
  }, [targetAddress, selectedAsset, requestAmount]);

  if (!isOpen) return null;

  const handleCopy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const buildShareCardBlob = () =>
    generateShareableQrPngBlob({
      qrValue: qrPayload,
      title: `Terima ${selectedAsset.symbol} · SolPay`,
      subtitle: `${selectedAsset.networkName} (${selectedAsset.layerLabel})`,
      address: targetAddress || '',
    });

  const handleDownloadQrPng = async () => {
    if (!targetAddress) return;
    setExportingQr(true);
    setShareMessage(null);
    try {
      const blob = await buildShareCardBlob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `solpay-${selectedAsset.symbol.toLowerCase()}-${selectedAsset.chainFamily.toLowerCase()}-qr.png`;
      link.click();
      URL.revokeObjectURL(url);
      setShareMessage('Gambar QR PNG berhasil diunduh dan siap dibagikan.');
    } catch {
      setShareMessage('Gagal membuat gambar QR PNG.');
    } finally {
      setExportingQr(false);
    }
  };

  const handleShareQrImage = async () => {
    if (!targetAddress) return;
    setExportingQr(true);
    setShareMessage(null);
    try {
      const blob = await buildShareCardBlob();
      const file = new File(
        [blob],
        `solpay-${selectedAsset.symbol.toLowerCase()}-qr.png`,
        { type: 'image/png' }
      );

      if (
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          title: `Alamat ${selectedAsset.symbol} (${selectedAsset.networkName})`,
          text: `Kirim ${selectedAsset.symbol} di jaringan ${selectedAsset.networkName} ke: ${targetAddress}`,
          files: [file],
        });
        setShareMessage('Gambar QR berhasil dibagikan.');
      } else if (
        navigator.clipboard &&
        typeof navigator.clipboard.write === 'function' &&
        typeof ClipboardItem !== 'undefined'
      ) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setShareMessage('Gambar QR tersalin ke clipboard. Anda bisa langsung tempel (Ctrl+V) ke chat.');
      } else {
        await handleDownloadQrPng();
      }
    } catch {
      // Fallback if user cancelled share sheet
    } finally {
      setExportingQr(false);
    }
  };

  const handleSync = async () => {
    setSyncNotice(null);
    const msg = await onSyncOnChain();
    if (msg) setSyncNotice(msg);
  };

  const handleSimulateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSimError(null);
    const num = Number.parseFloat(simAmount);
    if (!Number.isFinite(num) || num <= 0) {
      setSimError('Masukkan jumlah aset yang valid (> 0).');
      return;
    }

    setSimSubmitting(true);
    const res = await onSimulateDeposit({
      assetId,
      amount: num,
      memo: simMemo.trim() || undefined,
    });
    setSimSubmitting(false);

    if (!res.ok) {
      setSimError(res.error || 'Gagal memproses penerimaan aset.');
      return;
    }

    setSimMemo('');
    onClose();
  };

  const parsedSimAmount = Number.parseFloat(simAmount);
  const unitIdr = prices[assetId]?.idr ?? 0;
  const simIdrEstimate =
    Number.isFinite(parsedSimAmount) && parsedSimAmount > 0
      ? Math.round(parsedSimAmount * unitIdr)
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="receive-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 id="receive-modal-title" className="text-base font-bold text-slate-900">
            Terima Aset Kripto On-Chain
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            aria-label="Tutup modal terima"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="px-6 pt-4">
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setActiveTab('qr')}
              className={`rounded-md px-3 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'qr'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Alamat & Kode QR
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('simulate')}
              className={`rounded-md px-3 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'simulate'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Simulasi Terima Dana
            </button>
          </div>
        </div>

        <div className="px-6 pt-4">
          <label htmlFor="receive-asset-select" className="block text-xs font-medium text-slate-700">
            Pilih Aset & Jaringan (Layer 1 · Layer 2 · Stablecoin)
          </label>
          <select
            id="receive-asset-select"
            value={assetId}
            onChange={(e) => {
              const nextId = e.target.value as CryptoAssetId;
              setAssetId(nextId);
              setShareMessage(null);
              const nextAsset = ASSET_MAP[nextId];
              if (nextAsset?.category === 'STABLECOIN') setSimAmount('50');
              else if (nextAsset?.symbol === 'ETH') setSimAmount('0.25');
              else setSimAmount('2');
            }}
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600 cursor-pointer"
          >
            {CRYPTO_ASSETS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.symbol}) — {a.layerLabel} · {a.networkName}
              </option>
            ))}
          </select>
        </div>

        {!targetAddress ? (
          <div className="space-y-4 p-6 text-center">
            <p className="text-sm font-semibold text-slate-900">
              Alamat {selectedAsset.chainFamily === 'SOLANA' ? 'Solana' : 'EVM (L1/L2)'} Belum Tersedia
            </p>
            <p className="text-xs leading-relaxed text-slate-600">
              Silakan buat wallet baru, login dengan Seed Phrase / MetaMask / Phantom, atau masukkan alamat {selectedAsset.chainFamily === 'SOLANA' ? 'Solana' : 'EVM (0x...)'} Anda terlebih dahulu.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 cursor-pointer"
            >
              Atur Alamat Wallet
            </button>
          </div>
        ) : activeTab === 'qr' ? (
          <div className="space-y-4 p-6">
            <div>
              <label
                htmlFor="solana-pay-amount"
                className="block text-xs font-medium text-slate-600"
              >
                Nominal Permintaan ({selectedAsset.symbol}) — Opsional
              </label>
              <input
                id="solana-pay-amount"
                type="number"
                min="0"
                step="any"
                value={requestAmount}
                onChange={(e) => setRequestAmount(e.target.value)}
                placeholder={`Contoh: 25 ${selectedAsset.symbol}`}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
              />
            </div>

            <div className="flex flex-col items-center gap-3">
              <QrCodeSvg
                value={qrPayload}
                size={188}
                label={`Kode QR alamat ${selectedAsset.networkName}`}
              />
              <p className="text-center text-xs text-slate-500">
                Kirim aset <strong className="text-slate-700">{selectedAsset.symbol}</strong> melalui jaringan{' '}
                <strong className="text-slate-700">
                  {selectedAsset.networkName} ({selectedAsset.layerLabel})
                </strong>{' '}
                ke alamat di bawah ini.
              </p>

              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadQrPng}
                  disabled={exportingQr}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Unduh Gambar QR (PNG)</span>
                </button>
                <button
                  type="button"
                  onClick={handleShareQrImage}
                  disabled={exportingQr}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Bagikan Gambar QR</span>
                </button>
              </div>

              {shareMessage && (
                <p className="text-center text-xs font-medium text-emerald-700">
                  {shareMessage}
                </p>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">
                  Alamat {selectedAsset.chainFamily === 'SOLANA' ? 'Solana' : 'EVM (L1 & L2)'}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(targetAddress)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Tersalin</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Salin Alamat</span>
                    </>
                  )}
                </button>
              </div>
              <p className="mt-1 break-all font-mono text-xs text-slate-900 select-all">
                {targetAddress}
              </p>
            </div>

            {syncNotice && (
              <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                {syncNotice}
              </p>
            )}

            <div className="flex items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={handleSync}
                disabled={isSyncingOnChain}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw
                  className={`h-4 w-4 ${isSyncingOnChain ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{isSyncingOnChain ? 'Mengecek On-Chain...' : 'Cek Saldo On-Chain'}</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                Selesai
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSimulateSubmit} className="space-y-4 p-6">
            <p className="text-xs leading-relaxed text-slate-600">
              Tambahkan saldo uji coba untuk <strong>{selectedAsset.name}</strong> ({selectedAsset.networkName}) guna menguji portofolio L1/L2, pengiriman on-chain, dan pembayaran QRIS.
            </p>

            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="sim-amount" className="text-xs font-medium text-slate-700">
                  Jumlah ({selectedAsset.symbol})
                </label>
                <span className="text-xs text-slate-500 tabular-nums">
                  ≈ {formatIdr(simIdrEstimate)}
                </span>
              </div>
              <input
                id="sim-amount"
                type="number"
                min="0.0001"
                step="any"
                value={simAmount}
                onChange={(e) => setSimAmount(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-mono text-base font-medium text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                required
              />
              <div className="mt-2 flex flex-wrap gap-2">
                {(selectedAsset.category === 'STABLECOIN'
                  ? ['10', '25', '50', '100']
                  : selectedAsset.symbol === 'ETH'
                    ? ['0.05', '0.1', '0.25', '1']
                    : ['1', '5', '10', '25']
                ).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setSimAmount(preset)}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    +{preset} {selectedAsset.symbol}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="sim-memo" className="block text-xs font-medium text-slate-700">
                Catatan (Opsional)
              </label>
              <input
                id="sim-memo"
                type="text"
                value={simMemo}
                onChange={(e) => setSimMemo(e.target.value)}
                placeholder="Contoh: Deposit dari bursa"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
              />
            </div>

            {simError && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                {simError}
              </p>
            )}

            <div className="flex items-center justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={simSubmitting}
                className="rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
              >
                {simSubmitting
                  ? 'Memproses...'
                  : `Terima ${formatToken(Number.isFinite(parsedSimAmount) ? parsedSimAmount : 0, 2)} ${selectedAsset.symbol}`}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
