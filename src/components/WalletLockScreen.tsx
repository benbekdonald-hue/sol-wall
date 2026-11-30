import React, { useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { User } from 'firebase/auth';

interface WalletLockScreenProps {
  firebaseUser: User | null;
  cloudLoaded: boolean;
  cloudError: string | null;
  hasCloudProfile: boolean;
  onGoogleSignIn: () => Promise<{ ok: boolean; error?: string }>;
  onGoogleSignOut: () => Promise<void>;
  onRetryCloudLoad: () => Promise<void>;
  onSetupOwnerPassword: (password: string) => Promise<{ ok: boolean; error?: string }>;
  onUnlockOwnerPassword: (password: string) => Promise<{ ok: boolean; error?: string }>;
  onResetOwnVault: () => Promise<{ ok: boolean; error?: string }>;
}

export const WalletLockScreen: React.FC<WalletLockScreenProps> = ({
  firebaseUser,
  cloudLoaded,
  cloudError,
  hasCloudProfile,
  onGoogleSignIn,
  onGoogleSignOut,
  onRetryCloudLoad,
  onSetupOwnerPassword,
  onUnlockOwnerPassword,
  onResetOwnVault,
}) => {
  const [signingIn, setSigningIn] = useState(false);
  const [refreshingCloud, setRefreshingCloud] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showForgotReset, setShowForgotReset] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetting, setResetting] = useState(false);

  const handleGoogleLogin = async () => {
    setError(null);
    setSigningIn(true);
    const res = await onGoogleSignIn();
    setSigningIn(false);
    if (!res.ok && res.error) {
      setError(res.error);
    }
  };

  const handleRefreshCloud = async () => {
    setError(null);
    setRefreshingCloud(true);
    await onRetryCloudLoad();
    setRefreshingCloud(false);
  };

  if (!firebaseUser) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-10">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-7 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <ShieldCheck className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-semibold text-emerald-700">SolPay · Multi-Device On-Chain</p>
              <h1 className="text-lg font-bold text-slate-900">Masuk ke Akun Wallet Anda</h1>
            </div>
          </div>

          <p className="mt-3 text-xs leading-relaxed text-slate-600">
            Setiap pengguna masuk dengan akun Google masing-masing sehingga alamat on-chain, buku alamat, dan riwayat transaksi tersimpan terpisah, tidak tercampur, dan otomatis tersinkron di HP maupun perangkat lain milik Anda.
          </p>

          {error && (
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={signingIn}
            className="mt-6 flex w-full items-center justify-center gap-2.5 rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            <span>{signingIn ? 'Membuka Login Google...' : 'Masuk dengan Google'}</span>
          </button>

          <p className="mt-4 text-center text-[11px] text-slate-500">
            Gunakan akun Google yang sama di HP dan desktop agar password pemilik Anda dapat langsung digunakan lintas perangkat.
          </p>
        </div>
      </div>
    );
  }

  if (!cloudLoaded) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="h-72 w-full max-w-md animate-pulse rounded-xl border border-slate-200 bg-white" />
      </div>
    );
  }

  if (cloudError) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-10">
        <div className="w-full max-w-md rounded-xl border border-red-200 bg-white p-7 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-700">
              <AlertCircle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500">{firebaseUser.email}</p>
              <h1 className="text-base font-bold text-slate-900">
                Gagal Memuat Profil Cloud Wallet
              </h1>
            </div>
          </div>

          <p className="mt-3 text-xs leading-relaxed text-slate-600">
            {cloudError}
          </p>

          <div className="mt-5 flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleRefreshCloud}
              disabled={refreshingCloud}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshingCloud ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{refreshingCloud ? 'Memuat Ulang...' : 'Muat Ulang Profil'}</span>
            </button>
            <button
              type="button"
              onClick={() => void onGoogleSignOut()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ganti Akun</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isSetup = !hasCloudProfile;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isSetup) {
      if (password.length < 8) {
        setError('Password harus minimal 8 karakter agar wallet aman dari akses tidak sah.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Konfirmasi password tidak cocok.');
        return;
      }

      setSubmitting(true);
      const res = await onSetupOwnerPassword(password);
      setSubmitting(false);
      if (!res.ok) {
        setError(res.error || 'Gagal menyimpan password pemilik wallet.');
        return;
      }
      setPassword('');
      setConfirmPassword('');
      return;
    }

    if (!password) {
      setError('Masukkan password pemilik wallet.');
      return;
    }

    setSubmitting(true);
    const res = await onUnlockOwnerPassword(password);
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error || 'Password salah.');
      return;
    }
    setPassword('');
  };

  const handleForgotReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (resetConfirmText.trim().toUpperCase() !== 'RESET') {
      setError('Ketik RESET dengan benar untuk menghapus vault akun ini.');
      return;
    }
    setResetting(true);
    const res = await onResetOwnVault();
    setResetting(false);
    if (!res.ok) {
      setError(res.error || 'Gagal mereset vault.');
      return;
    }
    setShowForgotReset(false);
    setResetConfirmText('');
    setPassword('');
    setConfirmPassword('');
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-7 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              {isSetup ? (
                <ShieldCheck className="h-6 w-6" aria-hidden="true" />
              ) : (
                <Lock className="h-6 w-6" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-emerald-700">
                {firebaseUser.email || 'Akun Terverifikasi'}
              </p>
              <h1 className="text-lg font-bold text-slate-900">
                {isSetup ? 'Buat Password Pemilik Wallet' : 'Wallet Terkunci'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleRefreshCloud}
              disabled={refreshingCloud}
              title="Segarkan status profil cloud dari perangkat lain"
              aria-label="Segarkan status profil cloud"
              className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshingCloud ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              onClick={() => void onGoogleSignOut()}
              title="Ganti akun Google"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ganti Akun</span>
            </button>
          </div>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-slate-600">
          {isSetup
            ? 'Buat password pribadi Anda sendiri untuk mengenkripsi brankas wallet akun ini. Password yang sama dapat digunakan untuk membuka wallet Anda dari HP maupun perangkat lain.'
            : 'Masukkan password pemilik wallet Anda untuk mendekripsi kunci dan membuka saldo serta transaksi akun ini.'}
        </p>

        {isSetup && (
          <p className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-600">
            Sudah pernah membuat password di perangkat lain? Pastikan Anda login dengan akun Google yang sama lalu tekan tombol segarkan di kanan atas.
          </p>
        )}

        {!showForgotReset ? (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label htmlFor="owner-password" className="block text-xs font-medium text-slate-700">
                {isSetup ? 'Password Pemilik Baru (Minimal 8 Karakter)' : 'Password Pemilik Wallet'}
              </label>
              <div className="relative mt-1.5">
                <input
                  id="owner-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError(null);
                  }}
                  placeholder={isSetup ? 'Minimal 8 karakter unik' : 'Masukkan password Anda'}
                  autoFocus
                  autoComplete={isSetup ? 'new-password' : 'current-password'}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="w-full rounded-lg border border-slate-300 py-2.5 pl-3.5 pr-10 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {isSetup && (
              <div>
                <label
                  htmlFor="owner-password-confirm"
                  className="block text-xs font-medium text-slate-700"
                >
                  Konfirmasi Password
                </label>
                <input
                  id="owner-password-confirm"
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setError(null);
                  }}
                  placeholder="Ketik ulang password yang sama"
                  autoComplete="new-password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                  required
                />
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
            >
              {submitting
                ? 'Memverifikasi...'
                : isSetup
                  ? 'Simpan Password & Masuk ke Wallet'
                  : 'Buka Wallet'}
            </button>

            {!isSetup && (
              <div className="border-t border-slate-100 pt-3 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setShowForgotReset(true);
                    setError(null);
                  }}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Lupa password? Hapus & Reset Vault Akun Ini
                </button>
              </div>
            )}
          </form>
        ) : (
          <form onSubmit={handleForgotReset} className="mt-5 space-y-4">
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
              Demi melindungi akun Anda, mereset password akan <strong>menghapus seluruh data wallet tersimpan untuk akun {firebaseUser.email}</strong> (kunci terenkripsi, buku alamat, dan riwayat) tanpa memengaruhi akun pengguna lain. Anda dapat memulihkan aset on-chain lewat Seed Phrase asli setelah reset.
            </div>

            <div>
              <label htmlFor="reset-vault-confirm" className="block text-xs font-medium text-slate-700">
                Ketik <span className="font-mono font-bold">RESET</span> untuk mengonfirmasi
              </label>
              <input
                id="reset-vault-confirm"
                type="text"
                value={resetConfirmText}
                onChange={(e) => setResetConfirmText(e.target.value)}
                placeholder="RESET"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 font-mono text-sm text-slate-900 focus:border-red-600 focus:outline-none"
                required
              />
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowForgotReset(false);
                  setError(null);
                }}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={resetting}
                className="rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50 cursor-pointer"
              >
                {resetting ? 'Mereset...' : 'Hapus & Reset Vault'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
