import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Wallet,
  X,
} from 'lucide-react';

interface Eip1193Provider {
  isMetaMask?: boolean;
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

interface PhantomProvider {
  isPhantom?: boolean;
  publicKey?: { toString: () => string };
  connect: () => Promise<{ publicKey?: { toString: () => string } }>;
}

interface WalletLoginModalProps {
  isOpen: boolean;
  currentAddresses: {
    solana: string | null;
    evm: string | null;
  };
  onClose: () => void;
  onImportSeed: (mnemonic: string) => Promise<{ ok: boolean; cancelled?: boolean; error?: string }>;
  onConnectExtension: (params: {
    provider: 'METAMASK' | 'PHANTOM';
    evmAddress?: string;
    evmMessage?: string;
    evmSignature?: string;
    solanaAddress?: string;
  }) => Promise<{ ok: boolean; cancelled?: boolean; error?: string }>;
}

function getEthereumProvider(): Eip1193Provider | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as { ethereum?: Eip1193Provider };
  return win.ethereum ?? null;
}

function getPhantomProvider(): PhantomProvider | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    phantom?: { solana?: PhantomProvider };
    solana?: PhantomProvider;
  };
  if (win.phantom?.solana?.isPhantom) return win.phantom.solana;
  if (win.solana?.isPhantom) return win.solana;
  return null;
}

