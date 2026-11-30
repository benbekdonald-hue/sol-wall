import React, { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowDownUp, ArrowUpRight } from 'lucide-react';
import { CRYPTO_ASSETS } from '../config/chains.ts';
import type { AssetCategory, CryptoAssetId, WalletState } from '../types/wallet.ts';
import { formatIdr, formatToken } from '../utils/format.ts';

interface AssetListSectionProps {
  wallet: WalletState;
  onReceiveAsset: (assetId: CryptoAssetId) => void;
  onSendAsset: (assetId: CryptoAssetId) => void;
  onSwapAsset: (assetId: CryptoAssetId) => void;
}

export const AssetListSection: React.FC<AssetListSectionProps> = ({
  wallet,
  onReceiveAsset,
  onSendAsset,
  onSwapAsset,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | AssetCategory>('ALL');
  const [hideZero, setHideZero] = useState(false);

  const visibleAssets = useMemo(() => {
    return CRYPTO_ASSETS.filter((asset) => {
      if (categoryFilter !== 'ALL' && asset.category !== categoryFilter) {
        return false;
      }
      if (hideZero) {
        const bal = wallet.assetBalances[asset.id] ?? 0;
        if (bal <= 0) return false;
      }
      return true;
    }).sort((a, b) => {
      const balA = (wallet.assetBalances[a.id] ?? 0) * (wallet.prices[a.id]?.idr ?? 0);
      const balB = (wallet.assetBalances[b.id] ?? 0) * (wallet.prices[b.id]?.idr ?? 0);
      if (balB !== balA) return balB - balA;
      return 0;
    });
  }, [categoryFilter, hideZero, wallet.assetBalances, wallet.prices]);

  const counts = useMemo(() => {
    return {
      ALL: CRYPTO_ASSETS.length,
      L1: CRYPTO_ASSETS.filter((a) => a.category === 'L1').length,
      L2: CRYPTO_ASSETS.filter((a) => a.category === 'L2').length,
      STABLECOIN: CRYPTO_ASSETS.filter((a) => a.category === 'STABLECOIN').length,
    };
  }, []);

  return (
    <section
      id="assets"
      className="rounded-xl border border-slate-200 bg-white"
    >
      <div className="border-b border-slate-200 px-6 py-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Aset Kripto On-Chain
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Simpan aset Layer 1, Layer 2, dan Stablecoin secara on-chain · USDC & USDT Solana otomatis siap untuk QRIS
            </p>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={hideZero}
              onChange={(e) => setHideZero(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 cursor-pointer"
            />
            <span>Sembunyikan saldo 0</span>
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap rounded-lg bg-slate-100 p-1">
            {(
              [
                { id: 'ALL', label: `Semua (${counts.ALL})` },
                { id: 'L1', label: `Layer 1 (${counts.L1})` },
                { id: 'L2', label: `Layer 2 (${counts.L2})` },
                { id: 'STABLECOIN', label: `Stablecoin (${counts.STABLECOIN})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategoryFilter(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  categoryFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {visibleAssets.length === 0 ? (
        <div className="px-6 py-10 text-center">
          <p className="text-sm font-medium text-slate-700">
            Belum ada aset dengan saldo lebih dari 0 pada kategori ini.
          </p>
          <button
            type="button"
            onClick={() => setHideZero(false)}
            className="mt-2 text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
          >
            Tampilkan semua aset
          </button>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-3 pl-6 pr-3">Aset</th>
                  <th className="px-3 py-3">Layer & Jaringan</th>
                  <th className="px-3 py-3 text-right">Harga Spot (IDR)</th>
                  <th className="px-3 py-3 text-right">Saldo</th>
                  <th className="px-3 py-3 text-right">Nilai Rupiah</th>
                  <th className="py-3 pl-3 pr-6 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleAssets.map((asset) => {
                  const balance = wallet.assetBalances[asset.id] ?? 0;
                  const priceIdr = wallet.prices[asset.id]?.idr ?? 0;
                  const valueIdr = Math.round(balance * priceIdr);

                  return (
                    <tr key={asset.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 pl-6 pr-3">
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-800">
                            {asset.symbol}
                          </div>
                          <div>
                            <p className="font-semibold text-slate-900">{asset.name}</p>
                            <p className="text-xs text-slate-500">
                              {asset.symbol}
                              {asset.qrisEligible ? ' · Siap Bayar QRIS' : ''}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3.5 text-xs text-slate-600">
                        <span className="font-semibold text-slate-800">{asset.layerLabel}</span>
                        <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                        <span>{asset.networkName}</span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-right font-mono text-xs text-slate-600 tabular-nums">
                        {formatIdr(priceIdr)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {formatToken(balance, balance > 0 && balance < 1 ? 4 : 2)} {asset.symbol}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-right font-mono text-sm font-semibold text-slate-900 tabular-nums">
                        {formatIdr(valueIdr)}
                      </td>
                      <td className="whitespace-nowrap py-3.5 pl-3 pr-6 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onReceiveAsset(asset.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            <ArrowDownLeft className="h-3 w-3" aria-hidden="true" />
                            <span>Terima</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onSendAsset(asset.id)}
                            disabled={balance <= 0}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                          >
                            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                            <span>Kirim</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onSwapAsset(asset.id)}
                            disabled={balance <= 0}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                          >
                            <ArrowDownUp className="h-3 w-3" aria-hidden="true" />
                            <span>Swap</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile List */}
          <div className="divide-y divide-slate-100 md:hidden">
            {visibleAssets.map((asset) => {
              const balance = wallet.assetBalances[asset.id] ?? 0;
              const priceIdr = wallet.prices[asset.id]?.idr ?? 0;
              const valueIdr = Math.round(balance * priceIdr);

              return (
                <div key={asset.id} className="flex items-center justify-between gap-3 px-4 py-3.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">{asset.name}</p>
                    <p className="truncate text-xs text-slate-500">
                      {asset.layerLabel} · {asset.networkName}
                      {asset.qrisEligible ? ' · QRIS' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <p className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {formatToken(balance, 2)} {asset.symbol}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {formatIdr(valueIdr)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onReceiveAsset(asset.id)}
                      className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Terima
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
};
