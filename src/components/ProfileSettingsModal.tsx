import React from 'react';
import {
  BatteryLow,
  Fingerprint,
  KeyRound,
  Lock,
  LogOut,
  ScanFace,
  ShieldCheck,
  UserCircle2,
  X,
} from 'lucide-react';
import type { PowerSaverStatus } from '../hooks/usePowerSaver.ts';
import type { PowerSaverMode } from '../types/wallet.ts';
import type { BiometricMethod } from './BiometricAuthModal.tsx';

interface ProfileSettingsModalProps {
  isOpen: boolean;
  userEmail?: string | null;
  biometricLoginEnabled: boolean;
  biometricEnabled: boolean;
  biometricMethod: BiometricMethod;
  powerSaverMode: PowerSaverMode;
  powerSaverStatus: PowerSaverStatus;
  onClose: () => void;
  onToggleBiometricLogin: (enabled: boolean) => void;
  onChangeBiometricConfig: (enabled: boolean, method: BiometricMethod) => void;
  onChangePowerSaverMode: (mode: PowerSaverMode) => void;
  onOpenChangePassword: () => void;
  onLockWallet: () => void;
  onSignOutGoogle: () => void;
}

export const ProfileSettingsModal: React.FC<ProfileSettingsModalProps> = ({
  isOpen,
  userEmail,
  biometricLoginEnabled,
  biometricEnabled,
  biometricMethod,
  powerSaverMode,
  powerSaverStatus,
  onClose,
  onToggleBiometricLogin,
  onChangeBiometricConfig,
  onChangePowerSaverMode,
  onOpenChangePassword,
  onLockWallet,
  onSignOutGoogle,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-settings-title"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
          <div className="flex items-center gap-2.5">
            <UserCircle2 className="h-5 w-5 text-emerald-700" aria-hidden="true" />
            <div>
              <h2 id="profile-settings-title" className="text-base font-bold text-slate-900">
                Pengaturan Profil & Keamanan
              </h2>
              <p className="text-xs text-slate-500">
                Kontrol akses perangkat, biometrik sesi, dan sinkronisasi akun
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            aria-label="Tutup pengaturan profil"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-6">
          {/* Account Info Card */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Akun Terhubung (Lintas Perangkat)
            </p>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-bold text-slate-900 break-all">
                {userEmail || 'Pengguna Terverifikasi'}
              </p>
              <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                Sinkron Cloud Aktif
              </span>
            </div>
            <p className="mt-1.5 text-xs text-slate-600">
              Password pemilik dan brankas kunci Anda tersinkron aman untuk membuka akun ini di HP maupun desktop.
            </p>
          </div>

          {/* Biometric Preferences Section */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800">
                Preferensi Keamanan Perangkat Ini
              </h3>
            </div>

            {/* Toggle 1: Biometric for Session Login */}
            <div className="flex items-start justify-between gap-4 border-t border-slate-100 pt-3">
              <div className="space-y-0.5">
                <label
                  htmlFor="toggle-biometric-login"
                  className="block text-sm font-semibold text-slate-900 cursor-pointer"
                >
                  Verifikasi Biometrik untuk Login Sesi
                </label>
                <p className="text-xs leading-relaxed text-slate-500">
                  Minta verifikasi {biometricMethod === 'FACE_ID' ? 'Face ID' : 'Sidik Jari'} setelah Password Pemilik saat membuka sesi wallet di perangkat ini.
                </p>
              </div>
              <button
                id="toggle-biometric-login"
                type="button"
                role="switch"
                aria-checked={biometricLoginEnabled}
                onClick={() => onToggleBiometricLogin(!biometricLoginEnabled)}
                className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 ${
                  biometricLoginEnabled ? 'bg-emerald-700' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    biometricLoginEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Toggle 2: Biometric for Sensitive Actions */}
            <div className="flex items-start justify-between gap-4 border-t border-slate-100 pt-3">
              <div className="space-y-0.5">
                <label
                  htmlFor="toggle-biometric-actions"
                  className="block text-sm font-semibold text-slate-900 cursor-pointer"
                >
                  Verifikasi Biometrik untuk Transaksi
                </label>
                <p className="text-xs leading-relaxed text-slate-500">
                  Konfirmasi biometrik sebelum bayar QRIS, kirim aset, swap DEX, atau lihat Seed Phrase.
                </p>
              </div>
              <button
                id="toggle-biometric-actions"
                type="button"
                role="switch"
                aria-checked={biometricEnabled}
                onClick={() => onChangeBiometricConfig(!biometricEnabled, biometricMethod)}
                className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 ${
                  biometricEnabled ? 'bg-emerald-700' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    biometricEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Biometric Method Picker */}
            <div className="border-t border-slate-100 pt-3">
              <p className="text-xs font-medium text-slate-700">Metode Biometrik Perangkat</p>
              <div className="mt-2 grid grid-cols-2 gap-1.5 rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => onChangeBiometricConfig(biometricEnabled, 'FINGERPRINT')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    biometricMethod === 'FINGERPRINT'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Fingerprint className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sidik Jari</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeBiometricConfig(biometricEnabled, 'FACE_ID')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    biometricMethod === 'FACE_ID'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ScanFace className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Face ID</span>
                </button>
              </div>
            </div>
          </div>

          {/* Power Saver & Password */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <BatteryLow className="h-4 w-4 text-slate-600" aria-hidden="true" />
                <div>
                  <label htmlFor="profile-power-saver" className="block text-xs font-semibold text-slate-900">
                    Mode Hemat Sinkronisasi
                  </label>
                  <p className="text-[11px] text-slate-500">
                    {powerSaverStatus.isPowerSaverActive
                      ? `Aktif (${powerSaverStatus.reasonLabel})`
                      : 'Sinkron otomatis setiap 60 detik'}
                  </p>
                </div>
              </div>
              <select
                id="profile-power-saver"
                value={powerSaverMode}
                onChange={(e) => onChangePowerSaverMode(e.target.value as PowerSaverMode)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-emerald-600 focus:outline-none cursor-pointer"
              >
                <option value="AUTO">Otomatis</option>
                <option value="ON">Aktif</option>
                <option value="OFF">Nonaktif</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenChangePassword();
                }}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                <KeyRound className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                <span>Ubah Password Pemilik</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onLockWallet();
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                <Lock className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                <span>Kunci Sesi</span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => {
                onClose();
                onSignOutGoogle();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Keluar dari Akun Google</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