export const WalletLoginModal: React.FC<WalletLoginModalProps> = ({
  isOpen,
  currentAddresses,
  onClose,
  onImportSeed,
  onConnectExtension,
}) => {
  const [activeTab, setActiveTab] = useState<'SEED' | 'EXTENSION'>('SEED');
  const [mnemonic, setMnemonic] = useState('');
  const [submittingSeed, setSubmittingSeed] = useState(false);
  const [connectingProvider, setConnectingProvider] = useState<'METAMASK' | 'PHANTOM' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const hasMetaMask = Boolean(getEthereumProvider());
  const hasPhantom = Boolean(getPhantomProvider());
  const wordCount = mnemonic.trim()
    ? mnemonic.trim().replace(/\s+/g, ' ').split(' ').length
    : 0;

  const handleSeedSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (wordCount !== 12 && wordCount !== 24) {
      setError('Masukkan tepat 12 atau 24 kata Seed Phrase BIP-39.');
      return;
    }

    setSubmittingSeed(true);
    const res = await onImportSeed(mnemonic);
    setSubmittingSeed(false);

    if (!res.ok) {
      if (!res.cancelled) {
        setError(res.error || 'Gagal mengimpor Seed Phrase.');
      }
      return;
    }

    setMnemonic('');
    onClose();
  };

  const handleMetaMaskConnect = async () => {
    setError(null);
    setSuccessMsg(null);
    const eth = getEthereumProvider();
    if (!eth) {
      setError(
        'Ekstensi MetaMask tidak terdeteksi di browser ini. Pasang MetaMask atau login lewat tab Seed Phrase.'
      );
      return;
    }

    setConnectingProvider('METAMASK');
    try {
      const accounts = (await eth.request({ method: 'eth_requestAccounts' })) as string[];
      const evmAddress = accounts?.[0];
      if (!evmAddress) {
        setError('Tidak ada akun MetaMask yang dipilih.');
        return;
      }

      const evmMessage = `Login Wallet SolPay\nAlamat EVM: ${evmAddress}\nWaktu: ${new Date().toISOString()}`;
      const evmSignature = (await eth.request({
        method: 'personal_sign',
        params: [evmMessage, evmAddress],
      })) as string;

      const res = await onConnectExtension({
        provider: 'METAMASK',
        evmAddress,
        evmMessage,
        evmSignature,
      });

      if (!res.ok) {
        if (!res.cancelled) {
          setError(res.error || 'Gagal menghubungkan MetaMask.');
        }
        return;
      }
      setSuccessMsg(`MetaMask (${evmAddress.slice(0, 6)}...${evmAddress.slice(-4)}) berhasil terhubung.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Koneksi MetaMask dibatalkan.';
      setError(msg);
    } finally {
      setConnectingProvider(null);
    }
  };

  const handlePhantomConnect = async () => {
    setError(null);
    setSuccessMsg(null);
    const phantom = getPhantomProvider();
    if (!phantom) {
      setError(
        'Ekstensi Phantom Wallet tidak terdeteksi di browser ini. Pasang Phantom atau login lewat tab Seed Phrase.'
      );
      return;
    }

    setConnectingProvider('PHANTOM');
    try {
      const resp = await phantom.connect();
      const solanaAddress = resp?.publicKey?.toString() ?? phantom.publicKey?.toString();
      if (!solanaAddress) {
        setError('Gagal membaca alamat Solana dari Phantom.');
        return;
      }

      const res = await onConnectExtension({
        provider: 'PHANTOM',
        solanaAddress,
      });

      if (!res.ok) {
        if (!res.cancelled) {
          setError(res.error || 'Gagal menghubungkan Phantom.');
        }
        return;
      }
      setSuccessMsg(`Phantom (${solanaAddress.slice(0, 6)}...${solanaAddress.slice(-4)}) berhasil terhubung.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Koneksi Phantom dibatalkan.';
      setError(msg);
    } finally {
      setConnectingProvider(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wallet-login-title"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2">
            <Wallet className="h-5 w-5 text-emerald-700" aria-hidden="true" />
            <div>
              <h2 id="wallet-login-title" className="text-base font-bold text-slate-900">
                Login / Hubungkan Wallet Kripto
              </h2>
              <p className="text-xs text-slate-500">
                Gunakan Seed Phrase (12/24 Kata), MetaMask, atau Phantom Wallet
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            aria-label="Tutup modal login wallet"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-6">
          <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setActiveTab('SEED');
                setError(null);
                setSuccessMsg(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'SEED'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Seed Phrase (12 / 24 Kata)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('EXTENSION');
                setError(null);
                setSuccessMsg(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'EXTENSION'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
              <span>MetaMask & Phantom</span>
            </button>
          </div>

          {activeTab === 'SEED' ? (
            <form onSubmit={handleSeedSubmit} className="space-y-4">
              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="seed-phrase-input" className="text-xs font-semibold text-slate-700">
                    Masukkan Frasa Pemulihan (12 atau 24 Kata)
                  </label>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {wordCount} kata
                  </span>
                </div>
                <textarea
                  id="seed-phrase-input"
                  rows={3}
                  value={mnemonic}
                  onChange={(e) => {
                    setMnemonic(e.target.value);
                    setError(null);
                  }}
                  placeholder="Contoh: abandon ability able about above absent absorb abstract absurd abuse access accident"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-mono text-xs text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                  required
                />
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                  Alamat Solana Mainnet dan seluruh jaringan EVM L1/L2 (Ethereum, Arbitrum, Base, Optimism, Polygon, BNB) akan dipulihkan sekaligus dan disinkronkan on-chain.
                </p>
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submittingSeed}
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                >
                  {submittingSeed ? 'Memulihkan & Sinkronisasi...' : 'Masuk dengan Seed Phrase'}
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <p className="text-xs leading-relaxed text-slate-600">
                Hubungkan ekstensi browser wallet Anda langsung. Anda dapat menghubungkan <strong>MetaMask</strong> untuk jaringan EVM (L1/L2) dan <strong>Phantom</strong> untuk jaringan Solana secara bersamaan.
              </p>

              {/* MetaMask Card */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900">MetaMask (EVM L1 & L2)</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {currentAddresses.evm
                        ? `Terhubung: ${currentAddresses.evm.slice(0, 8)}...${currentAddresses.evm.slice(-6)}`
                        : hasMetaMask
                          ? 'Ekstensi MetaMask terdeteksi · tanda tangan pesan untuk verifikasi'
                          : 'Ekstensi MetaMask tidak terdeteksi di browser ini'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleMetaMaskConnect}
                    disabled={connectingProvider !== null}
                    className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {connectingProvider === 'METAMASK' ? 'Menghubungkan...' : 'Hubungkan MetaMask'}
                  </button>
                </div>
              </div>

              {/* Phantom Card */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900">Phantom (Solana Mainnet)</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {currentAddresses.solana
                        ? `Terhubung: ${currentAddresses.solana.slice(0, 8)}...${currentAddresses.solana.slice(-6)}`
                        : hasPhantom
                          ? 'Ekstensi Phantom terdeteksi · klik untuk otorisasi koneksi'
                          : 'Ekstensi Phantom tidak terdeteksi di browser ini'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handlePhantomConnect}
                    disabled={connectingProvider !== null}
                    className="rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {connectingProvider === 'PHANTOM' ? 'Menghubungkan...' : 'Hubungkan Phantom'}
                  </button>
                </div>
              </div>

              {successMsg && (
                <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-medium text-emerald-900">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                  <span>{successMsg}</span>
                </div>
              )}

              {error && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex justify-end border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Selesai
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
