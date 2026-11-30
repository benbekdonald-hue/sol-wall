import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { createZeroAssetBalances } from '../config/chains.ts';
import type {
  AddressBookEntry,
  CryptoAssetId,
  EncryptedVaultBundle,
  PaymentPriority,
  TransactionRecord,
  WalletMode,
  WalletState,
} from '../types/wallet.ts';
import { auth, db } from './firebase.ts';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface CloudUserWalletRecord {
  uid: string;
  email: string;
  walletMode: WalletMode;
  hasRecoveryPhrase: boolean;
  solanaAddress: string | null;
  evmAddress: string | null;
  priority: PaymentPriority;
  ownerPasswordVerifier: string;
  vault: EncryptedVaultBundle;
  assetBalances: Record<CryptoAssetId, number>;
  onChainBaseline: Record<CryptoAssetId, number>;
  lastSyncedAt: string | null;
  addressBook: AddressBookEntry[];
  transactions: TransactionRecord[];
}

function clampString(val: string | undefined | null, maxLen: number): string {
  if (!val) return '';
  return val.length > maxLen ? val.slice(0, maxLen) : val;
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

export async function fetchUserCloudWallet(
  uid: string
): Promise<CloudUserWalletRecord | null> {
  const userDocPath = `users/${uid}`;
  let userSnap;
  try {
    userSnap = await getDocFromServer(doc(db, 'users', uid));
  } catch (serverErr) {
    try {
      userSnap = await getDoc(doc(db, 'users', uid));
    } catch {
      handleFirestoreError(serverErr, OperationType.GET, userDocPath);
    }
  }

  if (!userSnap.exists()) {
    return null;
  }

  const data = userSnap.data() as Record<string, unknown>;
  const abPath = `users/${uid}/addressBook`;
  const txPath = `users/${uid}/transactions`;

  let abSnap;
  try {
    abSnap = await getDocs(query(collection(db, 'users', uid, 'addressBook'), where('uid', '==', uid)));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, abPath);
  }

  let txSnap;
  try {
    txSnap = await getDocs(query(collection(db, 'users', uid, 'transactions'), where('uid', '==', uid)));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, txPath);
  }

  const addressBook: AddressBookEntry[] = abSnap.docs
    .map((d) => {
      const item = d.data() as Record<string, unknown>;
      return {
        id: String(item.id ?? d.id),
        label: String(item.label ?? ''),
        chainFamily: item.chainFamily === 'SOLANA' ? ('SOLANA' as const) : ('EVM' as const),
        address: String(item.address ?? ''),
        notes: typeof item.notes === 'string' && item.notes.length > 0 ? item.notes : undefined,
        createdAt:
          typeof item.createdAt === 'string'
            ? item.createdAt
            : (item.createdAt as { toDate?: () => Date })?.toDate?.().toISOString() ??
              new Date().toISOString(),
      };
    });

  const transactions: TransactionRecord[] = txSnap.docs
    .map((d) => {
      const item = d.data() as Record<string, unknown>;
      const record: TransactionRecord = {
        id: String(item.id ?? d.id),
        referenceCode: String(item.referenceCode ?? ''),
        type: (item.type as TransactionRecord['type']) ?? 'RECEIVE',
        status: (item.status as TransactionRecord['status']) ?? 'COMPLETED',
        timestamp: String(item.timestamp ?? new Date().toISOString()),
        primaryToken: String(item.primaryToken ?? 'USDC'),
        totalTokenAmount: Number(item.totalTokenAmount ?? 0),
        amountIdr: Number(item.amountIdr ?? 0),
        rateAtExecution: Number(item.rateAtExecution ?? 0),
        solanaNetwork: String(item.solanaNetwork ?? ''),
        solanaSignature: String(item.solanaSignature ?? ''),
        walletAddress: String(item.walletAddress ?? ''),
        mintAddress: String(item.mintAddress ?? ''),
        conversion: item.conversion as TransactionRecord['conversion'],
      };
      if (typeof item.assetId === 'string') record.assetId = item.assetId as CryptoAssetId;
      if (typeof item.assetSymbol === 'string') record.assetSymbol = item.assetSymbol;
      if (typeof item.networkName === 'string') record.networkName = item.networkName;
      if (item.chainFamily === 'SOLANA' || item.chainFamily === 'EVM') {
        record.chainFamily = item.chainFamily;
      }
      if (typeof item.explorerUrl === 'string' && item.explorerUrl) {
        record.explorerUrl = item.explorerUrl;
      }
      if (typeof item.counterpartyAddress === 'string' && item.counterpartyAddress) {
        record.counterpartyAddress = item.counterpartyAddress;
      }
      if (typeof item.memo === 'string' && item.memo) {
        record.memo = item.memo;
      }
      if (item.qris && typeof item.qris === 'object') {
        record.qris = item.qris as TransactionRecord['qris'];
      }
      if (item.swap && typeof item.swap === 'object') {
        record.swap = item.swap as TransactionRecord['swap'];
      }
      return record;
    })
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  const zeroBalances = createZeroAssetBalances();

  return {
    uid,
    email: String(data.email ?? ''),
    walletMode: (data.walletMode as WalletMode) ?? 'NONE',
    hasRecoveryPhrase: Boolean(data.hasRecoveryPhrase),
    solanaAddress:
      typeof data.solanaAddress === 'string' && data.solanaAddress.length > 0
        ? data.solanaAddress
        : null,
    evmAddress:
      typeof data.evmAddress === 'string' && data.evmAddress.length > 0
        ? data.evmAddress
        : null,
    priority: (data.priority as PaymentPriority) ?? 'AUTO_USDC_FIRST',
    ownerPasswordVerifier: String(data.ownerPasswordVerifier ?? ''),
    vault: {
      vaultCiphertext: String(data.vaultCiphertext ?? ''),
      vaultIv: String(data.vaultIv ?? ''),
      vaultSalt: String(data.vaultSalt ?? ''),
    },
    assetBalances: {
      ...zeroBalances,
      ...((data.assetBalances as Partial<Record<CryptoAssetId, number>>) ?? {}),
    },
    onChainBaseline: {
      ...zeroBalances,
      ...((data.onChainBaseline as Partial<Record<CryptoAssetId, number>>) ?? {}),
    },
    lastSyncedAt:
      typeof data.lastSyncedAt === 'string' && data.lastSyncedAt.length > 0
        ? data.lastSyncedAt
        : null,
    addressBook,
    transactions,
  };
}

