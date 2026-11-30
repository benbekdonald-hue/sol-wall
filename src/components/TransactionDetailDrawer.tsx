import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  X,
} from 'lucide-react';
import type { TransactionRecord } from '../types/wallet.ts';
import { formatDateTimeWib, formatIdr, formatToken } from '../utils/format.ts';
import { getQrisCategory } from '../utils/qris.ts';

interface TransactionDetailDrawerProps {
  transaction: TransactionRecord | null;
  onClose: () => void;
}

export const TransactionDetailDrawer: React.FC<TransactionDetailDrawerProps> = ({
  transaction,
  onClose,
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showRawQris, setShowRawQris] = useState(false);

  if (!transaction) return null;

  const isQris = transaction.type === 'QRIS_PAYMENT';
  const isSend = transaction.type === 'SEND';
  const isSwap = transaction.type === 'SWAP';
  const isOutflow = isQris || isSend;
  const networkLabel = transaction.networkName || transaction.solanaNetwork;
  const fallbackExplorer = `https://solscan.io/account/${encodeURIComponent(transaction.walletAddress)}`;
  const explorerHref = (() => {
    const raw = transaction.explorerUrl?.trim();
    if (!raw) return fallbackExplorer;
    try {
      const parsed = new URL(raw);
      return parsed.protocol === 'https:' ? parsed.toString() : fallbackExplorer;
    } catch {
      return fallbackExplorer;
    }
  })();

  const copyValue = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const copyFullSummary = () => {
    const lines = [
      `Bukti Transaksi SolPay (${transaction.referenceCode})`,
      `Jenis: ${
        isQris
          ? 'Pembayaran QRIS (Konversi Otomatis)'
          : isSwap && transaction.swap
            ? `Swap DEX (${transaction.swap.protocol})`
            : isSend
              ? `Kirim ${transaction.primaryToken} (${networkLabel})`
              : `Terima ${transaction.primaryToken} (${networkLabel})`
      }`,
      `Waktu: ${formatDateTimeWib(transaction.timestamp)}`,
      `Nominal IDR: ${formatIdr(transaction.amountIdr)}`,
      `Aset: ${
        isQris
          ? transaction.conversion.deductions
              .map((d) => `${formatToken(d.amount, 4)} ${d.token}`)
              .join(' + ')
          : isSwap && transaction.swap
            ? `${formatToken(transaction.swap.fromAmount, 6)} ${transaction.swap.fromSymbol} → ${formatToken(transaction.swap.toAmount, 6)} ${transaction.swap.toSymbol}`
            : `${formatToken(transaction.totalTokenAmount, 6)} ${transaction.primaryToken}`
      }`,
      `Kurs Eksekusi: 1 ${transaction.primaryToken} = ${formatIdr(transaction.rateAtExecution)}`,
      isQris && transaction.qris
        ? `Merchant QRIS: ${transaction.qris.merchantName} (${transaction.qris.merchantCity}) · NMID ${transaction.qris.nmid}`
        : '',
      `Hash / Signature: ${transaction.solanaSignature}`,
    ]
      .filter(Boolean)
      .join('\n');

    copyValue('summary', lines);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tx-detail-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-lg flex-col border-l border-slate-200 bg-white shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="tx-detail-title" className="text-base font-bold text-slate-900">
              Detail Transaksi
            </h2>
            <p className="font-mono text-xs text-slate-500">
              {transaction.referenceCode}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            aria-label="Tutup detail transaksi"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 space-y-6 overflow-y-auto p-6">
          {/* Top Summary */}
          <div className="border-b border-slate-200 pb-6">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>
                {transaction.status === 'COMPLETED'
                  ? 'Transaksi Berhasil'
                  : transaction.status}
              </span>
              <span className="text-slate-400" aria-hidden="true">
                ·
              </span>
              <span className="text-slate-500 font-normal">
                {formatDateTimeWib(transaction.timestamp)}
              </span>
            </div>

            <p className="mt-3 font-mono text-3xl font-bold text-slate-900 tabular-nums">
              {isSwap ? '' : isOutflow ? '-' : '+'}
              {formatIdr(transaction.amountIdr)}
            </p>
            <p className="mt-1 text-sm text-slate-600">
              {isQris
                ? transaction.qris?.merchantName || 'Pembayaran QRIS'
                : isSwap && transaction.swap
                  ? `Swap ${formatToken(transaction.swap.fromAmount, 6)} ${transaction.swap.fromSymbol} → ${formatToken(transaction.swap.toAmount, 6)} ${transaction.swap.toSymbol}`
                  : isSend
                    ? `Pengiriman ${formatToken(transaction.totalTokenAmount, 6)} ${transaction.primaryToken} via ${networkLabel}`
                    : `Penerimaan ${formatToken(transaction.totalTokenAmount, 6)} ${transaction.primaryToken} via ${networkLabel}`}
            </p>
          </div>

          {/* Section 1: Auto Conversion / Swap Breakdown */}
          <div>
            <h3 className="text-xs font-semibold text-slate-500">
              {isQris
                ? 'Rincian Konversi Otomatis'
                : isSwap
                  ? 'Rincian Swap DEX On-Chain'
                  : 'Rincian Nilai Aset'}
            </h3>
            <dl className="mt-2.5 divide-y divide-slate-100 rounded-xl border border-slate-200 px-4 text-xs">
              {isQris ? (
                transaction.conversion.deductions.map((leg) => (
                  <div
                    key={leg.token}
                    className="flex items-center justify-between gap-4 py-3"
                  >
                    <dt className="text-slate-600">
                      Konversi {leg.token} ke IDR
                      <span className="block text-[11px] text-slate-400 tabular-nums">
                        Kurs: 1 {leg.token} = {formatIdr(leg.rateIdr)}
                      </span>
                    </dt>
                    <dd className="text-right font-mono font-semibold text-slate-900 tabular-nums">
                      -{formatToken(leg.amount, 4)} {leg.token}
                      <span className="block text-[11px] font-normal text-slate-500">
                        {formatIdr(leg.idrValue)}
                      </span>
                    </dd>
                  </div>
                ))
              ) : isSwap && transaction.swap ? (
                <>
                  <div className="flex items-center justify-between gap-4 py-3">
                    <dt className="text-slate-600">Protokol DEX</dt>
                    <dd className="text-right font-semibold text-emerald-700">
                      {transaction.swap.protocol}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 py-3">
                    <dt className="text-slate-600">Rute Likuiditas</dt>
                    <dd className="text-right font-medium text-slate-900">
                      {transaction.swap.routeLabel}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 py-3">
                    <dt className="text-slate-600">Aset Ditukar</dt>
                    <dd className="text-right font-mono font-semibold text-slate-900 tabular-nums">
                      -{formatToken(transaction.swap.fromAmount, 6)} {transaction.swap.fromSymbol}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 py-3">
                    <dt className="text-slate-600">Aset Diterima</dt>
                    <dd className="text-right font-mono font-semibold text-emerald-700 tabular-nums">
                      +{formatToken(transaction.swap.toAmount, 6)} {transaction.swap.toSymbol}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 py-3">
                    <dt className="text-slate-600">Pool Fee · Price Impact · Slippage</dt>
                    <dd className="text-right font-mono text-slate-700 tabular-nums">
                      {transaction.swap.poolFeePercent}% · {transaction.swap.priceImpactPercent}% ·{' '}
                      {(transaction.swap.slippageBps / 100).toFixed(1)}%
                    </dd>
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between gap-4 py-3">
                  <dt className="text-slate-600">
                    {isSend ? `Aset Dikirim (${transaction.primaryToken})` : `Aset Diterima (${transaction.primaryToken})`}
                    <span className="block text-[11px] text-slate-400 tabular-nums">
                      Harga Spot: 1 {transaction.primaryToken} = {formatIdr(transaction.rateAtExecution)}
                    </span>
                  </dt>
                  <dd className="text-right font-mono font-semibold text-slate-900 tabular-nums">
                    {isSend ? '-' : '+'}
                    {formatToken(transaction.totalTokenAmount, 6)} {transaction.primaryToken}
                    <span className="block text-[11px] font-normal text-slate-500">
                      {formatIdr(transaction.amountIdr)}
                    </span>
                  </dd>
                </div>
              )}
              {!isSwap && (
                <>
                  <div className="flex items-center justify-between py-3">
                    <dt className="text-slate-600">Biaya Konversi Otomatis</dt>
                    <dd className="font-mono font-medium text-emerald-700">Rp 0 (0%)</dd>
                  </div>
                  <div className="flex items-center justify-between py-3">
                    <dt className="text-slate-600">Biaya Jaringan Solana</dt>
                    <dd className="font-mono text-slate-700 tabular-nums">
                      {transaction.conversion.networkFeeSol} SOL (Disponsori)
                    </dd>
                  </div>
                </>
              )}
              <div className="flex items-center justify-between py-3">
                <dt className="font-semibold text-slate-900">
                  Total Ditetapkan (IDR)
                </dt>
                <dd className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                  {formatIdr(transaction.amountIdr)}
                </dd>
              </div>
            </dl>
          </div>

          {/* Section 2: QRIS Merchant Metadata */}
          {isQris && transaction.qris && (
            <div>
              <h3 className="text-xs font-semibold text-slate-500">
                Informasi Merchant QRIS
              </h3>
              <dl className="mt-2.5 divide-y divide-slate-100 rounded-xl border border-slate-200 px-4 text-xs">
                <div className="flex items-center justify-between gap-4 py-3">
                  <dt className="text-slate-500">Nama Merchant</dt>
                  <dd className="text-right font-semibold text-slate-900">
                    {transaction.qris.merchantName}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-3">
                  <dt className="text-slate-500">Kategori</dt>
                  <dd className="text-right font-medium text-slate-900">
                    {transaction.qris.category ||
                      getQrisCategory(
                        transaction.qris.merchantCategoryCode,
                        transaction.qris.merchantName
                      )}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-3">
                  <dt className="text-slate-500">Kota</dt>
                  <dd className="text-right text-slate-900">
                    {transaction.qris.merchantCity}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-3">
                  <dt className="text-slate-500">Penyedia / Acquirer</dt>
                  <dd className="text-right text-slate-900">
                    {transaction.qris.acquirer}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-3">
                  <dt className="text-slate-500">NMID</dt>
                  <dd className="font-mono text-slate-900">
                    {transaction.qris.nmid}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-3">
                  <dt className="text-slate-500">Tipe & Validasi CRC</dt>
                  <dd className="text-right text-slate-900">
                    {transaction.qris.isDynamic ? 'QRIS Dinamis' : 'QRIS Statis'} ·{' '}
                    {transaction.qris.crcValid ? 'CRC-16 Valid' : 'Terverifikasi'}
                  </dd>
                </div>
                <div className="py-3">
                  <button
                    type="button"
                    onClick={() => setShowRawQris((v) => !v)}
                    className="font-medium text-emerald-700 hover:underline cursor-pointer"
                  >
                    {showRawQris ? 'Sembunyikan Payload QRIS' : 'Lihat Payload QRIS Mentah'}
                  </button>
                  {showRawQris && (
                    <p className="mt-2 break-all rounded-lg bg-slate-50 p-2.5 font-mono text-[11px] text-slate-600">
                      {transaction.qris.rawPayload}
                    </p>
                  )}
                </div>
              </dl>
            </div>
          )}

          {/* Section 3: Blockchain Metadata */}
          <div>
            <h3 className="text-xs font-semibold text-slate-500">
              Detail Jaringan On-Chain
            </h3>
            <dl className="mt-2.5 divide-y divide-slate-100 rounded-xl border border-slate-200 px-4 text-xs">
              <div className="flex items-center justify-between gap-4 py-3">
                <dt className="text-slate-500">Jaringan</dt>
                <dd className="font-medium text-slate-900">{networkLabel}</dd>
              </div>
              <div className="py-3">
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500">Alamat Wallet Anda</dt>
                  <button
                    type="button"
                    onClick={() => copyValue('wallet', transaction.walletAddress)}
                    className="inline-flex items-center gap-1 text-emerald-700 hover:underline cursor-pointer"
                  >
                    {copiedKey === 'wallet' ? (
                      <>
                        <Check className="h-3 w-3" />
                        <span>Tersalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>Salin</span>
                      </>
                    )}
                  </button>
                </div>
                <dd className="mt-1 break-all font-mono text-[11px] text-slate-800">
                  {transaction.walletAddress}
                </dd>
              </div>
              {transaction.counterpartyAddress && (
                <div className="py-3">
                  <dt className="text-slate-500">
                    {isSend ? 'Alamat Tujuan' : 'Alamat Pengirim'}
                  </dt>
                  <dd className="mt-1 break-all font-mono text-[11px] text-slate-800">
                    {transaction.counterpartyAddress}
                  </dd>
                </div>
              )}
              <div className="py-3">
                <dt className="text-slate-500">Kontrak / Mint Address</dt>
                <dd className="mt-1 break-all font-mono text-[11px] text-slate-800">
                  {transaction.mintAddress}
                </dd>
              </div>
              <div className="py-3">
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500">Signature / Tx Hash</dt>
                  <button
                    type="button"
                    onClick={() => copyValue('sig', transaction.solanaSignature)}
                    className="inline-flex items-center gap-1 text-emerald-700 hover:underline cursor-pointer"
                  >
                    {copiedKey === 'sig' ? (
                      <>
                        <Check className="h-3 w-3" />
                        <span>Tersalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>Salin</span>
                      </>
                    )}
                  </button>
                </div>
                <dd className="mt-1 break-all font-mono text-[11px] text-slate-800">
                  {transaction.solanaSignature}
                </dd>
              </div>
              {transaction.memo && (
                <div className="py-3">
                  <dt className="text-slate-500">Catatan</dt>
                  <dd className="mt-1 text-slate-800">{transaction.memo}</dd>
                </div>
              )}
            </dl>
          </div>
        </div>

        {/* Drawer Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-6 py-4">
          <button
            type="button"
            onClick={copyFullSummary}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {copiedKey === 'summary' ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                <span>Struk Tersalin</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Salin Struk</span>
              </>
            )}
          </button>

          <a
            href={explorerHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
          >
            <span>Lihat di Explorer</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );
};
