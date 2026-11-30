import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowDownUp,
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  Search,
  XCircle,
} from 'lucide-react';
import { ASSET_MAP } from '../config/chains.ts';
import type { TokenSymbol, TransactionRecord, TransactionType } from '../types/wallet.ts';
import {
  formatDateTimeWib,
  formatIdr,
  formatToken,
  truncateAddress,
} from '../utils/format.ts';
import { getQrisCategory } from '../utils/qris.ts';
import { QrisSpendingChart } from './QrisSpendingChart.tsx';

interface TransactionHistoryProps {
  transactions: TransactionRecord[];
  onSelectTransaction: (tx: TransactionRecord) => void;
  onOpenReceive: () => void;
  onOpenQris: () => void;
}

export const TransactionHistory: React.FC<TransactionHistoryProps> = ({
  transactions,
  onSelectTransaction,
  onOpenReceive,
  onOpenQris,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | TransactionType>('ALL');
  const [tokenFilter, setTokenFilter] = useState<'ALL' | 'L1_L2' | TokenSymbol>('ALL');

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (typeFilter !== 'ALL' && tx.type !== typeFilter) return false;
      if (tokenFilter === 'L1_L2') {
        const assetDef = tx.assetId ? ASSET_MAP[tx.assetId] : undefined;
        const isL1OrL2 = assetDef?.category === 'L1' || assetDef?.category === 'L2';
        if (!isL1OrL2) return false;
      } else if (tokenFilter !== 'ALL') {
        const usesToken =
          tx.type === 'QRIS_PAYMENT' &&
          tx.conversion.deductions.some((d) => d.token === tokenFilter);
        if (!usesToken && tx.primaryToken !== tokenFilter) return false;
      }
      if (!q) return true;
      const haystack = [
        tx.referenceCode,
        tx.solanaSignature,
        tx.memo ?? '',
        tx.networkName ?? '',
        tx.qris?.merchantName ?? '',
        tx.qris?.merchantCity ?? '',
        tx.qris?.nmid ?? '',
        tx.counterpartyAddress ?? '',
        tx.swap?.protocol ?? '',
        tx.swap?.fromSymbol ?? '',
        tx.swap?.toSymbol ?? '',
        String(tx.primaryToken),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [transactions, searchQuery, typeFilter, tokenFilter]);

  const handleExportCsv = () => {
    const headers = [
      'ID Referensi',
      'Waktu (WIB)',
      'Waktu (ISO)',
      'Tipe',
      'Jaringan',
      'Kategori QRIS',
      'Keterangan / Merchant',
      'NMID',
      'Rincian Token',
      'Total Token',
      'Kurs Eksekusi (IDR)',
      'Total IDR',
      'Biaya Konversi (IDR)',
      'Status',
      'Alamat Wallet',
      'Signature / Tx Hash',
    ];
    const rows = filtered.map((tx) => {
      const category =
        tx.type === 'QRIS_PAYMENT'
          ? tx.qris?.category ||
            getQrisCategory(tx.qris?.merchantCategoryCode ?? '', tx.qris?.merchantName ?? '')
          : tx.type === 'SWAP'
            ? 'Swap DEX On-Chain'
            : tx.type === 'SEND'
              ? 'Transfer Keluar'
              : 'Penerimaan Dana';

      const typeLabel =
        tx.type === 'QRIS_PAYMENT'
          ? 'Bayar QRIS'
          : tx.type === 'SWAP'
            ? 'Swap DEX'
            : tx.type === 'SEND'
              ? 'Kirim On-Chain'
              : 'Terima On-Chain';

      const tokenSummary =
        tx.type === 'QRIS_PAYMENT'
          ? tx.conversion.deductions.map((d) => `${d.amount} ${d.token}`).join(' + ')
          : tx.type === 'SWAP' && tx.swap
            ? `${tx.swap.fromAmount} ${tx.swap.fromSymbol} -> ${tx.swap.toAmount} ${tx.swap.toSymbol}`
            : `${tx.totalTokenAmount} ${tx.primaryToken}`;

      return [
        tx.referenceCode,
        formatDateTimeWib(tx.timestamp),
        tx.timestamp,
        typeLabel,
        tx.networkName || tx.solanaNetwork,
        category,
        tx.qris
          ? `${tx.qris.merchantName} (${tx.qris.merchantCity})`
          : tx.memo || typeLabel,
        tx.qris?.nmid ?? '-',
        tokenSummary,
        tx.totalTokenAmount.toString(),
        tx.rateAtExecution.toString(),
        tx.amountIdr.toString(),
        tx.conversion.conversionFeeIdr.toString(),
        tx.status,
        tx.walletAddress,
        tx.solanaSignature,
      ];
    });

    const formatSafeCsvCell = (value: unknown): string => {
      const raw = String(value ?? '');
      const neutralized = /^[ \t\r]*[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
      return `"${neutralized.replace(/"/g, '""')}"`;
    };

    const csvContent =
      '\uFEFF' +
      [headers, ...rows]
        .map((row) => row.map(formatSafeCsvCell).join(','))
        .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `solpay-riwayat-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section
      id="history"
      className="rounded-xl border border-slate-200 bg-white"
    >
      {/* Header & Controls */}
      <div className="border-b border-slate-200 px-6 py-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Riwayat Transaksi Detail
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Menampilkan {filtered.length} dari {transactions.length} transaksi · Klik baris untuk melihat rincian konversi & bukti Solana
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 self-start rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Ekspor CSV</span>
          </button>
        </div>

        {/* Filter & Search Toolbar */}
        <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'ALL', label: 'Semua' },
                  { id: 'QRIS_PAYMENT', label: 'Bayar QRIS' },
                  { id: 'SWAP', label: 'Swap DEX' },
                  { id: 'RECEIVE', label: 'Terima' },
                  { id: 'SEND', label: 'Kirim' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTypeFilter(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    typeFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'ALL', label: 'Semua Aset' },
                  { id: 'USDC', label: 'USDC' },
                  { id: 'USDT', label: 'USDT' },
                  { id: 'L1_L2', label: 'Layer 1 & 2' },
                ] as const
              ).map((asset) => (
                <button
                  key={asset.id}
                  type="button"
                  onClick={() => setTokenFilter(asset.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    tokenFilter === asset.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {asset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative w-full lg:w-72">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari merchant, ID, atau hash..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
            />
          </div>
        </div>
      </div>

      {/* Monthly QRIS Category Distribution Chart */}
      <QrisSpendingChart transactions={transactions} />

      {/* Empty State */}
      {transactions.length === 0 ? (
        <div className="px-6 py-14 text-center">
          <p className="text-sm font-semibold text-slate-900">
            Belum ada riwayat transaksi
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
            Buat atau hubungkan alamat on-chain untuk menyimpan aset Layer 1, Layer 2, serta USDC/USDT Solana yang siap dipakai membayar QRIS otomatis dalam Rupiah.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onOpenReceive}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
            >
              Terima Aset Kripto
            </button>
            <button
              type="button"
              onClick={onOpenQris}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Buka Pembayaran QRIS
            </button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-700">
            Tidak ada transaksi yang cocok dengan filter pencarian.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setTypeFilter('ALL');
              setTokenFilter('ALL');
            }}
            className="mt-2 text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
          >
            Reset filter
          </button>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-3 pl-6 pr-3">Waktu</th>
                  <th className="px-3 py-3">Aktivitas & Detail</th>
                  <th className="px-3 py-3 text-right">Aset</th>
                  <th className="px-3 py-3 text-right">Kurs</th>
                  <th className="px-3 py-3 text-right">Nilai Rupiah</th>
                  <th className="py-3 pl-3 pr-6 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((tx) => {
                  const isQris = tx.type === 'QRIS_PAYMENT';
                  const isSend = tx.type === 'SEND';
                  const isSwap = tx.type === 'SWAP';
                  const isOutflow = isQris || isSend;
                  const networkLabel = tx.networkName || tx.solanaNetwork;
                  const tokenSummary = isQris
                    ? tx.conversion.deductions
                        .map((d) => `-${formatToken(d.amount, 2)} ${d.token}`)
                        .join(' / ')
                    : isSwap && tx.swap
                      ? `${formatToken(tx.swap.fromAmount, 3)} ${tx.swap.fromSymbol} → +${formatToken(tx.swap.toAmount, 3)} ${tx.swap.toSymbol}`
                      : `${isSend ? '-' : '+'}${formatToken(tx.totalTokenAmount, 4)} ${tx.primaryToken}`;

                  return (
                    <tr
                      key={tx.id}
                      onClick={() => onSelectTransaction(tx)}
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectTransaction(tx);
                        }
                      }}
                      className="group cursor-pointer transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none"
                    >
                      <td className="whitespace-nowrap py-3.5 pl-6 pr-3 text-xs text-slate-600 tabular-nums">
                        {formatDateTimeWib(tx.timestamp)}
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="flex items-center gap-3">
                          <div
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                              isSwap
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                : isOutflow
                                  ? 'border-slate-200 bg-slate-50 text-slate-700'
                                  : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {isSwap ? (
                              <ArrowDownUp className="h-4 w-4" aria-hidden="true" />
                            ) : isOutflow ? (
                              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <ArrowDownLeft className="h-4 w-4" aria-hidden="true" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900">
                              {isQris
                                ? tx.qris?.merchantName || 'Pembayaran QRIS'
                                : isSwap && tx.swap
                                  ? `Swap ${tx.swap.fromSymbol} → ${tx.swap.toSymbol}`
                                  : isSend
                                    ? `Kirim ${tx.primaryToken} (${networkLabel})`
                                    : `Terima ${tx.primaryToken} (${networkLabel})`}
                            </p>
                            <p className="truncate text-xs text-slate-500">
                              {isQris
                                ? `${tx.qris?.category || getQrisCategory(tx.qris?.merchantCategoryCode ?? '', tx.qris?.merchantName ?? '')} · ${tx.qris?.acquirer || 'QRIS'} · ${tx.qris?.merchantCity || 'Indonesia'} · ${tx.referenceCode}`
                                : isSwap && tx.swap
                                  ? `${tx.swap.protocol} · ${tx.referenceCode}`
                                  : isSend
                                    ? `${tx.counterpartyAddress ? `Ke ${truncateAddress(tx.counterpartyAddress)} · ` : ''}${tx.referenceCode}`
                                    : `${tx.counterpartyAddress ? `Dari ${truncateAddress(tx.counterpartyAddress)} · ` : ''}${tx.referenceCode}`}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-right font-mono text-xs font-semibold tabular-nums">
                        <span className={isOutflow ? 'text-slate-900' : 'text-emerald-700'}>
                          {tokenSummary}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-right font-mono text-xs text-slate-500 tabular-nums">
                        {formatIdr(tx.rateAtExecution)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-right font-mono text-sm font-semibold tabular-nums">
                        <span className={isOutflow ? 'text-slate-900' : 'text-emerald-700'}>
                          {isSwap ? '' : isOutflow ? '-' : '+'}
                          {formatIdr(tx.amountIdr)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap py-3.5 pl-3 pr-6 text-right">
                        <div className="inline-flex items-center gap-1.5 text-xs font-medium">
                          {tx.status === 'COMPLETED' ? (
                            <>
                              <CheckCircle2
                                className="h-3.5 w-3.5 text-emerald-700"
                                aria-hidden="true"
                              />
                              <span className="text-slate-700">Berhasil</span>
                            </>
                          ) : tx.status === 'PENDING' ? (
                            <>
                              <Clock className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                              <span className="text-amber-700">Diproses</span>
                            </>
                          ) : (
                            <>
                              <XCircle className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
                              <span className="text-red-700">Gagal</span>
                            </>
                          )}
                          <ChevronRight
                            className="ml-1 h-4 w-4 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-500"
                            aria-hidden="true"
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List */}
          <div className="divide-y divide-slate-100 md:hidden">
            {filtered.map((tx) => {
              const isQris = tx.type === 'QRIS_PAYMENT';
              const isSend = tx.type === 'SEND';
              const isSwap = tx.type === 'SWAP';
              const isOutflow = isQris || isSend;
              const networkLabel = tx.networkName || tx.solanaNetwork;
              const tokenSummary = isQris
                ? tx.conversion.deductions
                    .map((d) => `-${formatToken(d.amount, 2)} ${d.token}`)
                    .join(' / ')
                : isSwap && tx.swap
                  ? `${formatToken(tx.swap.fromAmount, 3)} ${tx.swap.fromSymbol} → +${formatToken(tx.swap.toAmount, 3)} ${tx.swap.toSymbol}`
                  : `${isSend ? '-' : '+'}${formatToken(tx.totalTokenAmount, 4)} ${tx.primaryToken}`;

              return (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => onSelectTransaction(tx)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-4 text-left hover:bg-slate-50 cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {isQris
                        ? tx.qris?.merchantName || 'Pembayaran QRIS'
                        : isSwap && tx.swap
                          ? `Swap ${tx.swap.fromSymbol} → ${tx.swap.toSymbol}`
                          : isSend
                            ? `Kirim ${tx.primaryToken} (${networkLabel})`
                            : `Terima ${tx.primaryToken} (${networkLabel})`}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-slate-500">
                      {formatDateTimeWib(tx.timestamp)} · {tx.referenceCode}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`font-mono text-sm font-semibold tabular-nums ${
                        isOutflow ? 'text-slate-900' : 'text-emerald-700'
                      }`}
                    >
                      {isSwap ? '' : isOutflow ? '-' : '+'}
                      {formatIdr(tx.amountIdr)}
                    </p>
                    <p className="font-mono text-xs text-slate-500 tabular-nums">
                      {tokenSummary}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
};
