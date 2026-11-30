import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { AddressBookModal } from './components/AddressBookModal.tsx';
import { AssetListSection } from './components/AssetListSection.tsx';
import { BalanceOverview } from './components/BalanceOverview.tsx';
import {
  BiometricAuthModal,
  type BiometricChallenge,
  type BiometricMethod,
} from './components/BiometricAuthModal.tsx';
import { ChangePasswordModal } from './components/ChangePasswordModal.tsx';
import { Header } from './components/Header.tsx';
import { ProfileSettingsModal } from './components/ProfileSettingsModal.tsx';
import { QrisPayModal } from './components/QrisPayModal.tsx';
import { ReceiveModal } from './components/ReceiveModal.tsx';
import { RecoveryPhraseModal } from './components/RecoveryPhraseModal.tsx';
import { SendModal } from './components/SendModal.tsx';
import { SwapModal } from './components/SwapModal.tsx';
import { TransactionDetailDrawer } from './components/TransactionDetailDrawer.tsx';
import { TransactionHistory } from './components/TransactionHistory.tsx';
import { WalletLockScreen } from './components/WalletLockScreen.tsx';
import { WalletLoginModal } from './components/WalletLoginModal.tsx';
import { ASSET_MAP } from './config/chains.ts';
import { usePowerSaver } from './hooks/usePowerSaver.ts';
import { auth, googleProvider } from './lib/firebase.ts';
import {
  type CloudUserWalletRecord,
  createUserCloudWallet,
  deleteAddressBookEntryFromCloud,
  fetchUserCloudWallet,
  resetUserCloudWallet,
  rotateCloudOwnerPassword,
  saveAddressBookEntryToCloud,
  saveTransactionToCloud,
  syncWalletStateToCloud,
  updateCloudPriority,
  wipeUserCloudDoc,
} from './lib/firestoreWallet.ts';
import {
  createOwnerPasswordVerifier,
  decryptVaultSecrets,
  encryptVaultSecrets,
  verifyOwnerPasswordHash,
} from './lib/vaultCrypto.ts';
import type {
  AddressBookEntry,
  AssetPrice,
  ChainFamily,
  CryptoAssetId,
  EncryptedVaultBundle,
  ExchangeRates,
  FeeTier,
  PaymentPriority,
  PowerSaverMode,
  SecretKeyBundle,
  TransactionRecord,
  WalletState,
} from './types/wallet.ts';
import { formatIdr, formatToken } from './utils/format.ts';

interface BannerNotice {
  type: 'success' | 'info' | 'error';
  message: string;
}

const BIOMETRIC_ENABLED_KEY = 'solpay_biometric_enabled';
const BIOMETRIC_LOGIN_ENABLED_KEY = 'solpay_biometric_login_enabled';
const BIOMETRIC_METHOD_KEY = 'solpay_biometric_method';
const POWER_SAVER_MODE_KEY = 'solpay_power_saver_mode';

function formatCloudErrorMessage(err: unknown): string {
  if (!(err instanceof Error)) {
    return 'Gagal memuat profil wallet cloud Anda. Periksa koneksi internet lalu coba lagi.';
  }
  try {
    const parsed = JSON.parse(err.message) as { error?: string };
    if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
      return `Gagal memuat profil cloud: ${parsed.error}`;
    }
  } catch {
    // Non-JSON error message
  }
  return err.message || 'Gagal memuat profil wallet cloud Anda.';
}

const EMPTY_VAULT_BUNDLE: EncryptedVaultBundle = {
  vaultCiphertext: '',
  vaultIv: '',
  vaultSalt: '',
};

const EMPTY_SECRETS: SecretKeyBundle = {
  mnemonic: null,
  evmPrivateKey: null,
  solanaSecretKey: null,
};

