import React, { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowDownUp,
  ArrowUpRight,
  BatteryLow,
  BookUser,
  Check,
  Copy,
  Edit3,
  KeyRound,
  LogOut,
  PlusCircle,
  QrCode,
  RefreshCw,
  ShieldCheck,
  UserCircle2,
  Wallet,
  WifiOff,
} from 'lucide-react';
import { CRYPTO_ASSETS } from '../config/chains.ts';
import type { PowerSaverStatus } from '../hooks/usePowerSaver.ts';
import type { PaymentPriority, PowerSaverMode, WalletState } from '../types/wallet.ts';
import type { BiometricMethod } from './BiometricAuthModal.tsx';
import { formatIdr, formatTimeAgo, formatToken, truncateAddress } from '../utils/format.ts';

interface BalanceOverviewProps {
  wallet: WalletState;
  isSyncingSolana: boolean;
  isRefreshingRates: boolean;
  isCreatingWallet: boolean;
  biometricEnabled: boolean;
  biometricLoginEnabled: boolean;
  biometricMethod: BiometricMethod;
  powerSaverMode: PowerSaverMode;
  powerSaverStatus: PowerSaverStatus;
  usingEnvPassword: boolean;
  userEmail?: string | null;
  onOpenQris: () => void;
  onOpenReceive: () => void;
  onOpenSend: () => void;
  onOpenSwap: () => void;
  onOpenAddressBook: () => void;
  onOpenWalletLogin: () => void;
  onOpenProfileSettings: () => void;
  onOpenChangePassword: () => void;
  onSignOutGoogle: () => void;
  onSyncOnChain: () => void;
  onRefreshRates: () => void;
  onChangePriority: (priority: PaymentPriority) => void;
  onCreateWallet: () => void;
  onRevealPhrase: () => void;
  onSetAddresses: (params: {
    solanaAddress: string | null;
    evmAddress: string | null;
  }) => Promise<{ ok: boolean; error?: string }>;
  onChangeBiometricConfig: (enabled: boolean, method: BiometricMethod) => void;
  onChangePowerSaverMode: (mode: PowerSaverMode) => void;
}

const PRIORITY_OPTIONS: { value: PaymentPriority; label: string }[] = [
  { value: 'AUTO_USDC_FIRST', label: 'Otomatis: USDC lalu USDT' },
  { value: 'AUTO_USDT_FIRST', label: 'Otomatis: USDT lalu USDC' },
  { value: 'USDC_ONLY', label: 'Hanya USDC' },
  { value: 'USDT_ONLY', label: 'Hanya USDT' },
];

const SAMPLE_SOLANA_ADDRESS = 'HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH';
const SAMPLE_EVM_ADDRESS = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';