export async function createUserCloudWallet(params: {
  uid: string;
  email: string;
  ownerPasswordVerifier: string;
}): Promise<CloudUserWalletRecord> {
  const zeroBalances = createZeroAssetBalances();
  const path = `users/${params.uid}`;
  const payload = {
    uid: params.uid,
    email: clampString(params.email, 254),
    walletMode: 'NONE' as WalletMode,
    hasRecoveryPhrase: false,
    solanaAddress: '',
    evmAddress: '',
    priority: 'AUTO_USDC_FIRST' as PaymentPriority,
    ownerPasswordVerifier: clampString(params.ownerPasswordVerifier, 256),
    vaultCiphertext: '',
    vaultIv: '',
    vaultSalt: '',
    assetBalances: zeroBalances,
    onChainBaseline: zeroBalances,
    lastSyncedAt: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', params.uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return {
    uid: params.uid,
    email: params.email,
    walletMode: 'NONE',
    hasRecoveryPhrase: false,
    solanaAddress: null,
    evmAddress: null,
    priority: 'AUTO_USDC_FIRST',
    ownerPasswordVerifier: params.ownerPasswordVerifier,
    vault: { vaultCiphertext: '', vaultIv: '', vaultSalt: '' },
    assetBalances: zeroBalances,
    onChainBaseline: createZeroAssetBalances(),
    lastSyncedAt: null,
    addressBook: [],
    transactions: [],
  };
}

