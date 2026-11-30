import React from 'react';
import { ArrowDownUp, BookUser, Lock, QrCode, UserCircle2 } from 'lucide-react';

interface HeaderProps {
  activeSection: 'overview' | 'assets' | 'history' | 'wallet';
  userEmail?: string | null;
  onNavigate: (section: 'overview' | 'assets' | 'history' | 'wallet') => void;
  onOpenQris: () => void;
  onOpenSwap: () => void;
  onOpenAddressBook: () => void;
  onOpenProfileSettings: () => void;
  onLockWallet: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeSection,
  userEmail,
  onNavigate,
  onOpenQris,
  onOpenSwap,
  onOpenAddressBook,
  onOpenProfileSettings,
  onLockWallet,
}) => {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-4 py-3.5 sm:px-6">
        <a
          href="#overview"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('overview');
          }}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded"
        >
          SolPay
        </a>

        <nav
          aria-label="Navigasi utama"
          className="hidden md:flex items-center gap-6 text-sm font-medium"
        >
          <button
            type="button"
            onClick={() => onNavigate('overview')}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeSection === 'overview'
                ? 'text-slate-900 underline decoration-emerald-600 decoration-2 underline-offset-8'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Ringkasan
          </button>
          <button
            type="button"
            onClick={() => onNavigate('assets')}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeSection === 'assets'
                ? 'text-slate-900 underline decoration-emerald-600 decoration-2 underline-offset-8'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Aset On-Chain
          </button>
          <button
            type="button"
            onClick={() => onNavigate('history')}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeSection === 'history'
                ? 'text-slate-900 underline decoration-emerald-600 decoration-2 underline-offset-8'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Riwayat
          </button>
          <button
            type="button"
            onClick={() => onNavigate('wallet')}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeSection === 'wallet'
                ? 'text-slate-900 underline decoration-emerald-600 decoration-2 underline-offset-8'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Alamat Wallet
          </button>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenAddressBook}
            className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BookUser className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Buku Alamat</span>
          </button>
          <button
            type="button"
            onClick={onOpenSwap}
            className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowDownUp className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Swap DEX</span>
          </button>
          <button
            type="button"
            onClick={onOpenQris}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 active:scale-[0.99] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
          >
            <QrCode className="h-4 w-4" aria-hidden="true" />
            <span>Bayar QRIS</span>
          </button>
          <button
            type="button"
            onClick={onOpenProfileSettings}
            title={userEmail ? `Pengaturan Profil (${userEmail})` : 'Pengaturan Profil'}
            aria-label="Menu pengaturan profil"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserCircle2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
            <span className="hidden sm:inline">Profil</span>
          </button>
          <button
            type="button"
            onClick={onLockWallet}
            title="Kunci wallet sekarang"
            aria-label="Kunci wallet"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Kunci</span>
          </button>
        </div>
      </div>
    </header>
  );
};