export const BalanceOverview: React.FC<BalanceOverviewProps> = ({
  wallet,
  isSyncingSolana,
  isRefreshingRates,
  isCreatingWallet,
  biometricEnabled,
  biometricLoginEnabled,
  biometricMethod,
  powerSaverMode,
  powerSaverStatus,
  usingEnvPassword,
  userEmail,
  onOpenQris,
  onOpenReceive,
  onOpenSend,
  onOpenSwap,
  onOpenAddressBook,
  onOpenWalletLogin,
  onOpenProfileSettings,
  onOpenChangePassword,
  onSignOutGoogle,
  onSyncOnChain,
  onRefreshRates,
  onChangePriority,
  onCreateWallet,
  onRevealPhrase,
  onSetAddresses,
  onChangeBiometricConfig,
  onChangePowerSaverMode,
}) => {
  const [copiedKey, setCopiedKey] = useState<'sol' | 'evm' | null>(null);
  const [isEditingAddress, setIsEditingAddress] = useState(
    !wallet.addresses.solana && !wallet.addresses.evm
  );
  const [solInput, setSolInput] = useState(wallet.addresses.solana ?? '');
  const [evmInput, setEvmInput] = useState(wallet.addresses.evm ?? '');
  const [addressError, setAddressError] = useState<string | null>(null);
  const [savingAddress, setSavingAddress] = useState(false);

  useEffect(() => {
    const hasAny = Boolean(wallet.addresses.solana || wallet.addresses.evm);
    if (!hasAny) {
      setIsEditingAddress(true);
      setSolInput('');
      setEvmInput('');
    } else {
      setSolInput(wallet.addresses.solana ?? '');
      setEvmInput(wallet.addresses.evm ?? '');
      setIsEditingAddress(false);
    }
  }, [wallet.addresses.solana, wallet.addresses.evm]);

  let totalPortfolioIdr = 0;
  let totalPortfolioUsd = 0;
  let l1Idr = 0;
  let l2Idr = 0;
  let stableIdr = 0;

  for (const asset of CRYPTO_ASSETS) {
    const bal = wallet.assetBalances[asset.id] ?? 0;
    const price = wallet.prices[asset.id];
    const idr = bal * (price?.idr ?? 0);
    const usd = bal * (price?.usd ?? 0);
    totalPortfolioIdr += idr;
    totalPortfolioUsd += usd;
    if (asset.category === 'L1') l1Idr += idr;
    else if (asset.category === 'L2') l2Idr += idr;
    else stableIdr += idr;
  }

  const qrisReadyIdr = Math.round(
    wallet.balances.USDC * wallet.rates.usdcIdr +
      wallet.balances.USDT * wallet.rates.usdtIdr
  );

  const handleCopy = async (key: 'sol' | 'evm', value: string | null) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleSaveAddresses = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddressError(null);
    const sol = solInput.trim();
    const evm = evmInput.trim();

    if (!sol && !evm) {
      setAddressError('Masukkan minimal satu alamat Solana atau EVM (0x...).');
      return;
    }

    setSavingAddress(true);
    const res = await onSetAddresses({
      solanaAddress: sol || null,
      evmAddress: evm || null,
    });
    setSavingAddress(false);

    if (!res.ok) {
      setAddressError(res.error || 'Alamat wallet tidak valid.');
      return;
    }
    setIsEditingAddress(false);
  };

  return (
    <section id="overview" className="space-y-6">
      {/* Main Portfolio Hero */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-2">
            <p className="text-sm font-medium text-slate-600">
              Total Portofolio On-Chain (Layer 1 · Layer 2 · Stablecoin)
            </p>
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h1 className="text-3xl font-bold tracking-tight text-slate-900 tabular-nums sm:text-4xl">
                {formatIdr(totalPortfolioIdr)}
              </h1>
              <span className="font-mono text-sm text-slate-500 tabular-nums">
                ≈ ${formatToken(totalPortfolioUsd, 2)} USD
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1 text-xs text-slate-500">
              <span className="tabular-nums">
                1 USDC = {formatIdr(wallet.rates.usdcIdr)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                1 USDT = {formatIdr(wallet.rates.usdtIdr)}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {wallet.rates.source} ({formatTimeAgo(wallet.rates.updatedAt)})
              </span>
              <button
                type="button"
                onClick={onRefreshRates}
                disabled={isRefreshingRates}
                className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:text-emerald-800 disabled:opacity-50 cursor-pointer"
                title="Perbarui kurs & harga aset"
              >
                <RefreshCw
                  className={`h-3 w-3 ${isRefreshingRates ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Segarkan kurs</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenQris}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
            >
              <QrCode className="h-4 w-4" aria-hidden="true" />
              <span>Bayar QRIS</span>
            </button>
            <button
              type="button"
              onClick={onOpenReceive}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2"
            >
              <ArrowDownLeft className="h-4 w-4" aria-hidden="true" />
              <span>Terima</span>
            </button>
            <button
              type="button"
              onClick={onOpenSend}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2"
            >
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              <span>Kirim</span>
            </button>
            <button
              type="button"
              onClick={onOpenSwap}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2"
            >
              <ArrowDownUp className="h-4 w-4" aria-hidden="true" />
              <span>Swap</span>
            </button>
            <button
              type="button"
              onClick={onOpenAddressBook}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2"
            >
              <BookUser className="h-4 w-4" aria-hidden="true" />
              <span>Buku Alamat ({wallet.addressBook.length})</span>
            </button>
          </div>
        </div>

        {/* Hairline Summary Strip: Layer 1 / Layer 2 / Stablecoin / Ready QRIS */}
        <div className="mt-7 grid grid-cols-2 gap-4 border-t border-slate-200 pt-5 sm:grid-cols-4 sm:divide-x sm:divide-slate-200">
          <div className="sm:pr-4">
            <p className="text-xs font-medium text-slate-500">Layer 1 (SOL, ETH, BNB, AVAX)</p>
            <p className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums">
              {formatIdr(l1Idr)}
            </p>
          </div>
          <div className="sm:px-4">
            <p className="text-xs font-medium text-slate-500">Layer 2 (Arbitrum, Base, OP, POL)</p>
            <p className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums">
              {formatIdr(l2Idr)}
            </p>
          </div>
          <div className="sm:px-4">
            <p className="text-xs font-medium text-slate-500">Total Stablecoin</p>
            <p className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums">
              {formatIdr(stableIdr)}
            </p>
          </div>
          <div className="sm:pl-4">
            <p className="text-xs font-medium text-emerald-700">Siap Bayar QRIS (Solana)</p>
            <p className="mt-1 font-mono text-base font-bold text-emerald-700 tabular-nums">
              {formatIdr(qrisReadyIdr)}
            </p>
          </div>
        </div>
      </div>

      {/* Multi-Chain Wallet Addresses & Settings Card */}
      <div
        id="wallet"
        className="space-y-4 rounded-xl border border-slate-200 bg-white px-6 py-5"
      >
        {isEditingAddress || (!wallet.addresses.solana && !wallet.addresses.evm) ? (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Siapkan Wallet On-Chain Anda
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Buat wallet HD on-chain baru (Solana + EVM L1/L2 lengkap dengan 12 kata Seed Phrase) atau masukkan alamat wallet pribadi Anda masing-masing.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 self-start">
                <button
                  type="button"
                  onClick={onOpenWalletLogin}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Login Seed / MetaMask / Phantom</span>
                </button>
                <button
                  type="button"
                  onClick={onCreateWallet}
                  disabled={isCreatingWallet}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isCreatingWallet ? 'Membuat Wallet...' : 'Buat Wallet On-Chain Baru'}</span>
                </button>
              </div>
            </div>

            <form
              onSubmit={handleSaveAddresses}
              className="space-y-3 border-t border-slate-100 pt-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">
                  Atau Masukkan Alamat Wallet Sendiri
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSolInput(SAMPLE_SOLANA_ADDRESS);
                    setEvmInput(SAMPLE_EVM_ADDRESS);
                    setAddressError(null);
                  }}
                  className="text-xs font-medium text-emerald-700 hover:underline cursor-pointer"
                >
                  Isi Alamat Contoh (Solana & EVM)
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <label htmlFor="sol-addr-input" className="block text-xs font-medium text-slate-600">
                    Alamat Solana (SOL, USDC & USDT QRIS)
                  </label>
                  <input
                    id="sol-addr-input"
                    type="text"
                    value={solInput}
                    onChange={(e) => {
                      setSolInput(e.target.value);
                      setAddressError(null);
                    }}
                    placeholder="Base58 Solana (contoh: HN7cAB...)"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label htmlFor="evm-addr-input" className="block text-xs font-medium text-slate-600">
                    Alamat EVM Layer 1 & Layer 2 (ETH, Arbitrum, Base, OP, Polygon, BNB)
                  </label>
                  <input
                    id="evm-addr-input"
                    type="text"
                    value={evmInput}
                    onChange={(e) => {
                      setEvmInput(e.target.value);
                      setAddressError(null);
                    }}
                    placeholder="Alamat 0x... (contoh: 0xd8dA...)"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                  />
                </div>
              </div>

              {addressError && (
                <p className="text-xs font-medium text-red-700">{addressError}</p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={savingAddress}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {savingAddress ? 'Menyinkronkan...' : 'Simpan & Sinkronkan Alamat'}
                </button>
                {(wallet.addresses.solana || wallet.addresses.evm) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSolInput(wallet.addresses.solana ?? '');
                      setEvmInput(wallet.addresses.evm ?? '');
                      setAddressError(null);
                      setIsEditingAddress(false);
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  >
                    Batal
                  </button>
                )}
              </div>
            </form>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-900">
                  {wallet.walletMode === 'HD_WALLET'
                    ? 'Wallet On-Chain Multi-Chain Aktif'
                    : wallet.walletMode === 'EXTENSION'
                      ? 'Wallet Ekstensi Terhubung (MetaMask / Phantom)'
                      : 'Alamat Wallet Pribadi Terhubung (Mode Perantara / Watch)'}
                </p>
                <p className="text-xs text-slate-500">
                  Terhubung ke Solana Mainnet & 7 jaringan EVM Layer 1 / Layer 2
                  {wallet.onChainBalances.lastSyncedAt
                    ? ` · Terakhir sinkron ${formatTimeAgo(wallet.onChainBalances.lastSyncedAt)}`
                    : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onSyncOnChain}
                  disabled={isSyncingSolana}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isSyncingSolana ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{isSyncingSolana ? 'Menyinkronkan...' : 'Sinkronkan On-Chain'}</span>
                </button>

                {wallet.hasRecoveryPhrase && (
                  <button
                    type="button"
                    onClick={onRevealPhrase}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  >
                    <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Seed Phrase</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setSolInput(wallet.addresses.solana ?? '');
                    setEvmInput(wallet.addresses.evm ?? '');
                    setAddressError(null);
                    setIsEditingAddress(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                >
                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Ubah Alamat</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenWalletLogin}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                >
                  <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Login Seed / MetaMask / Phantom</span>
                </button>

                <button
                  type="button"
                  onClick={onCreateWallet}
                  disabled={isCreatingWallet}
                  className="text-xs font-medium text-emerald-700 hover:underline cursor-pointer whitespace-nowrap px-1"
                >
                  Buat Wallet Baru
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 md:grid-cols-2">
              <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-slate-500">
                    Solana (SOL · USDC & USDT QRIS)
                  </p>
                  <p className="truncate font-mono text-xs font-medium text-slate-900">
                    {wallet.addresses.solana
                      ? truncateAddress(wallet.addresses.solana, 10, 8)
                      : 'Belum diatur'}
                  </p>
                </div>
                {wallet.addresses.solana && (
                  <button
                    type="button"
                    onClick={() => handleCopy('sol', wallet.addresses.solana)}
                    className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
                  >
                    {copiedKey === 'sol' ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                        <span>Tersalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        <span>Salin</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-slate-500">
                    EVM L1 & L2 (ETH · Arbitrum · Base · OP · Polygon · BNB)
                  </p>
                  <p className="truncate font-mono text-xs font-medium text-slate-900">
                    {wallet.addresses.evm
                      ? truncateAddress(wallet.addresses.evm, 10, 8)
                      : 'Belum diatur'}
                  </p>
                </div>
                {wallet.addresses.evm && (
                  <button
                    type="button"
                    onClick={() => handleCopy('evm', wallet.addresses.evm)}
                    className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
                  >
                    {copiedKey === 'evm' ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                        <span>Tersalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        <span>Salin</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Settings Row: QRIS Priority, Biometric Auth, & Mode Hemat */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label
                htmlFor="priority-select"
                className="text-xs font-medium text-slate-600 whitespace-nowrap"
              >
                Sumber Bayar QRIS:
              </label>
              <select
                id="priority-select"
                value={wallet.priority}
                onChange={(e) => onChangePriority(e.target.value as PaymentPriority)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600 cursor-pointer"
              >
                {PRIORITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <label
                htmlFor="biometric-select"
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 whitespace-nowrap"
              >
                <ShieldCheck
                  className={`h-3.5 w-3.5 ${
                    biometricEnabled ? 'text-emerald-700' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <span>Biometrik:</span>
              </label>
              <select
                id="biometric-select"
                value={biometricEnabled ? biometricMethod : 'OFF'}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'OFF') {
                    onChangeBiometricConfig(false, biometricMethod);
                  } else {
                    onChangeBiometricConfig(true, val as BiometricMethod);
                  }
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600 cursor-pointer"
              >
                <option value="FINGERPRINT">Sidik Jari (Aktif)</option>
                <option value="FACE_ID">Face ID (Aktif)</option>
                <option value="OFF">Nonaktif</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <label
                htmlFor="power-saver-select"
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 whitespace-nowrap"
              >
                {powerSaverStatus.isLowBattery ? (
                  <BatteryLow className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                ) : !powerSaverStatus.online || powerSaverStatus.isSlowConnection ? (
                  <WifiOff className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                ) : null}
                <span>Mode Hemat:</span>
              </label>
              <select
                id="power-saver-select"
                value={powerSaverMode}
                onChange={(e) => onChangePowerSaverMode(e.target.value as PowerSaverMode)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600 cursor-pointer"
              >
                <option value="AUTO">Otomatis (Saat Lambat / Baterai Rendah)</option>
                <option value="ON">Aktif (Tunda Auto-Sync)</option>
                <option value="OFF">Nonaktif</option>
              </select>
            </div>

            <button
              type="button"
              onClick={onOpenProfileSettings}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <UserCircle2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              <span>Pengaturan Profil {biometricLoginEnabled ? '(Login Biometrik Aktif)' : ''}</span>
            </button>

            {!usingEnvPassword && (
              <button
                type="button"
                onClick={onOpenChangePassword}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                <KeyRound className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                <span>Ubah Password</span>
              </button>
            )}

            <button
              type="button"
              onClick={onSignOutGoogle}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
              title={userEmail ? `Keluar dari ${userEmail}` : 'Keluar akun'}
            >
              <LogOut className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              <span>{userEmail ? `Keluar (${userEmail})` : 'Keluar Akun'}</span>
            </button>
          </div>

          <div className="text-xs text-slate-500">
            {powerSaverStatus.isPowerSaverActive ? (
              <span className="font-medium text-amber-700">
                Mode Hemat aktif ({powerSaverStatus.reasonLabel}) · Sinkronisasi otomatis & kurs ditunda
              </span>
            ) : (
              <span>Sinkronisasi otomatis on-chain & kurs aktif setiap 60 detik</span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
