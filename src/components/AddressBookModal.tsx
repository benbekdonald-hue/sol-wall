import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  BookUser,
  Check,
  Copy,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { AddressBookEntry, ChainFamily } from '../types/wallet.ts';
import { parseCryptoQrPayload } from '../utils/cryptoQr.ts';
import { truncateAddress } from '../utils/format.ts';
import { QrScanner } from './QrScanner.tsx';

interface AddressBookModalProps {
  isOpen: boolean;
  entries: AddressBookEntry[];
  onClose: () => void;
  onAddEntry: (params: {
    label: string;
    chainFamily: ChainFamily;
    address: string;
    notes?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onDeleteEntry: (id: string) => Promise<void>;
  onSendToEntry: (entry: AddressBookEntry) => void;
}

export const AddressBookModal: React.FC<AddressBookModalProps> = ({
  isOpen,
  entries,
  onClose,
  onAddEntry,
  onDeleteEntry,
  onSendToEntry,
}) => {
  const [filterChain, setFilterChain] = useState<'ALL' | ChainFamily>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);

  const [label, setLabel] = useState('');
  const [chainFamily, setChainFamily] = useState<ChainFamily>('SOLANA');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((entry) => {
      if (filterChain !== 'ALL' && entry.chainFamily !== filterChain) return false;
      if (!q) return true;
      return (
        entry.label.toLowerCase().includes(q) ||
        entry.address.toLowerCase().includes(q) ||
        (entry.notes ?? '').toLowerCase().includes(q)
      );
    });
  }, [entries, filterChain, searchQuery]);

  if (!isOpen) return null;

  const handleCopy = async (id: string, addr: string) => {
    try {
      await navigator.clipboard.writeText(addr);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleQrScanned = (decoded: string) => {
    const parsed = parseCryptoQrPayload(decoded);
    if (!parsed.valid || !parsed.address || !parsed.chainFamily) {
      setFormError(parsed.error || 'Kode QR tidak berisi alamat Solana atau EVM yang valid.');
      return;
    }
    setFormError(null);
    setChainFamily(parsed.chainFamily);
    setAddress(parsed.address);
    if (parsed.label && !label.trim()) {
      setLabel(parsed.label);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    const res = await onAddEntry({
      label: label.trim(),
      chainFamily,
      address: address.trim(),
      notes: notes.trim() || undefined,
    });
    setSaving(false);

    if (!res.ok) {
      setFormError(res.error || 'Gagal menyimpan kontak.');
      return;
    }

    setLabel('');
    setAddress('');
    setNotes('');
    setShowAddForm(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="address-book-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2">
            <BookUser className="h-5 w-5 text-emerald-700" aria-hidden="true" />
            <div>
              <h2 id="address-book-title" className="text-base font-bold text-slate-900">
                Buku Alamat (Solana & EVM)
              </h2>
              <p className="text-xs text-slate-500">
                Simpan alamat wallet tujuan yang sering digunakan untuk kirim aset lebih cepat
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            aria-label="Tutup buku alamat"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-6">
          {/* Toolbar */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="inline-flex rounded-lg bg-slate-100 p-1 self-start">
              {(
                [
                  { id: 'ALL', label: 'Semua' },
                  { id: 'SOLANA', label: 'Solana' },
                  { id: 'EVM', label: 'EVM (L1/L2)' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterChain(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    filterChain === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1 sm:w-52">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama atau alamat..."
                  className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowAddForm((v) => !v);
                  setFormError(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{showAddForm ? 'Tutup Form' : 'Tambah Kontak'}</span>
              </button>
            </div>
          </div>

          {/* Add Contact Form */}
          {showAddForm && (
            <form
              onSubmit={handleSubmit}
              className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-slate-900">
                  Simpan Alamat Baru
                </p>
                <QrScanner
                  mode="CRYPTO_ADDRESS"
                  onScanSuccess={handleQrScanned}
                  cameraButtonLabel="Scan QR Alamat"
                  uploadButtonLabel="Unggah QR"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="ab-label" className="block text-xs font-medium text-slate-700">
                    Label / Nama Kontak
                  </label>
                  <input
                    id="ab-label"
                    type="text"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="Contoh: Cold Wallet Ledger, Binance Deposit"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="ab-chain" className="block text-xs font-medium text-slate-700">
                    Keluarga Jaringan
                  </label>
                  <select
                    id="ab-chain"
                    value={chainFamily}
                    onChange={(e) => setChainFamily(e.target.value as ChainFamily)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600 cursor-pointer"
                  >
                    <option value="SOLANA">Solana (SOL · USDC · USDT)</option>
                    <option value="EVM">EVM L1 & L2 (ETH · Arbitrum · Base · OP · Polygon · BNB)</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="ab-address" className="block text-xs font-medium text-slate-700">
                  Alamat Wallet ({chainFamily === 'SOLANA' ? 'Base58 Solana' : '0x... EVM'})
                </label>
                <input
                  id="ab-address"
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder={
                    chainFamily === 'SOLANA'
                      ? 'HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH'
                      : '0x71C7656EC7ab88b098defB751B7401B5f6d8976F'
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                  required
                />
              </div>

              <div>
                <label htmlFor="ab-notes" className="block text-xs font-medium text-slate-700">
                  Catatan (Opsional)
                </label>
                <input
                  id="ab-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Misal: Hanya untuk Arbitrum / Solana USDC"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                />
              </div>

              {formError && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Alamat'}
                </button>
              </div>
            </form>
          )}

          {/* Entries List */}
          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 px-6 py-10 text-center">
              <p className="text-sm font-semibold text-slate-900">
                {entries.length === 0
                  ? 'Buku alamat masih kosong'
                  : 'Tidak ada kontak yang cocok'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {entries.length === 0
                  ? 'Tambahkan alamat Solana atau EVM yang sering dipakai agar tidak perlu mengetik ulang saat mengirim kripto.'
                  : 'Coba ubah filter jaringan atau kata kunci pencarian.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {filtered.map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-slate-900">{entry.label}</p>
                      <span className="text-xs font-medium text-slate-500">
                        {entry.chainFamily === 'SOLANA' ? 'Solana' : 'EVM (L1/L2)'}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate font-mono text-xs text-slate-600">
                      {truncateAddress(entry.address, 12, 10)}
                    </p>
                    {entry.notes && (
                      <p className="mt-0.5 text-[11px] text-slate-500">{entry.notes}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCopy(entry.id, entry.address)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      {copiedId === entry.id ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                          <span>Tersalin</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Salin</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onSendToEntry(entry);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                    >
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Kirim</span>
                    </button>

                    <button
                      type="button"
                      disabled={deletingId === entry.id}
                      onClick={async () => {
                        setDeletingId(entry.id);
                        await onDeleteEntry(entry.id);
                        setDeletingId(null);
                      }}
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:opacity-50 cursor-pointer"
                      aria-label={`Hapus ${entry.label}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
