import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  BookmarkPlus,
  BookUser,
  CheckCircle2,
  X,
} from 'lucide-react';
import { ASSET_MAP, CRYPTO_ASSETS } from '../config/chains.ts';
import type {
  ChainFamily,
  CryptoAssetId,
  FeeEstimateReport,
  FeeTier,
  TransactionRecord,
  WalletState,
} from '../types/wallet.ts';
import { parseCryptoQrPayload } from '../utils/cryptoQr.ts';
import { formatIdr, formatToken, truncateAddress } from '../utils/format.ts';
import { QrScanner } from './QrScanner.tsx';
import { TransactionFeeEstimator } from './TransactionFeeEstimator.tsx';

interface SendModalProps {
  isOpen: boolean;
  wallet: WalletState;
  authToken: string | null;
  defaultAssetId?: CryptoAssetId;
  defaultToAddress?: string;
  onClose: () => void;
  onSend: (params: {
    assetId: CryptoAssetId;
    toAddress: string;
    amount: number;
    feeTier: FeeTier;
    memo?: string;
  }) => Promise<{
    ok: boolean;
    cancelled?: boolean;
    error?: string;
    transaction?: TransactionRecord;
  }>;
  onSaveToAddressBook: (params: {
    label: string;
    chainFamily: ChainFamily;
    address: string;
    notes?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onOpenAddressBook: () => void;
  onViewReceipt: (tx: TransactionRecord) => void;
}

export const SendModal: React.FC<SendModalProps> = ({
  isOpen,
  wallet,
  authToken,
  defaultAssetId = 'ETH_MAINNET',
  defaultToAddress = '',
  onClose,
  onSend,
  onSaveToAddressBook,
  onOpenAddressBook,
  onViewReceipt,
}) => {
  const [assetId, setAssetId] = useState<CryptoAssetId>(defaultAssetId);
  const [toAddress, setToAddress] = useState(defaultToAddress);
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [feeTier, setFeeTier] = useState<FeeTier>('standard');
  const [feeUserSelected, setFeeUserSelected] = useState(false);
  const [feeEstimate, setFeeEstimate] = useState<FeeEstimateReport | null>(null);
  const [feeLoading, setFeeLoading] = useState(false);
  const [feeError, setFeeError] = useState<string | null>(null);
  const [feeRefreshNonce, setFeeRefreshNonce] = useState(0);

  const [error, setError] = useState<string | null>(null);
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sentTx, setSentTx] = useState<TransactionRecord | null>(null);

  const [showSaveContact, setShowSaveContact] = useState(false);
  const [contactLabel, setContactLabel] = useState('');
  const [savingContact, setSavingContact] = useState(false);
  const [contactSavedNotice, setContactSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setAssetId(defaultAssetId);
      setToAddress(defaultToAddress);
      setAmount('');
      setMemo('');
      setFeeUserSelected(false);
      setError(null);
      setScanMessage(null);
      setSentTx(null);
      setShowSaveContact(false);
      setContactLabel('');
      setContactSavedNotice(null);
    }
  }, [isOpen, defaultAssetId, defaultToAddress]);

  useEffect(() => {
    if (!isOpen || !authToken) return;
    let cancelled = false;
    const loadEstimate = async () => {
      setFeeLoading(true);
      setFeeError(null);
      try {
        const res = await fetch(
          `/api/wallet/fee-estimate?assetId=${encodeURIComponent(assetId)}`,
          {
            headers: { Authorization: `Bearer ${authToken}` },
          }
        );
        const data = (await res.json()) as {
          estimate?: FeeEstimateReport;
          error?: string;
        };
        if (!cancelled) {
          if (res.ok && data.estimate) {
            setFeeEstimate(data.estimate);
            if (!feeUserSelected) {
              setFeeTier(data.estimate.recommendedTier);
            }
          } else {
            setFeeError(data.error || 'Gagal menganalisis biaya jaringan.');
          }
        }
      } catch {
        if (!cancelled) {
          setFeeError('Tidak dapat terhubung untuk estimasi gas.');
        }
      } finally {
        if (!cancelled) {
          setFeeLoading(false);
        }
      }
    };
    void loadEstimate();
    return () => {
      cancelled = true;
    };
  }, [isOpen, assetId, authToken, feeRefreshNonce, feeUserSelected]);

  if (!isOpen) return null;

  const selectedAsset = ASSET_MAP[assetId];
  const available = wallet.assetBalances[assetId] ?? 0;
  const priceIdr = wallet.prices[assetId]?.idr ?? 0;
  const parsedAmount = Number.parseFloat(amount);
  const idrEstimate =
    Number.isFinite(parsedAmount) && parsedAmount > 0
      ? Math.round(parsedAmount * priceIdr)
      : 0;

  const senderAddr =
    selectedAsset.chainFamily === 'SOLANA' ? wallet.addresses.solana : wallet.addresses.evm;

  const matchingContacts = wallet.addressBook.filter(
    (entry) => entry.chainFamily === selectedAsset.chainFamily
  );

  const alreadySaved = wallet.addressBook.some(
    (entry) =>
      entry.chainFamily === selectedAsset.chainFamily &&
      entry.address.toLowerCase() === toAddress.trim().toLowerCase()
  );

  const handleQrScanned = (decoded: string) => {
    setError(null);
    setScanMessage(null);
    const parsed = parseCryptoQrPayload(decoded);
    if (!parsed.valid || !parsed.address || !parsed.chainFamily) {
      setError(parsed.error || 'Kode QR tidak berisi alamat wallet kripto yang valid.');
      return;
    }

    setToAddress(parsed.address);
    if (parsed.suggestedAssetId && ASSET_MAP[parsed.suggestedAssetId]) {
      setAssetId(parsed.suggestedAssetId);
    } else if (parsed.chainFamily !== selectedAsset.chainFamily) {
      const firstMatching = CRYPTO_ASSETS.find(
        (a) => a.chainFamily === parsed.chainFamily
      );
      if (firstMatching) {
        setAssetId(firstMatching.id);
      }
    }

    if (parsed.amount && parsed.amount > 0) {
      setAmount(parsed.amount.toString());
    }
    if (parsed.label && !memo.trim()) {
      setMemo(`Transfer ke ${parsed.label}`);
    }

    setScanMessage(
      `Alamat ${parsed.chainFamily === 'SOLANA' ? 'Solana' : 'EVM'} terbaca dari QR (${truncateAddress(parsed.address, 8, 6)}).`
    );
  };

  const handleQuickSaveContact = async () => {
    if (!contactLabel.trim() || !toAddress.trim()) return;
    setSavingContact(true);
    const res = await onSaveToAddressBook({
      label: contactLabel.trim(),
      chainFamily: selectedAsset.chainFamily,
      address: toAddress.trim(),
    });
    setSavingContact(false);
    if (!res.ok) {
      setError(res.error || 'Gagal menyimpan kontak ke buku alamat.');
      return;
    }
    setContactSavedNotice(`Tersimpan sebagai "${contactLabel.trim()}" di Buku Alamat.`);
    setContactLabel('');
    setShowSaveContact(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!senderAddr) {
      setError(
        `Alamat ${selectedAsset.chainFamily === 'SOLANA' ? 'Solana' : 'EVM'} belum tersedia.`
      );
      return;
    }

    if (!toAddress.trim()) {
      setError('Masukkan atau pindai alamat tujuan terlebih dahulu.');
      return;
    }

    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Masukkan jumlah pengiriman yang valid (> 0).');
      return;
    }

    if (parsedAmount > available) {
      setError(`Saldo tidak mencukupi (tersedia ${available} ${selectedAsset.symbol}).`);
      return;
    }

    setSubmitting(true);
    const res = await onSend({
      assetId,
      toAddress: toAddress.trim(),
      amount: parsedAmount,
      feeTier,
      memo: memo.trim() || undefined,
    });
    setSubmitting(false);

    if (!res.ok) {
      if (!res.cancelled) {
        setError(res.error || 'Pengiriman gagal diproses.');
      }
      return;
    }

    if (res.transaction) {
      setSentTx(res.transaction);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="send-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
          <div className="flex items-center gap-2">
            <ArrowUpRight className="h-5 w-5 text-slate-700" aria-hidden="true" />
            <h2 id="send-modal-title" className="text-base font-bold text-slate-900">
              Kirim Aset On-Chain
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            aria-label="Tutup modal kirim"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {sentTx ? (
          <div className="space-y-5 p-6">
            <div className="flex flex-col items-center text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
                <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
              </div>
              <h3 className="mt-3 text-lg font-bold text-slate-900">
                Pengiriman Berhasil
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                {sentTx.networkName} · {sentTx.referenceCode}
              </p>
              <p className="mt-3 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                -{formatToken(sentTx.totalTokenAmount, 4)} {sentTx.primaryToken}
              </p>
              <p className="text-xs text-slate-500 tabular-nums">
                ≈ {formatIdr(sentTx.amountIdr)}
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => {
                  const tx = sentTx;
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
                className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                Selesai
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 p-6">
            <div>
              <label htmlFor="send-asset-select" className="block text-xs font-medium text-slate-700">
                Pilih Aset & Jaringan
              </label>
              <select
                id="send-asset-select"
                value={assetId}
                onChange={(e) => {
                  setAssetId(e.target.value as CryptoAssetId);
                  setFeeUserSelected(false);
                  setError(null);
                  setScanMessage(null);
                }}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600 cursor-pointer"
              >
                {CRYPTO_ASSETS.map((a) => {
                  const bal = wallet.assetBalances[a.id] ?? 0;
                  return (
                    <option key={a.id} value={a.id}>
                      {a.name} — {a.layerLabel} · {a.networkName} (Saldo: {formatToken(bal, 4)} {a.symbol})
                    </option>
                  );
                })}
              </select>
            </div>

            {/* QR Scanner + Address Book Picker */}
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">
                  Pindai QR Wallet atau Pilih Kontak
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAddressBook();
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline cursor-pointer"
                >
                  <BookUser className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Kelola Buku Alamat</span>
                </button>
              </div>

              <QrScanner
                mode="CRYPTO_ADDRESS"
                cameraButtonLabel="Scan QR Wallet"
                uploadButtonLabel="Unggah QR"
                onScanSuccess={handleQrScanned}
              />

              {matchingContacts.length > 0 && (
                <div className="pt-1">
                  <label
                    htmlFor="send-ab-picker"
                    className="block text-[11px] font-medium text-slate-600"
                  >
                    Kontak Tersimpan ({selectedAsset.chainFamily === 'SOLANA' ? 'Solana' : 'EVM L1/L2'})
                  </label>
                  <select
                    id="send-ab-picker"
                    value={
                      matchingContacts.find(
                        (c) => c.address.toLowerCase() === toAddress.trim().toLowerCase()
                      )?.id ?? ''
                    }
                    onChange={(e) => {
                      const entry = matchingContacts.find((c) => c.id === e.target.value);
                      if (entry) {
                        setToAddress(entry.address);
                        setError(null);
                        setContactSavedNotice(null);
                      }
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-emerald-600 focus:outline-none cursor-pointer"
                  >
                    <option value="">-- Pilih dari Buku Alamat ({matchingContacts.length}) --</option>
                    {matchingContacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label} — {truncateAddress(c.address, 8, 6)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {scanMessage && (
                <p className="text-xs font-medium text-emerald-700">{scanMessage}</p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="send-to-address" className="block text-xs font-medium text-slate-700">
                  Alamat Tujuan ({selectedAsset.chainFamily === 'SOLANA' ? 'Solana Base58' : 'EVM 0x...'})
                </label>
                {toAddress.trim().length >= 20 && !alreadySaved && (
                  <button
                    type="button"
                    onClick={() => setShowSaveContact((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline cursor-pointer"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Simpan ke Buku Alamat</span>
                  </button>
                )}
              </div>
              <input
                id="send-to-address"
                type="text"
                value={toAddress}
                onChange={(e) => {
                  setToAddress(e.target.value);
                  setContactSavedNotice(null);
                }}
                placeholder={
                  selectedAsset.chainFamily === 'SOLANA'
                    ? 'Contoh: HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH'
                    : 'Contoh: 0x71C7656EC7ab88b098defB751B7401B5f6d8976F'
                }
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-mono text-xs text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                required
              />

              {showSaveContact && !alreadySaved && (
                <div className="mt-2 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5">
                  <input
                    type="text"
                    value={contactLabel}
                    onChange={(e) => setContactLabel(e.target.value)}
                    placeholder="Nama kontak (misal: Toko / Ledger)"
                    className="flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={savingContact || !contactLabel.trim()}
                    onClick={handleQuickSaveContact}
                    className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    {savingContact ? 'Menyimpan...' : 'Simpan'}
                  </button>
                </div>
              )}

              {contactSavedNotice && (
                <p className="mt-1 text-xs font-medium text-emerald-700">{contactSavedNotice}</p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="send-amount" className="font-medium text-slate-700">
                  Jumlah ({selectedAsset.symbol})
                </label>
                <button
                  type="button"
                  onClick={() => setAmount(available.toString())}
                  className="font-mono font-semibold text-emerald-700 hover:underline cursor-pointer tabular-nums"
                >
                  Maks: {formatToken(available, 4)} {selectedAsset.symbol}
                </button>
              </div>
              <input
                id="send-amount"
                type="number"
                min="0"
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-mono text-base font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                required
              />
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                Estimasi nilai: {formatIdr(idrEstimate)} · Jaringan: {selectedAsset.networkName} ({selectedAsset.layerLabel})
              </p>
            </div>

            <div>
              <label htmlFor="send-memo" className="block text-xs font-medium text-slate-700">
                Catatan (Opsional)
              </label>
              <input
                id="send-memo"
                type="text"
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                placeholder="Contoh: Transfer ke cold wallet"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
              />
            </div>

            <TransactionFeeEstimator
              estimate={feeEstimate}
              loading={feeLoading}
              error={feeError}
              selectedTier={feeTier}
              onSelectTier={(tier) => {
                setFeeUserSelected(true);
                setFeeTier(tier);
              }}
              onRefresh={() => setFeeRefreshNonce((n) => n + 1)}
            />

            {error && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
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
                disabled={submitting || !senderAddr}
                className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Memproses...' : `Kirim ${selectedAsset.symbol}`}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