export default function App() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [cloudLoaded, setCloudLoaded] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [cloudRecord, setCloudRecord] = useState<CloudUserWalletRecord | null>(null);

  const [unlocked, setUnlocked] = useState(false);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [ownerPasswordInMemory, setOwnerPasswordInMemory] = useState<string | null>(null);

  const failedUnlockRef = useRef<{ count: number; lockedUntilMs: number }>({
    count: 0,
    lockedUntilMs: 0,
  });

  const [wallet, setWallet] = useState<WalletState | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeSection, setActiveSection] = useState<
    'overview' | 'assets' | 'history' | 'wallet'
  >('overview');
  const [receiveModalOpen, setReceiveModalOpen] = useState(false);
  const [receiveDefaultAssetId, setReceiveDefaultAssetId] =
    useState<CryptoAssetId>('USDC_SOLANA');
  const [sendModalOpen, setSendModalOpen] = useState(false);
  const [sendDefaultAssetId, setSendDefaultAssetId] =
    useState<CryptoAssetId>('ETH_MAINNET');
  const [sendDefaultToAddress, setSendDefaultToAddress] = useState('');
  const [swapModalOpen, setSwapModalOpen] = useState(false);
  const [swapDefaultFromAssetId, setSwapDefaultFromAssetId] =
    useState<CryptoAssetId>('ETH_ARBITRUM');
  const [addressBookOpen, setAddressBookOpen] = useState(false);
  const [qrisModalOpen, setQrisModalOpen] = useState(false);
  const [walletLoginOpen, setWalletLoginOpen] = useState(false);
  const [profileSettingsOpen, setProfileSettingsOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [revealedMnemonic, setRevealedMnemonic] = useState<string | null>(null);
  const [selectedTx, setSelectedTx] = useState<TransactionRecord | null>(null);

  const [isSyncingOnChain, setIsSyncingOnChain] = useState(false);
  const [isRefreshingRates, setIsRefreshingRates] = useState(false);
  const [isCreatingWallet, setIsCreatingWallet] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [notice, setNotice] = useState<BannerNotice | null>(null);

  const [powerSaverMode, setPowerSaverMode] = useState<PowerSaverMode>(() => {
    try {
      const stored = localStorage.getItem(POWER_SAVER_MODE_KEY);
      if (stored === 'ON' || stored === 'OFF' || stored === 'AUTO') return stored;
      return 'AUTO';
    } catch {
      return 'AUTO';
    }
  });

  const powerSaverStatus = usePowerSaver(powerSaverMode);

  const [biometricEnabled, setBiometricEnabled] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem(BIOMETRIC_ENABLED_KEY);
      return stored === null ? true : stored === 'true';
    } catch {
      return true;
    }
  });

  const [biometricLoginEnabled, setBiometricLoginEnabled] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem(BIOMETRIC_LOGIN_ENABLED_KEY);
      return stored === null ? true : stored === 'true';
    } catch {
      return true;
    }
  });

  const [biometricMethod, setBiometricMethod] = useState<BiometricMethod>(() => {
    try {
      const stored = localStorage.getItem(BIOMETRIC_METHOD_KEY);
      return stored === 'FACE_ID' ? 'FACE_ID' : 'FINGERPRINT';
    } catch {
      return 'FINGERPRINT';
    }
  });

  const [activeChallenge, setActiveChallenge] = useState<BiometricChallenge | null>(null);
  const biometricResolverRef = useRef<((approved: boolean) => void) | null>(null);

  const resetLocalSessionState = useCallback(() => {
    setUnlocked(false);
    setAuthToken(null);
    setOwnerPasswordInMemory(null);
    setWallet(null);
    setRevealedMnemonic(null);
    setReceiveModalOpen(false);
    setSendModalOpen(false);
    setSwapModalOpen(false);
    setAddressBookOpen(false);
    setQrisModalOpen(false);
    setWalletLoginOpen(false);
    setProfileSettingsOpen(false);
    setChangePasswordOpen(false);
    setSelectedTx(null);
    setLoadError(null);
  }, []);

  const loadCloudProfile = useCallback(async (user: User) => {
    setCloudLoaded(false);
    setCloudError(null);
    try {
      const record = await fetchUserCloudWallet(user.uid);
      setCloudRecord(record);
    } catch (err) {
      setCloudError(formatCloudErrorMessage(err));
    } finally {
      setCloudLoaded(true);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      resetLocalSessionState();
      setFirebaseUser(user);
      setAuthReady(true);

      if (!user) {
        setCloudRecord(null);
        setCloudError(null);
        setCloudLoaded(true);
        return;
      }

      setCloudRecord(null);
      await loadCloudProfile(user);
    });

    return () => unsubscribe();
  }, [resetLocalSessionState, loadCloudProfile]);

  const handleRetryCloudLoad = useCallback(async () => {
    if (!firebaseUser) return;
    await loadCloudProfile(firebaseUser);
  }, [firebaseUser, loadCloudProfile]);

  const showNotice = (type: BannerNotice['type'], message: string) => {
    setNotice({ type, message });
    setTimeout(() => {
      setNotice((prev) => (prev?.message === message ? null : prev));
    }, 5000);
  };

  const authFetch = useCallback(
    async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const currentUser = auth.currentUser;
      let token = authToken;
      if (currentUser) {
        try {
          token = await currentUser.getIdToken();
          if (token !== authToken) {
            setAuthToken(token);
          }
        } catch {
          // Fallback to existing authToken in memory
        }
      }

      const headers = new Headers(init?.headers);
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }

      let res = await fetch(input, { ...init, headers });
      if (res.status === 401 && currentUser) {
        try {
          const freshToken = await currentUser.getIdToken(true);
          setAuthToken(freshToken);
          const retryHeaders = new Headers(init?.headers);
          retryHeaders.set('Authorization', `Bearer ${freshToken}`);
          res = await fetch(input, { ...init, headers: retryHeaders });
        } catch {
          // Handled below if still 401
        }
      }

      if (res.status === 401) {
        resetLocalSessionState();
      }
      return res;
    },
    [authToken, resetLocalSessionState]
  );

  const persistNewTransactions = useCallback(
    async (uid: string, txs?: TransactionRecord[]) => {
      if (!txs || txs.length === 0) return;
      for (const tx of txs) {
        await saveTransactionToCloud(uid, tx);
      }
    },
    []
  );

  const fetchWallet = useCallback(async () => {
    if (!authToken || !unlocked) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setLoadError(null);
      const res = await authFetch('/api/wallet');
      if (!res.ok) {
        throw new Error('Gagal memuat data wallet dari server.');
      }
      const data = (await res.json()) as WalletState;
      setWallet(data);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Terjadi kesalahan jaringan.');
    } finally {
      setLoading(false);
    }
  }, [authToken, unlocked, authFetch]);

  // Automatic background multi-chain RPC sync & spot price refresh (deferred when Mode Hemat is active)
  useEffect(() => {
    if (!unlocked || !authToken || !wallet || !firebaseUser || powerSaverStatus.isPowerSaverActive) {
      return;
    }

    const hasAddress = Boolean(wallet.addresses.solana || wallet.addresses.evm);
    const intervalId = window.setInterval(async () => {
      try {
        const rateRes = await authFetch('/api/rates?refresh=1');
        if (rateRes.ok) {
          const market = (await rateRes.json()) as {
            rates: ExchangeRates;
            prices: Record<CryptoAssetId, AssetPrice>;
          };
          setWallet((prev) =>
            prev ? { ...prev, rates: market.rates, prices: market.prices } : prev
          );
        }

        if (hasAddress) {
          const syncRes = await authFetch('/api/wallet/sync-onchain', { method: 'POST' });
          if (syncRes.ok) {
            const data = (await syncRes.json()) as {
              wallet?: WalletState;
              newTransactions?: TransactionRecord[];
            };
            if (data.wallet) {
              setWallet(data.wallet);
              await persistNewTransactions(firebaseUser.uid, data.newTransactions);
              if ((data.newTransactions?.length ?? 0) > 0) {
                await syncWalletStateToCloud(firebaseUser.uid, data.wallet);
              }
            }
          }
        }
      } catch {
        // Skip silently on transient background polling errors
      }
    }, 60_000);

    return () => window.clearInterval(intervalId);
  }, [
    unlocked,
    authToken,
    authFetch,
    firebaseUser,
    persistNewTransactions,
    wallet?.addresses.solana,
    wallet?.addresses.evm,
    powerSaverStatus.isPowerSaverActive,
    Boolean(wallet),
  ]);

  const handleGoogleSignIn = async (): Promise<{ ok: boolean; error?: string }> => {
    try {
      await signInWithPopup(auth, googleProvider);
      return { ok: true };
    } catch (err: unknown) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return { ok: false, error: 'Login Google dibatalkan.' };
      }
      if (code === 'auth/popup-blocked') {
        return {
          ok: false,
          error: 'Pop-up login Google diblokir oleh browser. Izinkan pop-up untuk melanjutkan.',
        };
      }
      return { ok: false, error: 'Gagal masuk dengan akun Google.' };
    }
  };

  const handleGoogleSignOut = async () => {
    const currentToken = authToken;
    resetLocalSessionState();
    setCloudRecord(null);
    if (currentToken) {
      try {
        await fetch('/api/wallet/lock-session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${currentToken}` },
        });
      } catch {
        // Ignore network errors
      }
    }
    try {
      await signOut(auth);
    } catch {
      // Ignore signout errors
    }
  };

  const handleSetupOwnerPassword = async (
    password: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!firebaseUser) {
      return { ok: false, error: 'Silakan masuk dengan akun Google terlebih dahulu.' };
    }
    if (password.length < 8) {
      return { ok: false, error: 'Password minimal 8 karakter.' };
    }

    try {
      // Always verify from server before creating so an existing cross-device password is never overwritten
      const existing = await fetchUserCloudWallet(firebaseUser.uid);
      if (existing) {
        setCloudRecord(existing);
        return {
          ok: false,
          error:
            'Akun Google ini sudah memiliki Password Pemilik dari perangkat lain. Silakan masukkan password tersebut untuk membuka wallet.',
        };
      }

      const verifier = await createOwnerPasswordVerifier(password);
      const created = await createUserCloudWallet({
        uid: firebaseUser.uid,
        email: firebaseUser.email ?? `${firebaseUser.uid}@solpay.local`,
        ownerPasswordVerifier: verifier,
      });

      const idToken = await firebaseUser.getIdToken(true);
      const res = await fetch('/api/wallet/hydrate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          walletMode: created.walletMode,
          addresses: { solana: null, evm: null },
          assetBalances: created.assetBalances,
          onChainBaseline: created.onChainBaseline,
          lastSyncedAt: null,
          priority: created.priority,
          addressBook: [],
          transactions: [],
          decryptedSecrets: EMPTY_SECRETS,
          syncOnChain: false,
        }),
      });

      const data = (await res.json()) as { wallet?: WalletState; error?: string };
      if (!res.ok || !data.wallet) {
        return { ok: false, error: data.error || 'Gagal menginisialisasi sesi wallet.' };
      }

      setCloudRecord(created);
      setAuthToken(idToken);
      setOwnerPasswordInMemory(password);
      setUnlocked(true);
      setWallet(data.wallet);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal membuat profil wallet cloud.',
      };
    }
  };

  const handleUnlockOwnerPassword = async (
    password: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!firebaseUser || !cloudRecord) {
      return { ok: false, error: 'Profil wallet belum siap.' };
    }

    const now = Date.now();
    if (now < failedUnlockRef.current.lockedUntilMs) {
      const remainingSec = Math.ceil((failedUnlockRef.current.lockedUntilMs - now) / 1000);
      return {
        ok: false,
        error: `Terlalu banyak percobaan salah. Coba lagi dalam ${remainingSec} detik.`,
      };
    }

    let valid = false;
    try {
      valid = await verifyOwnerPasswordHash(password, cloudRecord.ownerPasswordVerifier);
    } catch {
      return {
        ok: false,
        error: 'Gagal memverifikasi password pada browser perangkat ini.',
      };
    }

    if (!valid) {
      failedUnlockRef.current.count += 1;
      if (failedUnlockRef.current.count >= 5) {
        failedUnlockRef.current.lockedUntilMs = Date.now() + 30_000;
        failedUnlockRef.current.count = 0;
        return {
          ok: false,
          error: '5 kali password salah. Terkunci selama 30 detik demi keamanan.',
        };
      }
      return {
        ok: false,
        error: `Password pemilik wallet salah (sisa ${5 - failedUnlockRef.current.count} percobaan).`,
      };
    }

    failedUnlockRef.current = { count: 0, lockedUntilMs: 0 };

    let decryptedSecrets: SecretKeyBundle = EMPTY_SECRETS;
    if (cloudRecord.vault.vaultCiphertext) {
      try {
        decryptedSecrets = await decryptVaultSecrets(cloudRecord.vault, password);
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error && err.message.includes('HTTPS')
              ? err.message
              : 'Gagal mendekripsi brankas kunci dengan password tersebut.',
        };
      }
    }

    if (biometricLoginEnabled) {
      const bioApproved = await requestBiometricApproval(
        {
          title: 'Verifikasi Biometrik Login Sesi',
          subtitle: 'Konfirmasi identitas perangkat untuk membuka sesi wallet.',
          summaryLabel: 'Akun Sesi',
          summaryValue: firebaseUser.email || 'Pemilik Wallet',
          riskLevel: 'standard',
        },
        { force: true }
      );
      if (!bioApproved) {
        return { ok: false, error: 'Verifikasi biometrik login sesi dibatalkan.' };
      }
    }

    try {
      const idToken = await firebaseUser.getIdToken(true);
      const res = await fetch('/api/wallet/hydrate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          walletMode: cloudRecord.walletMode,
          addresses: {
            solana: cloudRecord.solanaAddress,
            evm: cloudRecord.evmAddress,
          },
          assetBalances: cloudRecord.assetBalances,
          onChainBaseline: cloudRecord.onChainBaseline,
          lastSyncedAt: cloudRecord.lastSyncedAt,
          priority: cloudRecord.priority,
          addressBook: cloudRecord.addressBook,
          transactions: cloudRecord.transactions,
          decryptedSecrets,
          syncOnChain: Boolean(cloudRecord.solanaAddress || cloudRecord.evmAddress),
        }),
      });

      const data = (await res.json()) as {
        wallet?: WalletState;
        newTransactions?: TransactionRecord[];
        error?: string;
      };
      if (!res.ok || !data.wallet) {
        return { ok: false, error: data.error || 'Gagal membuka sesi wallet.' };
      }

      if ((data.newTransactions?.length ?? 0) > 0) {
        await persistNewTransactions(firebaseUser.uid, data.newTransactions);
        await syncWalletStateToCloud(firebaseUser.uid, data.wallet);
      }

      setAuthToken(idToken);
      setOwnerPasswordInMemory(password);
      setUnlocked(true);
      setWallet(data.wallet);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Gagal terhubung ke server untuk membuka wallet.' };
    }
  };

  const handleLockWallet = async () => {
    const currentToken = authToken;
    resetLocalSessionState();

    if (currentToken) {
      try {
        await fetch('/api/wallet/lock-session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${currentToken}` },
        });
      } catch {
        // Ignore network errors on lock cleanup
      }
    }
  };

  const handleResetOwnVault = async (): Promise<{ ok: boolean; error?: string }> => {
    if (!firebaseUser) {
      return { ok: false, error: 'Akun Google tidak terdeteksi.' };
    }
    const currentToken = authToken;
    try {
      await wipeUserCloudDoc(firebaseUser.uid);
      resetLocalSessionState();
      setCloudRecord(null);
      if (currentToken) {
        void fetch('/api/wallet/lock-session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${currentToken}` },
        }).catch(() => undefined);
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'Gagal mereset vault akun ini.' };
    }
  };

  const handleChangePassword = async (params: {
    currentPassword: string;
    newPassword: string;
  }): Promise<{ ok: boolean; cancelled?: boolean; error?: string }> => {
    if (!firebaseUser || !cloudRecord) {
      return { ok: false, error: 'Profil cloud belum tersedia.' };
    }

    const approved = await requestBiometricApproval({
      title: 'Otorisasi Ubah Password Pemilik',
      subtitle: 'Memperbarui password keamanan & mengenkripsi ulang brankas kunci wallet Anda.',
      summaryLabel: 'Keamanan Akun',
      summaryValue: 'Ubah Password',
      riskLevel: 'destructive',
    });
    if (!approved) {
      return { ok: false, cancelled: true };
    }

    try {
      const valid = await verifyOwnerPasswordHash(
        params.currentPassword,
        cloudRecord.ownerPasswordVerifier
      );
      if (!valid) {
        return { ok: false, error: 'Password saat ini salah.' };
      }

      if (params.newPassword.length < 8) {
        return { ok: false, error: 'Password baru minimal 8 karakter.' };
      }

      let secrets: SecretKeyBundle = EMPTY_SECRETS;
      if (cloudRecord.vault.vaultCiphertext) {
        secrets = await decryptVaultSecrets(cloudRecord.vault, params.currentPassword);
      }

      const nextVault = secrets.mnemonic || secrets.evmPrivateKey || secrets.solanaSecretKey
        ? await encryptVaultSecrets(secrets, params.newPassword)
        : EMPTY_VAULT_BUNDLE;
      const nextVerifier = await createOwnerPasswordVerifier(params.newPassword);

      await rotateCloudOwnerPassword(firebaseUser.uid, nextVerifier, nextVault);

      setCloudRecord((prev) =>
        prev
          ? { ...prev, ownerPasswordVerifier: nextVerifier, vault: nextVault }
          : prev
      );
      setOwnerPasswordInMemory(params.newPassword);
      showNotice('success', 'Password pemilik wallet berhasil diperbarui.');
      return { ok: true };
    } catch {
      return { ok: false, error: 'Gagal memperbarui password keamanan.' };
    }
  };

  const handleChangePowerSaverMode = (mode: PowerSaverMode) => {
    setPowerSaverMode(mode);
    try {
      localStorage.setItem(POWER_SAVER_MODE_KEY, mode);
    } catch {
      // Ignore storage errors
    }
    showNotice(
      'info',
      mode === 'ON'
        ? 'Mode Hemat diaktifkan. Sinkronisasi otomatis on-chain & pembaruan kurs ditunda.'
        : mode === 'OFF'
          ? 'Mode Hemat dinonaktifkan. Sinkronisasi otomatis on-chain & kurs berjalan normal.'
          : 'Mode Hemat diatur ke Otomatis (aktif saat koneksi lambat atau baterai rendah).'
    );
  };

  const handleChangeBiometricConfig = (enabled: boolean, method: BiometricMethod) => {
    setBiometricEnabled(enabled);
    setBiometricMethod(method);
    try {
      localStorage.setItem(BIOMETRIC_ENABLED_KEY, String(enabled));
      localStorage.setItem(BIOMETRIC_METHOD_KEY, method);
    } catch {
      // Ignore storage failures
    }
    showNotice(
      'info',
      enabled
        ? `Verifikasi biometrik (${method === 'FACE_ID' ? 'Face ID' : 'Sidik Jari'}) diaktifkan untuk tindakan sensitif.`
        : 'Verifikasi biometrik dinonaktifkan sementara.'
    );
  };

  const handleToggleBiometricLogin = (enabled: boolean) => {
    setBiometricLoginEnabled(enabled);
    try {
      localStorage.setItem(BIOMETRIC_LOGIN_ENABLED_KEY, String(enabled));
    } catch {
      // Ignore storage failures
    }
    showNotice(
      'info',
      enabled
        ? 'Verifikasi biometrik untuk login sesi diaktifkan pada perangkat ini.'
        : 'Verifikasi biometrik untuk login sesi dinonaktifkan pada perangkat ini.'
    );
  };

  const handleChangeBiometricMethodOnly = (method: BiometricMethod) => {
    setBiometricMethod(method);
    try {
      localStorage.setItem(BIOMETRIC_METHOD_KEY, method);
    } catch {
      // Ignore storage failures
    }
  };

  const requestBiometricApproval = (
    challenge: BiometricChallenge,
    options?: { force?: boolean }
  ): Promise<boolean> => {
    if (!options?.force && !biometricEnabled) {
      return Promise.resolve(true);
    }

    if (biometricResolverRef.current) {
      biometricResolverRef.current(false);
      biometricResolverRef.current = null;
    }

    setActiveChallenge(challenge);
    return new Promise<boolean>((resolve) => {
      biometricResolverRef.current = resolve;
    });
  };

  const resolveBiometricChallenge = (approved: boolean) => {
    setActiveChallenge(null);
    const resolver = biometricResolverRef.current;
    biometricResolverRef.current = null;
    if (resolver) {
      resolver(approved);
    }
  };

  const handleNavigate = (section: 'overview' | 'assets' | 'history' | 'wallet') => {
    setActiveSection(section);
    const el = document.getElementById(section);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleOpenQris = () => {
    if (!wallet?.addresses.solana) {
      handleNavigate('wallet');
      showNotice(
        'info',
        'Buat wallet baru atau masukkan alamat Solana Anda terlebih dahulu sebelum membayar QRIS.'
      );
      return;
    }
    setQrisModalOpen(true);
  };

  const handleRefreshRates = async () => {
    setIsRefreshingRates(true);
    try {
      const res = await authFetch('/api/rates?refresh=1');
      if (res.ok) {
        const market = (await res.json()) as {
          rates: ExchangeRates;
          prices: Record<CryptoAssetId, AssetPrice>;
        };
        setWallet((prev) =>
          prev ? { ...prev, rates: market.rates, prices: market.prices } : prev
        );
        showNotice('info', `Harga aset & kurs IDR diperbarui (${market.rates.source}).`);
      }
    } catch {
      showNotice('error', 'Gagal memperbarui kurs saat ini.');
    } finally {
      setIsRefreshingRates(false);
    }
  };

  const handleSyncOnChain = async (): Promise<string | null> => {
    if (!firebaseUser) return null;
    if (!wallet?.addresses.solana && !wallet?.addresses.evm) {
      const msg = 'Buat wallet baru atau masukkan alamat Solana / EVM terlebih dahulu.';
      showNotice('info', msg);
      return msg;
    }

    setIsSyncingOnChain(true);
    try {
      const res = await authFetch('/api/wallet/sync-onchain', { method: 'POST' });
      const data = (await res.json()) as {
        synced: boolean;
        chainsAttempted?: number;
        chainsSucceeded?: number;
        newDepositsCount?: number;
        newTransactions?: TransactionRecord[];
        error?: string;
        wallet?: WalletState;
      };
      if (data.wallet) {
        setWallet(data.wallet);
        await persistNewTransactions(firebaseUser.uid, data.newTransactions);
        await syncWalletStateToCloud(firebaseUser.uid, data.wallet);
      }
      if (!res.ok || !data.synced) {
        const errMsg = data.error || 'Gagal menyinkronkan saldo on-chain.';
        showNotice('error', errMsg);
        return errMsg;
      }

      if ((data.newDepositsCount ?? 0) > 0) {
        const msg = `Terdeteksi ${data.newDepositsCount} saldo masuk on-chain baru (${data.chainsSucceeded}/${data.chainsAttempted} jaringan sinkron).`;
        showNotice('success', msg);
        return msg;
      }

      const okMsg = `Sinkronisasi selesai (${data.chainsSucceeded}/${data.chainsAttempted} jaringan L1/L2 & Solana).`;
      showNotice('info', okMsg);
      return okMsg;
    } catch {
      const msg = 'Tidak dapat menghubungi server untuk sinkronisasi on-chain.';
      showNotice('error', msg);
      return msg;
    } finally {
      setIsSyncingOnChain(false);
    }
  };

  const handleCreateWallet = async () => {
    if (!firebaseUser || !ownerPasswordInMemory) return;

    if (wallet?.addresses.solana || wallet?.addresses.evm) {
      const approved = await requestBiometricApproval({
        title: 'Otorisasi Buat Wallet Baru',
        subtitle:
          'Membuat alamat Solana & EVM L1/L2 baru beserta frasa pemulihan 12 kata.',
        summaryLabel: 'Tindakan Sensitif',
        summaryValue: 'Buat HD Wallet',
        riskLevel: 'destructive',
      });
      if (!approved) return;
    }

    setIsCreatingWallet(true);
    try {
      const res = await authFetch('/api/wallet/create-wallet', { method: 'POST' });
      const data = (await res.json()) as {
        wallet?: WalletState;
        secretBundleToEncrypt?: SecretKeyBundle;
      };
      if (res.ok && data.wallet) {
        const nextVault = data.secretBundleToEncrypt
          ? await encryptVaultSecrets(data.secretBundleToEncrypt, ownerPasswordInMemory)
          : EMPTY_VAULT_BUNDLE;
        await syncWalletStateToCloud(firebaseUser.uid, data.wallet, nextVault);
        setCloudRecord((prev) =>
          prev
            ? {
                ...prev,
                walletMode: data.wallet!.walletMode,
                hasRecoveryPhrase: data.wallet!.hasRecoveryPhrase,
                solanaAddress: data.wallet!.addresses.solana,
                evmAddress: data.wallet!.addresses.evm,
                vault: nextVault,
              }
            : prev
        );
        setWallet(data.wallet);
        showNotice(
          'success',
          'Wallet on-chain multi-chain (Solana & EVM L1/L2) berhasil dibuat & disinkronkan ke cloud.'
        );
      } else {
        showNotice('error', 'Gagal membuat wallet on-chain baru.');
      }
    } catch {
      showNotice('error', 'Gagal terhubung ke server.');
    } finally {
      setIsCreatingWallet(false);
    }
  };

  const handleRevealPhrase = async () => {
    const approved = await requestBiometricApproval({
      title: 'Otorisasi Lihat Seed Phrase',
      subtitle: 'Frasa pemulihan 12 kata memberikan akses penuh ke aset wallet Anda.',
      summaryLabel: 'Keamanan Kunci',
      summaryValue: '12 Kata Mnemonic',
      riskLevel: 'destructive',
    });
    if (!approved) return;

    try {
      const res = await authFetch('/api/wallet/reveal-phrase', { method: 'POST' });
      const data = (await res.json()) as { mnemonic?: string; error?: string };
      if (res.ok && data.mnemonic) {
        setRevealedMnemonic(data.mnemonic);
      } else {
        showNotice('error', data.error || 'Frasa pemulihan tidak tersedia.');
      }
    } catch {
      showNotice('error', 'Gagal mengambil frasa pemulihan.');
    }
  };

  const handleSetAddresses = async (params: {
    solanaAddress: string | null;
    evmAddress: string | null;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (!firebaseUser) return { ok: false, error: 'Sesi pengguna tidak ditemukan.' };

    const hasExisting = Boolean(wallet?.addresses.solana || wallet?.addresses.evm);
    if (hasExisting) {
      const approved = await requestBiometricApproval({
        title: 'Otorisasi Ubah Alamat Wallet',
        subtitle: 'Memperbarui alamat Solana / EVM yang terhubung ke wallet.',
        summaryLabel: 'Tindakan Keamanan',
        summaryValue: 'Ubah Alamat',
        riskLevel: 'standard',
      });
      if (!approved) {
        return { ok: false, error: 'Perubahan alamat dibatalkan.' };
      }
    }

    try {
      const res = await authFetch('/api/wallet/set-address', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = (await res.json()) as {
        error?: string;
        wallet?: WalletState;
        syncedOnChain?: boolean;
        newTransactions?: TransactionRecord[];
      };
      if (!res.ok || !data.wallet) {
        return { ok: false, error: data.error || 'Gagal menyimpan alamat.' };
      }

      const addressChanged =
        wallet?.addresses.solana !== data.wallet.addresses.solana ||
        wallet?.addresses.evm !== data.wallet.addresses.evm;

      await persistNewTransactions(firebaseUser.uid, data.newTransactions);
      await syncWalletStateToCloud(
        firebaseUser.uid,
        data.wallet,
        addressChanged ? EMPTY_VAULT_BUNDLE : undefined
      );
      if (addressChanged) {
        setCloudRecord((prev) => (prev ? { ...prev, vault: EMPTY_VAULT_BUNDLE } : prev));
      }

      setWallet(data.wallet);
      showNotice(
        'success',
        data.syncedOnChain
          ? 'Alamat wallet tersimpan dan saldo on-chain L1/L2 & Solana telah disinkronkan.'
          : 'Alamat wallet berhasil disimpan.'
      );
      return { ok: true };
    } catch {
      return { ok: false, error: 'Gagal terhubung ke server.' };
    }
  };

  const handleImportSeed = async (
    mnemonic: string
  ): Promise<{ ok: boolean; cancelled?: boolean; error?: string }> => {
    if (!firebaseUser || !ownerPasswordInMemory) {
      return { ok: false, error: 'Sesi pengguna belum terbuka.' };
    }

    if (wallet?.addresses.solana || wallet?.addresses.evm) {
      const approved = await requestBiometricApproval({
        title: 'Otorisasi Impor Seed Phrase',
        subtitle: 'Mengganti sesi wallet aktif dengan akun dari Seed Phrase BIP-39.',
        summaryLabel: 'Login Wallet',
        summaryValue: 'Impor 12 / 24 Kata',
        riskLevel: 'destructive',
      });
      if (!approved) {
        return { ok: false, cancelled: true };
      }
    }

    try {
      const res = await authFetch('/api/wallet/import-seed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mnemonic }),
      });
      const data = (await res.json()) as {
        error?: string;
        wallet?: WalletState;
        secretBundleToEncrypt?: SecretKeyBundle;
        syncedOnChain?: boolean;
        newTransactions?: TransactionRecord[];
      };
      if (!res.ok || !data.wallet) {
        return { ok: false, error: data.error || 'Gagal mengimpor Seed Phrase.' };
      }

      const nextVault = data.secretBundleToEncrypt
        ? await encryptVaultSecrets(data.secretBundleToEncrypt, ownerPasswordInMemory)
        : EMPTY_VAULT_BUNDLE;

      await persistNewTransactions(firebaseUser.uid, data.newTransactions);
      await syncWalletStateToCloud(firebaseUser.uid, data.wallet, nextVault);
      setCloudRecord((prev) =>
        prev
          ? {
              ...prev,
              walletMode: data.wallet!.walletMode,
              hasRecoveryPhrase: data.wallet!.hasRecoveryPhrase,
              solanaAddress: data.wallet!.addresses.solana,
              evmAddress: data.wallet!.addresses.evm,
              vault: nextVault,
            }
          : prev
      );

      setWallet(data.wallet);
      showNotice(
        'success',
        data.syncedOnChain
          ? 'Wallet berhasil dipulihkan dari Seed Phrase dan saldo on-chain disinkronkan.'
          : 'Wallet berhasil dipulihkan dari Seed Phrase.'
      );
      return { ok: true };
    } catch {
      return { ok: false, error: 'Gagal terhubung ke server.' };
    }
  };

  const handleConnectExtension = async (params: {
    provider: 'METAMASK' | 'PHANTOM';
    evmAddress?: string;
    evmMessage?: string;
    evmSignature?: string;
    solanaAddress?: string;
  }): Promise<{ ok: boolean; cancelled?: boolean; error?: string }> => {
    if (!firebaseUser) return { ok: false, error: 'Sesi pengguna tidak ditemukan.' };

    try {
      const res = await authFetch('/api/wallet/connect-extension', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = (await res.json()) as {
        error?: string;
        wallet?: WalletState;
        newTransactions?: TransactionRecord[];
      };
      if (!res.ok || !data.wallet) {
        return { ok: false, error: data.error || 'Gagal menghubungkan wallet ekstensi.' };
      }

      await persistNewTransactions(firebaseUser.uid, data.newTransactions);
      await syncWalletStateToCloud(firebaseUser.uid, data.wallet, EMPTY_VAULT_BUNDLE);
      setCloudRecord((prev) => (prev ? { ...prev, vault: EMPTY_VAULT_BUNDLE } : prev));
      setWallet(data.wallet);
      showNotice(
        'success',
        `${params.provider === 'METAMASK' ? 'MetaMask (EVM)' : 'Phantom (Solana)'} berhasil terhubung.`
      );
      return { ok: true };
    } catch {
      return { ok: false, error: 'Gagal terhubung ke server.' };
    }
  };

  const handleSimulateDeposit = async (params: {
    assetId: CryptoAssetId;
    amount: number;
    memo?: string;
  }) => {
    if (!firebaseUser) return { ok: false, error: 'Sesi pengguna tidak ditemukan.' };
    try {
      const res = await authFetch('/api/wallet/deposit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = (await res.json()) as {
        error?: string;
        wallet?: WalletState;
        transaction?: TransactionRecord;
      };
      if (!res.ok || !data.wallet) {
        return { ok: false, error: data.error || 'Deposit gagal diproses.' };
      }
      if (data.transaction) {
        await saveTransactionToCloud(firebaseUser.uid, data.transaction);
      }
      await syncWalletStateToCloud(firebaseUser.uid, data.wallet);
      setWallet(data.wallet);
      const asset = ASSET_MAP[params.assetId];
      showNotice(
        'success',
        `Berhasil menerima ${params.amount} ${asset?.symbol ?? ''} di ${asset?.networkName ?? 'on-chain'}.`
      );
      return { ok: true };
    } catch {
      return { ok: false, error: 'Gagal menghubungi server.' };
    }
  };

  const handleSendAsset = async (params: {
    assetId: CryptoAssetId;
    toAddress: string;
    amount: number;
    feeTier: FeeTier;
    memo?: string;
  }) => {
    if (!firebaseUser) return { ok: false, error: 'Sesi pengguna tidak ditemukan.' };

    const asset = ASSET_MAP[params.assetId];
    const unitIdr = wallet?.prices[params.assetId]?.idr ?? 0;
    const feeLabel =
      params.feeTier === 'fast'
        ? 'Cepat'
        : params.feeTier === 'low'
          ? 'Rendah'
          : 'Standar';

    const approved = await requestBiometricApproval({
      title: `Otorisasi Kirim ${asset.symbol}`,
      subtitle: `${asset.networkName} (${feeLabel}) → ${params.toAddress.slice(0, 8)}...${params.toAddress.slice(-6)}`,
      summaryLabel: 'Jumlah Dikirim',
      summaryValue: `${formatToken(params.amount, 4)} ${asset.symbol} (≈ ${formatIdr(params.amount * unitIdr)})`,
      riskLevel: 'standard',
    });

    if (!approved) {
      return { ok: false, cancelled: true };
    }

    try {
      const res = await authFetch('/api/wallet/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = (await res.json()) as {
        error?: string;
        wallet?: WalletState;
        transaction?: TransactionRecord;
      };
      if (!res.ok || !data.wallet || !data.transaction) {
        return { ok: false, error: data.error || 'Pengiriman aset gagal.' };
      }

      await saveTransactionToCloud(firebaseUser.uid, data.transaction);
      await syncWalletStateToCloud(firebaseUser.uid, data.wallet);
      setWallet(data.wallet);
      return { ok: true, transaction: data.transaction };
    } catch {
      return { ok: false, error: 'Gagal terhubung ke server.' };
    }
  };

  const handlePayQris = async (params: {
    rawQris: string;
    amountIdr: number;
    priority: PaymentPriority;
    merchantLabel: string;
  }) => {
    if (!firebaseUser) return { ok: false, error: 'Sesi pengguna tidak ditemukan.' };

    const approved = await requestBiometricApproval({
      title: 'Otorisasi Pembayaran QRIS',
      subtitle: params.merchantLabel,
      summaryLabel: 'Nominal Konversi Otomatis',
      summaryValue: formatIdr(params.amountIdr),
      riskLevel: 'standard',
    });

    if (!approved) {
      return { ok: false, cancelled: true };
    }

    try {
      const res = await authFetch('/api/wallet/pay-qris', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawQris: params.rawQris,
          amountIdr: params.amountIdr,
          priority: params.priority,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        wallet?: WalletState;
        transaction?: TransactionRecord;
      };
      if (!res.ok || !data.wallet || !data.transaction) {
        return { ok: false, error: data.error || 'Pembayaran QRIS gagal.' };
      }

      await saveTransactionToCloud(firebaseUser.uid, data.transaction);
      await syncWalletStateToCloud(firebaseUser.uid, data.wallet);
      setWallet(data.wallet);
      return { ok: true, transaction: data.transaction };
    } catch {
      return { ok: false, error: 'Gagal terhubung ke server.' };
    }
  };

  const handleSwapAsset = async (params: {
    fromAssetId: CryptoAssetId;
    toAssetId: CryptoAssetId;
    amount: number;
    slippageBps: number;
    quotePreview: {
      toAmount: number;
      protocol: string;
    };
  }) => {
    if (!firebaseUser) return { ok: false, error: 'Sesi pengguna tidak ditemukan.' };

    const fromAsset = ASSET_MAP[params.fromAssetId];
    const toAsset = ASSET_MAP[params.toAssetId];
    const approved = await requestBiometricApproval({
      title: `Otorisasi Swap ${fromAsset.symbol} → ${toAsset.symbol}`,
      subtitle: params.quotePreview.protocol,
      summaryLabel: 'Estimasi Swap On-Chain',
      summaryValue: `${formatToken(params.amount, 4)} ${fromAsset.symbol} → ${formatToken(params.quotePreview.toAmount, 4)} ${toAsset.symbol}`,
      riskLevel: 'standard',
    });

    if (!approved) {
      return { ok: false, cancelled: true };
    }

    try {
      const res = await authFetch('/api/wallet/swap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fromAssetId: params.fromAssetId,
          toAssetId: params.toAssetId,
          amount: params.amount,
          slippageBps: params.slippageBps,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        wallet?: WalletState;
        transaction?: TransactionRecord;
      };
      if (!res.ok || !data.wallet || !data.transaction) {
        return { ok: false, error: data.error || 'Swap aset gagal dieksekusi.' };
      }

      await saveTransactionToCloud(firebaseUser.uid, data.transaction);
      await syncWalletStateToCloud(firebaseUser.uid, data.wallet);
      setWallet(data.wallet);
      return { ok: true, transaction: data.transaction };
    } catch {
      return { ok: false, error: 'Gagal terhubung ke server.' };
    }
  };

  const handleSaveToAddressBook = async (params: {
    label: string;
    chainFamily: ChainFamily;
    address: string;
    notes?: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (!firebaseUser) return { ok: false, error: 'Sesi pengguna tidak ditemukan.' };

    try {
      const res = await authFetch('/api/address-book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = (await res.json()) as {
        error?: string;
        entry?: AddressBookEntry;
        wallet?: WalletState;
      };
      if (!res.ok || !data.wallet) {
        return { ok: false, error: data.error || 'Gagal menyimpan kontak.' };
      }
      if (data.entry) {
        await saveAddressBookEntryToCloud(firebaseUser.uid, data.entry);
      }
      setWallet(data.wallet);
      showNotice('success', `Kontak "${params.label}" berhasil disimpan ke Buku Alamat.`);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Gagal terhubung ke server.' };
    }
  };

  const handleDeleteAddressBookEntry = async (id: string) => {
    if (!firebaseUser) return;
    try {
      const res = await authFetch(`/api/address-book/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as { wallet?: WalletState };
      if (res.ok && data.wallet) {
        await deleteAddressBookEntryFromCloud(firebaseUser.uid, id);
        setWallet(data.wallet);
        showNotice('info', 'Kontak dihapus dari Buku Alamat.');
      }
    } catch {
      showNotice('error', 'Gagal menghapus kontak.');
    }
  };

  const handleSendFromAddressBook = (entry: AddressBookEntry) => {
    setSendDefaultAssetId(entry.chainFamily === 'SOLANA' ? 'USDC_SOLANA' : 'ETH_MAINNET');
    setSendDefaultToAddress(entry.address);
    setSendModalOpen(true);
  };

  const handleChangePriority = async (priority: PaymentPriority) => {
    if (!firebaseUser) return;
    try {
      const res = await authFetch('/api/wallet/priority', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ priority }),
      });
      if (res.ok) {
        const updated = (await res.json()) as WalletState;
        await updateCloudPriority(firebaseUser.uid, priority);
        setWallet(updated);
      }
    } catch {
      showNotice('error', 'Gagal menyimpan pengaturan sumber pembayaran.');
    }
  };

  const handleResetWallet = async () => {
    if (!firebaseUser) return;

    const approved = await requestBiometricApproval({
      title: 'Otorisasi Reset Wallet',
      subtitle:
        'Alamat wallet, frasa pemulihan, saldo, dan riwayat transaksi akun ini akan dihapus permanen.',
      summaryLabel: 'Tindakan Sensitif',
      summaryValue: 'Reset Penuh',
      riskLevel: 'destructive',
    });
    if (!approved) {
      setConfirmReset(false);
      return;
    }

    try {
      const res = await authFetch('/api/wallet/reset', { method: 'POST' });
      if (res.ok) {
        const updated = (await res.json()) as WalletState;
        await resetUserCloudWallet(firebaseUser.uid);
        setCloudRecord((prev) =>
          prev
            ? {
                ...prev,
                walletMode: 'NONE',
                hasRecoveryPhrase: false,
                solanaAddress: null,
                evmAddress: null,
                vault: EMPTY_VAULT_BUNDLE,
                addressBook: [],
                transactions: [],
              }
            : prev
        );
        setWallet(updated);
        setConfirmReset(false);
        showNotice('info', 'Wallet, saldo, dan riwayat transaksi akun Anda telah direset.');
      }
    } catch {
      showNotice('error', 'Gagal mereset wallet.');
    }
  };

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="h-72 w-full max-w-md animate-pulse rounded-xl border border-slate-200 bg-white" />
      </div>
    );
  }

  if (!firebaseUser || !unlocked || !authToken) {
    return (
      <>
        <WalletLockScreen
          firebaseUser={firebaseUser}
          cloudLoaded={cloudLoaded}
          cloudError={cloudError}
          hasCloudProfile={Boolean(cloudRecord)}
          onGoogleSignIn={handleGoogleSignIn}
          onGoogleSignOut={handleGoogleSignOut}
          onRetryCloudLoad={handleRetryCloudLoad}
          onSetupOwnerPassword={handleSetupOwnerPassword}
          onUnlockOwnerPassword={handleUnlockOwnerPassword}
          onResetOwnVault={handleResetOwnVault}
        />

        <BiometricAuthModal
          isOpen={activeChallenge !== null}
          challenge={activeChallenge}
          method={biometricMethod}
          onChangeMethod={handleChangeBiometricMethodOnly}
          onCancel={() => resolveBiometricChallenge(false)}
          onSuccess={() => resolveBiometricChallenge(true)}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <Header
        activeSection={activeSection}
        userEmail={firebaseUser.email}
        onNavigate={handleNavigate}
        onOpenQris={handleOpenQris}
        onOpenSwap={() => {
          setSwapDefaultFromAssetId('ETH_ARBITRUM');
          setSwapModalOpen(true);
        }}
        onOpenAddressBook={() => setAddressBookOpen(true)}
        onOpenProfileSettings={() => setProfileSettingsOpen(true)}
        onLockWallet={handleLockWallet}
      />

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        {notice && (
          <div
            role="status"
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium ${
              notice.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : notice.type === 'error'
                  ? 'border-red-200 bg-red-50 text-red-800'
                  : 'border-slate-200 bg-white text-slate-700'
            }`}
          >
            <div className="flex items-center gap-2">
              {notice.type === 'error' ? (
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2
                  className={`h-4 w-4 shrink-0 ${
                    notice.type === 'success' ? 'text-emerald-700' : 'text-slate-500'
                  }`}
                  aria-hidden="true"
                />
              )}
              <span>{notice.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="rounded p-1 hover:bg-black/5 cursor-pointer"
              aria-label="Tutup notifikasi"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {loading ? (
          <div className="space-y-6">
            <div className="h-56 animate-pulse rounded-xl border border-slate-200 bg-white" />
            <div className="h-32 animate-pulse rounded-xl border border-slate-200 bg-white" />
            <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white" />
          </div>
        ) : loadError || !wallet ? (
          <div className="rounded-xl border border-red-200 bg-white p-8 text-center">
            <p className="text-sm font-semibold text-slate-900">
              {loadError || 'Wallet tidak dapat dimuat.'}
            </p>
            <button
              type="button"
              onClick={fetchWallet}
              className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              Coba Lagi
            </button>
          </div>
        ) : (
          <>
            <BalanceOverview
              wallet={wallet}
              isSyncingSolana={isSyncingOnChain}
              isRefreshingRates={isRefreshingRates}
              isCreatingWallet={isCreatingWallet}
              biometricEnabled={biometricEnabled}
              biometricLoginEnabled={biometricLoginEnabled}
              biometricMethod={biometricMethod}
              powerSaverMode={powerSaverMode}
              powerSaverStatus={powerSaverStatus}
              usingEnvPassword={false}
              userEmail={firebaseUser.email}
              onOpenQris={handleOpenQris}
              onOpenReceive={() => {
                setReceiveDefaultAssetId('USDC_SOLANA');
                setReceiveModalOpen(true);
              }}
              onOpenSend={() => {
                setSendDefaultAssetId('ETH_MAINNET');
                setSendDefaultToAddress('');
                setSendModalOpen(true);
              }}
              onOpenSwap={() => {
                setSwapDefaultFromAssetId('ETH_ARBITRUM');
                setSwapModalOpen(true);
              }}
              onOpenAddressBook={() => setAddressBookOpen(true)}
              onOpenWalletLogin={() => setWalletLoginOpen(true)}
              onOpenProfileSettings={() => setProfileSettingsOpen(true)}
              onOpenChangePassword={() => setChangePasswordOpen(true)}
              onSignOutGoogle={handleGoogleSignOut}
              onSyncOnChain={handleSyncOnChain}
              onRefreshRates={handleRefreshRates}
              onChangePriority={handleChangePriority}
              onCreateWallet={handleCreateWallet}
              onRevealPhrase={handleRevealPhrase}
              onSetAddresses={handleSetAddresses}
              onChangeBiometricConfig={handleChangeBiometricConfig}
              onChangePowerSaverMode={handleChangePowerSaverMode}
            />

            <AssetListSection
              wallet={wallet}
              onReceiveAsset={(assetId) => {
                setReceiveDefaultAssetId(assetId);
                setReceiveModalOpen(true);
              }}
              onSendAsset={(assetId) => {
                setSendDefaultAssetId(assetId);
                setSendDefaultToAddress('');
                setSendModalOpen(true);
              }}
              onSwapAsset={(assetId) => {
                setSwapDefaultFromAssetId(assetId);
                setSwapModalOpen(true);
              }}
            />

            <TransactionHistory
              transactions={wallet.transactions}
              onSelectTransaction={(tx) => setSelectedTx(tx)}
              onOpenReceive={() => {
                setReceiveDefaultAssetId('USDC_SOLANA');
                setReceiveModalOpen(true);
              }}
              onOpenQris={handleOpenQris}
            />
          </>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-5 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            SolPay IDR · Wallet Kripto On-Chain Layer 1, Layer 2 & Stablecoin dengan Pembayaran QRIS Otomatis
          </p>
          {wallet && (
            <div className="flex items-center gap-3">
              {!confirmReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Reset Wallet
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="text-red-700 font-medium">Hapus saldo & riwayat?</span>
                  <button
                    type="button"
                    onClick={handleResetWallet}
                    className="font-semibold text-red-700 hover:underline cursor-pointer"
                  >
                    Ya, Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="font-medium text-slate-600 hover:underline cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </footer>

      {wallet && (
        <>
          <ReceiveModal
            isOpen={receiveModalOpen}
            addresses={wallet.addresses}
            prices={wallet.prices}
            defaultAssetId={receiveDefaultAssetId}
            isSyncingOnChain={isSyncingOnChain}
            onClose={() => setReceiveModalOpen(false)}
            onSyncOnChain={handleSyncOnChain}
            onSimulateDeposit={handleSimulateDeposit}
          />

          <SendModal
            isOpen={sendModalOpen}
            wallet={wallet}
            authToken={authToken}
            defaultAssetId={sendDefaultAssetId}
            defaultToAddress={sendDefaultToAddress}
            onClose={() => setSendModalOpen(false)}
            onSend={handleSendAsset}
            onSaveToAddressBook={handleSaveToAddressBook}
            onOpenAddressBook={() => setAddressBookOpen(true)}
            onViewReceipt={(tx) => setSelectedTx(tx)}
          />

          <SwapModal
            isOpen={swapModalOpen}
            wallet={wallet}
            authToken={authToken}
            defaultFromAssetId={swapDefaultFromAssetId}
            onClose={() => setSwapModalOpen(false)}
            onSwap={handleSwapAsset}
            onViewReceipt={(tx) => setSelectedTx(tx)}
          />

          <AddressBookModal
            isOpen={addressBookOpen}
            entries={wallet.addressBook}
            onClose={() => setAddressBookOpen(false)}
            onAddEntry={handleSaveToAddressBook}
            onDeleteEntry={handleDeleteAddressBookEntry}
            onSendToEntry={handleSendFromAddressBook}
          />

          <WalletLoginModal
            isOpen={walletLoginOpen}
            currentAddresses={wallet.addresses}
            onClose={() => setWalletLoginOpen(false)}
            onImportSeed={handleImportSeed}
            onConnectExtension={handleConnectExtension}
          />

          <ChangePasswordModal
            isOpen={changePasswordOpen}
            onClose={() => setChangePasswordOpen(false)}
            onChangePassword={handleChangePassword}
          />

          <QrisPayModal
            isOpen={qrisModalOpen}
            wallet={wallet}
            onClose={() => setQrisModalOpen(false)}
            onPayQris={handlePayQris}
            onOpenReceive={() => {
              setReceiveDefaultAssetId('USDC_SOLANA');
              setReceiveModalOpen(true);
            }}
            onViewReceipt={(tx) => setSelectedTx(tx)}
          />

          <RecoveryPhraseModal
            isOpen={revealedMnemonic !== null}
            mnemonic={revealedMnemonic}
            onClose={() => setRevealedMnemonic(null)}
          />

          <TransactionDetailDrawer
            transaction={selectedTx}
            onClose={() => setSelectedTx(null)}
          />
        </>
      )}

      <ProfileSettingsModal
        isOpen={profileSettingsOpen}
        userEmail={firebaseUser.email}
        biometricLoginEnabled={biometricLoginEnabled}
        biometricEnabled={biometricEnabled}
        biometricMethod={biometricMethod}
        powerSaverMode={powerSaverMode}
        powerSaverStatus={powerSaverStatus}
        onClose={() => setProfileSettingsOpen(false)}
        onToggleBiometricLogin={handleToggleBiometricLogin}
        onChangeBiometricConfig={handleChangeBiometricConfig}
        onChangePowerSaverMode={handleChangePowerSaverMode}
        onOpenChangePassword={() => setChangePasswordOpen(true)}
        onLockWallet={handleLockWallet}
        onSignOutGoogle={handleGoogleSignOut}
      />

      <BiometricAuthModal
        isOpen={activeChallenge !== null}
        challenge={activeChallenge}
        method={biometricMethod}
        onChangeMethod={handleChangeBiometricMethodOnly}
        onCancel={() => resolveBiometricChallenge(false)}
        onSuccess={() => resolveBiometricChallenge(true)}
      />
    </div>
  );
}
