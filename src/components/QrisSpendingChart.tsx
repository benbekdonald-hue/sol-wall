import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { TransactionRecord } from '../types/wallet.ts';
import { formatIdr } from '../utils/format.ts';
import { getQrisCategory } from '../utils/qris.ts';

interface QrisSpendingChartProps {
  transactions: TransactionRecord[];
}

interface CategoryBucket {
  category: string;
  totalIdr: number;
  count: number;
  sharePercent: number;
  color: string;
}

const CATEGORY_COLORS: Record<string, string> = {
  'Kuliner & Kafe': '#047857',
  'Minimarket & Belanja': '#0F766E',
  'Transportasi & BBM': '#1D4ED8',
  'Tagihan & Digital': '#4338CA',
  'Layanan & Lainnya': '#475569',
};

function getMonthKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  const d = new Date(y, m - 1, 1);
  return new Intl.DateTimeFormat('id-ID', {
    month: 'long',
    year: 'numeric',
  }).format(d);
}

function formatCompactIdr(value: number): string {
  if (value >= 1_000_000) {
    const jt = value / 1_000_000;
    return `Rp ${jt % 1 === 0 ? jt.toFixed(0) : jt.toFixed(1).replace('.', ',')}jt`;
  }
  if (value >= 1_000) {
    return `Rp ${Math.round(value / 1_000)}rb`;
  }
  return `Rp ${value}`;
}

export const QrisSpendingChart: React.FC<QrisSpendingChartProps> = ({
  transactions,
}) => {
  const currentMonthKey = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }, []);

  const availableMonths = useMemo(() => {
    const set = new Set<string>([currentMonthKey]);
    for (const tx of transactions) {
      if (tx.type === 'QRIS_PAYMENT') {
        const key = getMonthKey(tx.timestamp);
        if (key) set.add(key);
      }
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [transactions, currentMonthKey]);

  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthKey);

  const { buckets, totalMonthlyIdr, totalMonthlyCount } = useMemo(() => {
    const qrisInMonth = transactions.filter(
      (tx) => tx.type === 'QRIS_PAYMENT' && getMonthKey(tx.timestamp) === selectedMonth
    );

    const map = new Map<string, { totalIdr: number; count: number }>();
    let total = 0;

    for (const tx of qrisInMonth) {
      const cat =
        tx.qris?.category ||
        getQrisCategory(tx.qris?.merchantCategoryCode ?? '', tx.qris?.merchantName ?? '');
      const current = map.get(cat) ?? { totalIdr: 0, count: 0 };
      current.totalIdr += tx.amountIdr;
      current.count += 1;
      map.set(cat, current);
      total += tx.amountIdr;
    }

    const list: CategoryBucket[] = Array.from(map.entries())
      .map(([category, data]) => ({
        category,
        totalIdr: data.totalIdr,
        count: data.count,
        sharePercent: total > 0 ? Math.round((data.totalIdr / total) * 100) : 0,
        color: CATEGORY_COLORS[category] ?? '#475569',
      }))
      .sort((a, b) => b.totalIdr - a.totalIdr);

    return {
      buckets: list,
      totalMonthlyIdr: total,
      totalMonthlyCount: qrisInMonth.length,
    };
  }, [transactions, selectedMonth]);

  return (
    <div className="border-b border-slate-200 px-6 py-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            Distribusi Pengeluaran QRIS Bulanan
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            Total {formatMonthLabel(selectedMonth)}: {formatIdr(totalMonthlyIdr)} · {totalMonthlyCount} transaksi QRIS
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label
            htmlFor="chart-month-select"
            className="text-xs font-medium text-slate-600 whitespace-nowrap"
          >
            Bulan:
          </label>
          <select
            id="chart-month-select"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600 cursor-pointer"
          >
            {availableMonths.map((month) => (
              <option key={month} value={month}>
                {formatMonthLabel(month)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {buckets.length === 0 ? (
        <div className="mt-4 rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center">
          <p className="text-xs font-medium text-slate-600">
            Belum ada pengeluaran QRIS pada {formatMonthLabel(selectedMonth)}.
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Grafik distribusi pengeluaran per kategori QRIS akan otomatis muncul setelah Anda melakukan transaksi QRIS.
          </p>
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
          <div className="h-56 w-full lg:col-span-7">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={buckets}
                margin={{ top: 8, right: 12, left: 4, bottom: 4 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="#E2E8F0"
                />
                <XAxis
                  dataKey="category"
                  tick={{ fill: '#475569', fontSize: 11 }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                  interval={0}
                  tickFormatter={(val: string) =>
                    val.length > 16 ? `${val.slice(0, 15)}…` : val
                  }
                />
                <YAxis
                  tick={{ fill: '#64748B', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={68}
                  tickFormatter={(val: number) => formatCompactIdr(val)}
                />
                <Tooltip
                  cursor={{ fill: '#F1F5F9' }}
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const item = payload[0].payload as CategoryBucket;
                    return (
                      <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-md">
                        <p className="text-xs font-bold text-slate-900">
                          {item.category}
                        </p>
                        <p className="mt-0.5 font-mono text-xs font-semibold text-emerald-700 tabular-nums">
                          {formatIdr(item.totalIdr)}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                          {item.count} transaksi · {item.sharePercent}% dari total
                        </p>
                      </div>
                    );
                  }}
                />
                <Bar dataKey="totalIdr" radius={[6, 6, 0, 0]} maxBarSize={52}>
                  {buckets.map((entry) => (
                    <Cell key={entry.category} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="divide-y divide-slate-100 lg:col-span-5 lg:border-l lg:border-slate-200 lg:pl-6">
            {buckets.map((item) => (
              <div
                key={item.category}
                className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: item.color }}
                      aria-hidden="true"
                    />
                    <span className="truncate text-xs font-semibold text-slate-800">
                      {item.category}
                    </span>
                  </div>
                  <p className="mt-0.5 pl-4.5 text-[11px] text-slate-500 tabular-nums">
                    {item.count} transaksi · {item.sharePercent}%
                  </p>
                </div>
                <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums shrink-0">
                  {formatIdr(item.totalIdr)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
