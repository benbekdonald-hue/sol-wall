import React from 'react';
import { Activity, Flame, Gauge, RefreshCw, Zap } from 'lucide-react';
import type { FeeEstimateReport, FeeTier } from '../types/wallet.ts';
import { formatIdr, formatToken } from '../utils/format.ts';

interface TransactionFeeEstimatorProps {
  estimate: FeeEstimateReport | null;
  loading: boolean;
  error: string | null;
  selectedTier: FeeTier;
  onSelectTier: (tier: FeeTier) => void;
  onRefresh: () => void;
}

const TIER_ORDER: FeeTier[] = ['low', 'standard', 'fast'];

export const TransactionFeeEstimator: React.FC<TransactionFeeEstimatorProps> = ({
  estimate,
  loading,
  error,
  selectedTier,
  onSelectTier,
  onRefresh,
}) => {
  const congestionStyle =
    estimate?.congestionLevel === 'HIGH'
      ? 'border-red-200 bg-red-50 text-red-800'
      : estimate?.congestionLevel === 'MODERATE'
        ? 'border-amber-200 bg-amber-50 text-amber-800'
        : 'border-emerald-200 bg-emerald-50 text-emerald-800';

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Activity className="h-4 w-4 text-slate-700" aria-hidden="true" />
          <span className="text-xs font-bold text-slate-800">
            Estimator Biaya Gas & Kepadatan Jaringan
          </span>
        </div>

        <div className="flex items-center gap-2">
          {estimate && (
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${congestionStyle}`}
            >
              <span>Kepadatan: {estimate.congestionLabel}</span>
            </span>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
            title="Analisis ulang kondisi jaringan"
          >
            <RefreshCw
              className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Analisis</span>
          </button>
        </div>
      </div>

      {estimate && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
          <span>{estimate.metricSummary}</span>
          <span className="font-mono text-slate-500">
            {estimate.source} · {estimate.utilizationPercent}% beban
          </span>
        </div>
      )}

      {loading && !estimate ? (
        <div className="grid grid-cols-3 gap-2">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-24 animate-pulse rounded-lg border border-slate-200 bg-white"
            />
          ))}
        </div>
      ) : error && !estimate ? (
        <p className="text-xs text-red-700">{error}</p>
      ) : estimate ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {TIER_ORDER.map((tier) => {
            const opt = estimate.options[tier];
            const isSelected = selectedTier === tier;
            const isRecommended = estimate.recommendedTier === tier;

            return (
              <button
                key={tier}
                type="button"
                onClick={() => onSelectTier(tier)}
                className={`flex flex-col justify-between rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'border-emerald-700 bg-white ring-1 ring-emerald-700'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-900">
                      {tier === 'low' ? (
                        <Gauge className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                      ) : tier === 'standard' ? (
                        <Zap className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                      ) : (
                        <Flame className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                      )}
                      <span>{opt.label}</span>
                    </span>
                    {isRecommended && (
                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                        Disarankan
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">{opt.estimatedSecondsLabel}</p>
                </div>

                <div className="mt-2 border-t border-slate-100 pt-1.5">
                  <p className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                    {formatToken(opt.feeNative, 6)} {opt.feeSymbol}
                  </p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    ≈ {formatIdr(opt.feeIdr)} · {opt.gasPriceLabel}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
};