export async function syncWalletStateToCloud(
  uid: string,
  wallet: WalletState,
  vaultBundle?: EncryptedVaultBundle,
  onChainBaseline?: Record<CryptoAssetId, number>
): Promise<void> {
  const path = `users/${uid}`;
  const updatePayload: Record<string, unknown> = {
    walletMode: wallet.walletMode,
    hasRecoveryPhrase: wallet.hasRecoveryPhrase,
    solanaAddress: clampString(wallet.addresses.solana, 64),
    evmAddress: clampString(wallet.addresses.evm, 64),
    assetBalances: wallet.assetBalances,
    onChainBaseline: onChainBaseline ?? wallet.onChainBaseline ?? wallet.assetBalances,
    lastSyncedAt: clampString(wallet.onChainBalances.lastSyncedAt, 64),
    updatedAt: serverTimestamp(),
  };

  if (vaultBundle) {
    updatePayload.vaultCiphertext = clampString(vaultBundle.vaultCiphertext, 4096);
    updatePayload.vaultIv = clampString(vaultBundle.vaultIv, 128);
    updatePayload.vaultSalt = clampString(vaultBundle.vaultSalt, 128);
  }

  try {
    await updateDoc(doc(db, 'users', uid), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCloudPriority(
  uid: string,
  priority: PaymentPriority
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      priority,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function rotateCloudOwnerPassword(
  uid: string,
  ownerPasswordVerifier: string,
  vaultBundle: EncryptedVaultBundle
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      ownerPasswordVerifier: clampString(ownerPasswordVerifier, 256),
      vaultCiphertext: clampString(vaultBundle.vaultCiphertext, 4096),
      vaultIv: clampString(vaultBundle.vaultIv, 128),
      vaultSalt: clampString(vaultBundle.vaultSalt, 128),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveTransactionToCloud(
  uid: string,
  tx: TransactionRecord
): Promise<void> {
  const path = `users/${uid}/transactions/${tx.id}`;
  const docPayload: Record<string, unknown> = {
    id: tx.id,
    uid,
    referenceCode: clampString(tx.referenceCode, 64),
    type: tx.type,
    status: tx.status,
    timestamp: clampString(tx.timestamp, 64),
    primaryToken: clampString(tx.primaryToken, 32),
    totalTokenAmount: Number(tx.totalTokenAmount) || 0,
    amountIdr: Number(tx.amountIdr) || 0,
    rateAtExecution: Number(tx.rateAtExecution) || 0,
    solanaNetwork: clampString(tx.solanaNetwork, 64),
    solanaSignature: clampString(tx.solanaSignature, 160),
    walletAddress: clampString(tx.walletAddress, 128),
    mintAddress: clampString(tx.mintAddress, 128),
    conversion: tx.conversion,
    createdAt: serverTimestamp(),
  };

  if (tx.assetId) docPayload.assetId = clampString(tx.assetId, 64);
  if (tx.assetSymbol) docPayload.assetSymbol = clampString(tx.assetSymbol, 32);
  if (tx.networkName) docPayload.networkName = clampString(tx.networkName, 64);
  if (tx.chainFamily) docPayload.chainFamily = tx.chainFamily;
  if (tx.explorerUrl) docPayload.explorerUrl = clampString(tx.explorerUrl, 256);
  if (tx.counterpartyAddress) {
    docPayload.counterpartyAddress = clampString(tx.counterpartyAddress, 128);
  }
  if (tx.memo) docPayload.memo = clampString(tx.memo, 256);
  if (tx.qris) docPayload.qris = stripUndefinedDeep(tx.qris);
  if (tx.swap) docPayload.swap = stripUndefinedDeep(tx.swap);
  docPayload.conversion = stripUndefinedDeep(tx.conversion);

  try {
    await setDoc(doc(db, 'users', uid, 'transactions', tx.id), docPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveAddressBookEntryToCloud(
  uid: string,
  entry: AddressBookEntry
): Promise<void> {
  const path = `users/${uid}/addressBook/${entry.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'addressBook', entry.id), {
      id: entry.id,
      uid,
      label: clampString(entry.label, 80),
      chainFamily: entry.chainFamily,
      address: clampString(entry.address, 128),
      notes: clampString(entry.notes, 200),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteAddressBookEntryFromCloud(
  uid: string,
  entryId: string
): Promise<void> {
  const path = `users/${uid}/addressBook/${entryId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'addressBook', entryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

async function clearUserSubcollections(uid: string): Promise<void> {
  const abSnap = await getDocs(
    query(collection(db, 'users', uid, 'addressBook'), where('uid', '==', uid))
  );
  const txSnap = await getDocs(
    query(collection(db, 'users', uid, 'transactions'), where('uid', '==', uid))
  );
  const docsToDelete = [...abSnap.docs, ...txSnap.docs];
  for (let i = 0; i < docsToDelete.length; i += 400) {
    const batch = writeBatch(db);
    for (const d of docsToDelete.slice(i, i + 400)) {
      batch.delete(d.ref);
    }
    await batch.commit();
  }
}

export async function resetUserCloudWallet(
  uid: string,
  newOwnerPasswordVerifier?: string
): Promise<void> {
  const path = `users/${uid}`;
  const zeroBalances = createZeroAssetBalances();
  try {
    await clearUserSubcollections(uid);
    const payload: Record<string, unknown> = {
      walletMode: 'NONE',
      hasRecoveryPhrase: false,
      solanaAddress: '',
      evmAddress: '',
      priority: 'AUTO_USDC_FIRST',
      vaultCiphertext: '',
      vaultIv: '',
      vaultSalt: '',
      assetBalances: zeroBalances,
      onChainBaseline: zeroBalances,
      lastSyncedAt: '',
      updatedAt: serverTimestamp(),
    };
    if (newOwnerPasswordVerifier) {
      payload.ownerPasswordVerifier = clampString(newOwnerPasswordVerifier, 256);
    }
    await updateDoc(doc(db, 'users', uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function wipeUserCloudDoc(uid: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await clearUserSubcollections(uid);
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
